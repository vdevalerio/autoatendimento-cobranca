import { randomUUID } from 'node:crypto';
import { transacao } from '../banco.ts';
import { config } from '../config.ts';
import { log } from '../log.ts';
import { abrirPortao } from '../seguranca/portao.ts';
import { saldoDa } from '../agente/orcamento.ts';
import { carregarSituacao } from '../agente/situacao.ts';
import { rodarTurno, type Historico, type Turno } from '../agente/turno.ts';
import { gravarProposta, propostaAberta, temAcordoAtivo, varrerAcordosPresos } from './acordos.ts';
import { ultimoComprovante } from './comprovantes.ts';
import { type Conversa, dizer, encerrar, type Servicos } from './conversa.ts';
import { codigoAtivo } from './identidade.ts';
import { passarParaHumano } from './passagem.ts';

const SIMULTANEAS = 40, MAX_DESCARTES = 2, MAX_TURNOS = 40;

/** Consome a fila que mora na tabela `conversas`. Várias instâncias podem rodar juntas: a trava impede resposta dupla. */
export class Processador {
  private ativas = new Set<Promise<void>>();
  private ligado = false;
  private timers: NodeJS.Timeout[] = [];
  constructor(private readonly s: Servicos) {}

  iniciar(): void {
    this.ligado = true;
    void this.laco();
    this.timers.push(setInterval(() => void this.manutencao().catch((e) => log.erro('manutencao', { erro: e })), 15_000));
  }
  async parar(): Promise<void> {
    this.ligado = false;
    this.timers.forEach(clearInterval);
    await Promise.allSettled(this.ativas);
  }

  private async laco() {
    while (this.ligado) {
      let pegou = false;
      if (this.ativas.size < SIMULTANEAS) {
        const c = await this.pegar().catch((e) => { log.erro('fila', { erro: e }); return null; });
        if (c) {
          pegou = true;
          const t = this.processar(c).catch((e) => log.erro('turno', { conversa: c.id, erro: e })).finally(() => this.ativas.delete(t));
          this.ativas.add(t);
        }
      }
      if (!pegou) await new Promise((r) => setTimeout(r, 150));
    }
  }

  private async pegar(): Promise<Conversa | null> {
    return (await this.s.banco.query(`UPDATE conversas SET trava=$1, trava_ate=now()+interval '90 seconds' WHERE id=(
      SELECT id FROM conversas WHERE processar_em<=now() AND status='bot' AND (trava IS NULL OR trava_ate<now())
        AND NOT EXISTS (SELECT 1 FROM anexos a WHERE a.conversa_id=conversas.id AND a.tipo LIKE 'audio/%' AND a.estado IN ('baixar','transcrever')) -- espera o áudio virar texto
      ORDER BY processar_em FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, [randomUUID()])).rows[0] ?? null;
  }

  private async processar(c: Conversa): Promise<void> {
    const { banco, consulta } = this.s;
    const linhas = (await banco.query('SELECT * FROM (SELECT * FROM mensagens WHERE conversa_id=$1 ORDER BY id DESC LIMIT 30) x ORDER BY id', [c.id])).rows;
    const pendentes = linhas.filter((m) => m.pendente);
    const ate = linhas.at(-1)?.id ?? 0;
    // pedido feito antes de se identificar: a espera conta de quando ele pôde ser atendido
    const desde: number = Math.max(pendentes[0]?.criada_em.getTime() ?? Date.now(), c.identificado_em?.getTime() ?? 0);

    // Marca e escreve na mesma transação: separados, a resposta entrava no meio e o aviso aparecia depois dela.
    const lento = setTimeout(() => void transacao(banco, async (b) => {
      const r = await b.query('UPDATE conversas SET aviso_lentidao=true WHERE id=$1 AND trava=$2 AND NOT aviso_lentidao', [c.id, c.trava]);
      if (r.rowCount) await dizer(b, c.id, 'sistema', 'O sistema da associação está mais lento que o normal. Continuo aqui consultando para você.');
    }).catch(() => {}), Math.max(0, config.avisoLentidaoMs - (Date.now() - c.processar_em!.getTime())));

    let t: Turno;
    try {
      const [aguardando, proposta, acordo, turnos, etapas, saldo, comprovante] = await Promise.all([
        codigoAtivo(banco, c.id), propostaAberta(banco, c.id), c.associado_id ? temAcordoAtivo(banco, c.associado_id) : false,
        banco.query('SELECT count(*)::int AS n FROM turnos WHERE conversa_id=$1', [c.id]), this.s.etapas(), saldoDa(banco, c.id), ultimoComprovante(banco, c.id)]);
      if (turnos.rows[0].n >= MAX_TURNOS) {
        t = { ...VAZIO, etapa: 'regras', falas: [{ texto: 'Já conversamos bastante e ainda não resolvi. Uma pessoa vai continuar daqui.' }], passar: { motivo: 'reclamacao', resumo: 'Conversa longa sem solução com o assistente.' } };
      } else {
        const situacao = await carregarSituacao(consulta, { associadoId: c.associado_id, nome: c.associado_nome, veiculos: c.veiculos,
          aguardandoCodigo: aguardando, propostaAberta: !!proposta, acordoAtivo: acordo, comprovante });
        t = await rodarTurno({ historico: linhas as Historico[], situacao, etapas, acesso: abrirPortao(this.s, c.id), abusos: c.abusos, saldo });
      }
    } catch (e) {
      log.erro('turno_falhou', { conversa: c.id, erro: e });
      t = { ...VAZIO, erro: 'falha interna', falas: [{ texto: 'Tive um problema aqui e não consegui responder. Para você não ficar esperando, vou chamar uma pessoa.' }],
        passar: { motivo: 'falha_tecnica', resumo: 'O assistente falhou ao responder. Ler a última mensagem.' } };
    } finally { clearTimeout(lento); }
    await this.publicar(c, t, ate, desde);
  }

  /** Tudo ou nada: ou o turno inteiro aparece, ou é descartado porque chegou mensagem nova enquanto pensávamos. */
  private async publicar(c: Conversa, t: Turno, ate: string, desde: number): Promise<void> {
    await transacao(this.s.banco, async (b) => {
      const atual = (await b.query('SELECT status, trava, descartes FROM conversas WHERE id=$1 FOR UPDATE', [c.id])).rows[0];
      const minha = atual.trava === c.trava && atual.status === 'bot';
      const novas = !!(await b.query('SELECT 1 FROM mensagens WHERE conversa_id=$1 AND id>$2 AND pendente LIMIT 1', [c.id, ate])).rowCount;
      const descartar = !minha || (novas && atual.descartes < MAX_DESCARTES);
      await b.query(`INSERT INTO turnos (conversa_id, modelo, tokens_entrada, tokens_saida, tokens_cache, custo_usd, ia_ms, espera_ms, ferramentas, guarda, erro, descartado, etapa, tentativas)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [c.id, t.modelo, t.uso.entrada + t.uso.cacheLido + t.uso.cacheEscrito, t.uso.saida, t.uso.cacheLido, t.custoUsd,
        t.iaMs, descartar ? null : Date.now() - desde, JSON.stringify(t.ferramentas), t.guarda, t.erro ?? null, descartar, t.etapa, JSON.stringify(t.tentativas)]);
      if (!minha) { await b.query('UPDATE conversas SET trava=NULL WHERE id=$1 AND trava=$2', [c.id, c.trava]); return; }
      if (descartar) { await b.query('UPDATE conversas SET trava=NULL, descartes=descartes+1 WHERE id=$1', [c.id]); return; }

      for (const f of t.falas) await dizer(b, c.id, 'assistente', f.texto, f.cartao);
      if (t.proposta) await gravarProposta(b, c.id, t.proposta);
      await b.query('UPDATE mensagens SET pendente=false WHERE conversa_id=$1 AND id<=$2 AND pendente', [c.id, ate]);
      await b.query(`UPDATE conversas SET trava=NULL, descartes=0, abusos=abusos+$2, aviso_lentidao=false, atividade_em=now() ${novas ? '' : ', processar_em=NULL'} WHERE id=$1`, [c.id, t.abuso ? 1 : 0]);
      if (t.passar) await passarParaHumano(b, c.id, t.passar.motivo, t.passar.resumo);
    });
  }

  async manutencao(): Promise<void> {
    await varrerAcordosPresos(this.s);
    const ociosa = `status='bot' AND processar_em IS NULL AND atividade_em<now()-make_interval(mins=>$1)`;
    const ociosas = (await this.s.banco.query(`SELECT id FROM conversas WHERE ${ociosa} LIMIT 200`, [config.inatividadeMin])).rows;
    for (const o of ociosas) {
      await transacao(this.s.banco, async (b) => {
        // Confere de novo, já com a trava: a pessoa pode ter escrito depois da lista. Travada por outro é sinal de que está viva.
        if (!(await b.query(`SELECT 1 FROM conversas WHERE id=$2 AND ${ociosa} FOR UPDATE SKIP LOCKED`, [config.inatividadeMin, o.id])).rowCount) return;
        await encerrar(b, o.id, 'inatividade', 'Conversa encerrada por falta de atividade. Quando precisar, é só começar outra.');
      });
    }
  }
}
const VAZIO: Turno = { etapa: 'reserva', tentativas: [], falas: [], modelo: 'sem-ia', uso: { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 }, custoUsd: 0, iaMs: 0, ferramentas: [], guarda: [] };
