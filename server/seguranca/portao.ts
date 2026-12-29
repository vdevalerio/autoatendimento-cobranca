import { armazem } from '../arquivos/armazem.ts';
import type { Servicos } from '../conversa/conversa.ts';
import { diasEntre, hojeBrasilia } from '../dominio/datas.ts';
import { DIAS_DESLIGAMENTO, montarPlano, type Plano, politicaVigente } from '../dominio/parcelamento.ts';
import { type Acordo, escritaDeAcordo, escritaDeSegundaVia, type Pagamento, type SegundaVia, type ValorAtualizado } from '../erp/cliente.ts';
import { log } from '../log.ts';
import { AcaoBloqueada, emitirPasse, type Passe } from './passe.ts';

/**
 * O portão entre quem decide (regras ou modelo) e o ERP. As ferramentas só recebem isto: não escolhem o titular
 * e não têm o cliente do ERP. Cada chamada relê a identidade no banco e confere de quem é o boleto, então um
 * argumento inventado, uma referência trocada ou um bug no agente não alcançam dados de outra pessoa.
 */
export interface Acesso {
  valor(boletoId: string): Promise<ValorAtualizado>;
  segundaVia(boletoId: string): Promise<SegundaVia>;
  pagamentos(): Promise<Pagamento[]>;
}
type Base = Pick<Servicos, 'banco' | 'consulta'>;

async function bloquear(s: Base, conversaId: string, acao: string, motivo: string): Promise<never> {
  log.erro('acao_bloqueada', { conversa: conversaId, acao, motivo });
  await s.banco.query(`INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id, resultado) VALUES ('seguranca.bloqueio', 'sistema', 'conversa', $1, 'recusada')`, [conversaId])
    .catch((e) => log.erro('registro_falhou', { acao: 'seguranca.bloqueio', erro: e }));
  throw new AcaoBloqueada(acao, motivo);
}

export function abrirPortao(s: Base, conversaId: string): Acesso {
  const titular = async (acao: string): Promise<string> => {
    const c = (await s.banco.query('SELECT status, associado_id, identificado_em FROM conversas WHERE id=$1', [conversaId])).rows[0];
    if (!c?.associado_id || !c.identificado_em) return bloquear(s, conversaId, acao, 'identidade não confirmada');
    // não é ataque: a pessoa encerrou ou um atendente assumiu enquanto a resposta era preparada
    if (c.status !== 'bot') throw new AcaoBloqueada(acao, 'conversa fora do assistente');
    return c.associado_id;
  };
  const conferirDono = async (acao: string, boletoId: string): Promise<string> => {
    const id = await titular(acao);
    if (!(await s.consulta.boletos(id)).some((b) => b.id === boletoId)) await bloquear(s, conversaId, acao, 'boleto não é do titular ou não está em aberto');
    return id;
  };
  return {
    async valor(boletoId) {
      await conferirDono('consultar valor', boletoId);
      return s.consulta.valor(boletoId);
    },
    async pagamentos() { return s.consulta.erp.pagamentos(await titular('consultar pagamentos')); },
    /** Uma 2ª via por boleto por dia, mesmo que a pessoa peça de novo ou o turno seja refeito. */
    async segundaVia(boletoId) {
      const dono = await conferirDono('gerar 2ª via', boletoId); // antes do que já está guardado: a cópia também é dado do titular
      const dia = hojeBrasilia();
      const ja = (await s.banco.query('SELECT dados FROM segundas_vias WHERE boleto_id=$1 AND dia=$2', [boletoId, dia])).rows[0];
      if (ja && (!ja.dados.arquivo || await armazem().existe(ja.dados.arquivo))) return ja.dados;
      const doErp = await s.consulta.erp.segundaVia(boletoId, emitirPasse(escritaDeSegundaVia(boletoId)));
      // o endereço do armazém é privado: a pessoa recebe o da nossa rota, que confere o dono a cada abertura
      const arquivo = armazem().chaveDe(doErp.urlPdf);
      const via: SegundaVia = arquivo ? { ...doErp, arquivo, urlPdf: `/api/boletos/${encodeURIComponent(boletoId)}/${dia}` } : doErp;
      await s.banco.query('INSERT INTO segundas_vias (boleto_id, dia, dados, titular) VALUES ($1,$2,$3,$4) ON CONFLICT (boleto_id, dia) DO UPDATE SET dados=excluded.dados, titular=excluded.titular', [boletoId, dia, JSON.stringify(via), dono]);
      return via;
    },
  };
}

const mesmoPlano = (a: Plano, b: Plano): boolean => a.vezes === b.vezes && a.total === b.total && a.entrada === b.entrada && a.parcelas.length === b.parcelas.length
  && a.parcelas.every((p, i) => { const q = b.parcelas[i]!; return p.numero === q.numero && p.valor === q.valor && p.vencimento === q.vencimento && p.entrada === q.entrada; });

/**
 * Última conferência antes de registrar um acordo: refaz a conta do zero com dados novos do ERP e a política de hoje.
 * Só devolve o passe se tudo bater com o que a pessoa leu e confirmou. Falha do ERP sobe como ErroErp.
 */
export async function autorizarAcordo(s: Base, conversaId: string, propostaId: string): Promise<{ pedido: Acordo; passe: Passe } | { recusa: string }> {
  const ler = async () => (await s.banco.query(`SELECT p.associado_id, p.boletos, p.plano FROM propostas p JOIN conversas c ON c.id=p.conversa_id
    WHERE p.id=$1 AND p.conversa_id=$2 AND p.estado='enviando' AND p.confirmada_em IS NOT NULL AND c.associado_id=p.associado_id AND c.identificado_em IS NOT NULL`, [propostaId, conversaId])).rows[0] as
    { associado_id: string; boletos: string[]; plano: Plano } | undefined;
  const p = await ler();
  if (!p) return bloquear(s, conversaId, 'registrar acordo', 'proposta sem confirmação do titular');

  const [abertos, valores] = await Promise.all([s.consulta.boletos(p.associado_id, true),
    Promise.all(p.boletos.map((id) => s.consulta.valor(id, true).catch((e: unknown) => e as Error)))]);
  const hoje = hojeBrasilia();
  if (!p.boletos.every((id) => abertos.some((b) => b.id === id))) {
    return { recusa: 'Um dos boletos desta proposta não está mais em aberto, então não registrei o acordo. Se quiser, calculo de novo com o que resta.' };
  }
  const falha = valores.find((v) => v instanceof Error);
  if (falha) throw falha;
  const atraso = (id: string) => diasEntre(abertos.find((b) => b.id === id)!.vencimento, hoje);
  const total = (valores as ValorAtualizado[]).reduce((t, v) => t + v.total, 0);
  const plano = montarPlano(total, p.plano.vezes, hoje, politicaVigente(hoje), p.plano.entrada);
  if (p.boletos.some((id) => atraso(id) <= 0) || abertos.some((b) => diasEntre(b.vencimento, hoje) > DIAS_DESLIGAMENTO) || 'recusa' in plano || !mesmoPlano(plano, p.plano)) {
    log.aviso('acordo_divergente', { conversa: conversaId });
    return { recusa: 'Refiz a conta antes de registrar e ela não bate mais com a proposta, então NÃO registrei o acordo. Se ainda quiser parcelar, me peça que eu calculo de novo.' };
  }
  // as consultas podem ter demorado: se a varredura já marcou dúvida, não enviamos
  if (!(await ler())) return bloquear(s, conversaId, 'registrar acordo', 'proposta mudou de estado durante a conferência');
  const pedido: Acordo = { associadoId: p.associado_id, boletos: p.boletos, parcelas: plano.vezes, entrada: plano.entrada };
  return { pedido, passe: emitirPasse(escritaDeAcordo(pedido)) };
}
