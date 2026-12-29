import { transacao, type Executor } from '../banco.ts';
import type { NovaProposta } from '../agente/ferramentas.ts';
import { formatar } from '../dominio/dinheiro.ts';
import type { Plano } from '../dominio/parcelamento.ts';
import { hojeBrasilia } from '../dominio/datas.ts';
import { ErroErp } from '../erp/cliente.ts';
import { log } from '../log.ts';
import { AcaoBloqueada } from '../seguranca/passe.ts';
import { autorizarAcordo } from '../seguranca/portao.ts';
import { dizer, lerConversa, type Servicos } from './conversa.ts';
import { passarParaHumano } from './passagem.ts';

/** O ERP não tem consulta de acordos: só enxergamos os feitos por aqui. Os outros dependem da declaração do associado. */
export async function temAcordoAtivo(b: Executor, associadoId: string): Promise<boolean> {
  return !!(await b.query(`SELECT 1 FROM propostas WHERE associado_id=$1 AND (estado IN ('enviando','incerta')
    OR (estado='registrada' AND plano->'parcelas'->-1->>'vencimento' >= $2)) LIMIT 1`, [associadoId, hojeBrasilia()])).rowCount;
}

export async function gravarProposta(b: Executor, conversaId: string, p: NovaProposta): Promise<void> {
  await b.query(`UPDATE propostas SET estado='substituida' WHERE conversa_id=$1 AND estado='aberta'`, [conversaId]);
  await b.query('INSERT INTO propostas (id, conversa_id, associado_id, boletos, plano, expira_em) VALUES ($1,$2,$3,$4,$5,$6)',
    [p.id, conversaId, p.associadoId, p.boletos, JSON.stringify(p.plano), p.expiraEm]);
}

export async function propostaAberta(b: Executor, conversaId: string): Promise<string | null> {
  return (await b.query(`SELECT id FROM propostas WHERE conversa_id=$1 AND estado='aberta' ORDER BY criada_em DESC LIMIT 1`, [conversaId])).rows[0]?.id ?? null;
}

/**
 * O único efeito irreversível do sistema. O modelo não chega aqui: só o clique (ou "CONFIRMO") do associado.
 * O UPDATE com `estado='aberta'` garante que clique duplo ou reenvio do app registre uma vez só.
 */
export async function confirmarProposta(s: Servicos, conversaId: string, propostaId: string): Promise<void> {
  const p = await transacao(s.banco, async (b) => {
    const c = await lerConversa(b, conversaId, true);
    if (c.status === 'encerrada' || !c.associado_id) return null;
    await b.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`acordo:${c.associado_id}`]);
    const atual = (await b.query('SELECT * FROM propostas WHERE id=$1 AND conversa_id=$2 AND associado_id=$3', [propostaId, conversaId, c.associado_id])).rows[0];
    if (!atual || atual.estado !== 'aberta') return null;
    if (atual.expira_em <= new Date()) {
      await b.query(`UPDATE propostas SET estado='recusada' WHERE id=$1`, [propostaId]);
      await dizer(b, conversaId, 'assistente', 'Essa proposta venceu, porque os juros mudam a cada dia. Se ainda quiser parcelar, me peça que eu calculo de novo.');
      return null;
    }
    if (await temAcordoAtivo(b, c.associado_id)) {
      await b.query(`UPDATE propostas SET estado='recusada' WHERE id=$1`, [propostaId]);
      await dizer(b, conversaId, 'assistente', 'Você já tem um acordo em andamento, e a política permite só um por vez. Não registrei este.');
      return null;
    }
    await b.query(`UPDATE propostas SET estado='enviando', confirmada_em=now() WHERE id=$1`, [propostaId]);
    await dizer(b, conversaId, 'assistente', 'Confirmação recebida. Estou registrando o acordo, só um instante.');
    return atual as { associado_id: string; boletos: string[]; plano: Plano };
  });
  if (!p) return;

  const concluir = (estado: string, texto: string | null, extra: { acordoId?: string; passar?: string } = {}) => transacao(s.banco, async (b) => {
    await lerConversa(b, conversaId, true);
    // Se a varredura já marcou como incerta, não desfazemos, a não ser que tenhamos a confirmação do ERP.
    const r = await b.query(`UPDATE propostas SET estado=$2, acordo_id=$3 WHERE id=$1 AND (estado='enviando' OR ($2='registrada' AND estado='incerta'))`, [propostaId, estado, extra.acordoId ?? null]);
    if (!r.rowCount) return;
    if (texto) await dizer(b, conversaId, 'assistente', texto);
    if (extra.passar) await passarParaHumano(b, conversaId, estado === 'incerta' ? 'acordo_incerto' : 'falha_tecnica', extra.passar);
  });

  let ok: Awaited<ReturnType<typeof autorizarAcordo>>;
  try { ok = await autorizarAcordo(s, conversaId, propostaId); }
  catch (e) {
    if (e instanceof AcaoBloqueada) return await concluir('recusada', BLOQUEADO);
    return await concluir('aberta', 'O sistema da associação não respondeu e o acordo NÃO foi registrado. Você pode confirmar de novo em alguns minutos.');
  }
  if ('recusa' in ok) return await concluir('recusada', ok.recusa);
  try {
    const { acordoId } = await s.consulta.erp.registrarAcordo(ok.pedido, ok.passe);
    log.info('acordo_registrado', { conversa: conversaId, acordo: acordoId });
    await concluir('registrada', `Acordo ${acordoId} registrado em ${p.plano.vezes} vezes. A entrada de ${formatar(p.plano.entrada)} vence hoje. O atraso de qualquer parcela cancela o acordo e volta o débito original. Eu não consigo emitir os boletos das parcelas por aqui; para recebê-los, escreva "atendente".`, { acordoId });
  } catch (e) {
    if (e instanceof AcaoBloqueada) return await concluir('recusada', BLOQUEADO); // o passe é conferido antes do envio
    if (e instanceof ErroErp && e.naoEnviado) {
      return await concluir('aberta', 'O sistema da associação está fora do ar e o acordo NÃO foi registrado. Você pode confirmar de novo em alguns minutos.');
    }
    log.erro('acordo_incerto', { conversa: conversaId, erro: e });
    if (e instanceof ErroErp && e.status && e.status < 500) {
      return await concluir('recusada', 'O sistema da associação não aceitou este acordo, então ele não foi registrado.', { passar: `ERP recusou o acordo (${e.status}). Verificar o motivo.` });
    }
    await concluir('incerta', INCERTO, { passar: RESUMO_INCERTO });
  }
}

const BLOQUEADO = 'Por segurança, este acordo não foi registrado. Se ainda quiser parcelar, me peça que eu calculo de novo.';
const INCERTO = 'O sistema da associação falhou no meio do registro e não tenho certeza se o acordo entrou. Não vou tentar de novo para não registrar em dobro. Um atendente vai conferir. Não pague nada até ele confirmar.';
const RESUMO_INCERTO = 'O associado confirmou o acordo, mas o ERP não respondeu direito. CONFERIR no ERP se o acordo existe ANTES de registrar outro.';

/** Processo que caiu no meio do registro: ninguém sabe se o ERP recebeu, então vira dúvida para um humano. */
export async function varrerAcordosPresos(s: Servicos): Promise<void> {
  const presos = (await s.banco.query(`SELECT id, conversa_id FROM propostas WHERE estado='enviando' AND confirmada_em<now()-interval '90 seconds'`)).rows;
  for (const p of presos) {
    await transacao(s.banco, async (b) => {
      await lerConversa(b, p.conversa_id, true);
      const r = await b.query(`UPDATE propostas SET estado='incerta' WHERE id=$1 AND estado='enviando'`, [p.id]);
      if (!r.rowCount) return;
      await dizer(b, p.conversa_id, 'assistente', INCERTO);
      await passarParaHumano(b, p.conversa_id, 'acordo_incerto', RESUMO_INCERTO);
    });
  }
}
