import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import type { Servicos } from '../conversa/conversa.ts';
import { ErroConfig, lerConfigPublica, modeloParaTeste, PRECOS, salvarConfig } from '../ia/config.ts';
import { custoUsd } from '../ia/tipos.ts';
import { limpar, log } from '../log.ts';
import { sessao } from './sessao.ts';

const Config = z.object({
  provedor: z.enum(['anthropic', 'openai']), urlBase: z.string().trim().max(300).transform((u) => u || null).nullable().default(null),
  modelo: z.string().trim().min(1).max(120), chave: z.string().trim().max(500).optional().transform((c) => c || undefined),
  precoEntrada: z.number().min(0).max(1000), precoSaida: z.number().min(0).max(1000),
});

/** O erro do provedor pode repetir parte da chave: traduzimos os casos comuns e limpamos o resto. */
function explicar(e: unknown, chave?: string): string {
  if (e instanceof ErroConfig) return e.message;
  const status = (e as { status?: number }).status;
  if (status === 401 || status === 403) return 'O provedor recusou a chave.';
  if (status === 404) return 'Modelo ou endereço não encontrado. Confira o nome do modelo e a URL base.';
  if (status === 429) return 'O provedor respondeu limite de uso atingido ou conta sem crédito.';
  let m = e instanceof Error ? e.message : 'Falha desconhecida';
  if (chave) m = m.replaceAll(chave, '[chave]');
  return `Não funcionou: ${limpar(m).slice(0, 300)}`;
}

export function rotasAdmin(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  app.get('/api/admin/ia', async (req) => { sessao(req, 'admin'); return { atual: (await lerConfigPublica(b)) ?? null, precos: PRECOS }; });

  app.put('/api/admin/ia', async (req, r) => {
    const { nome } = sessao(req, 'admin');
    const d = Config.parse(req.body);
    try { await salvarConfig(b, d); } catch (e) { if (e instanceof ErroConfig) return r.code(400).send({ erro: e.message }); throw e; }
    log.info('config_ia_alterada', { por: nome, provedor: d.provedor, modelo: d.modelo, trocouChave: !!d.chave });
    return { atual: await lerConfigPublica(b) };
  });

  /** Testa o que o assistente usa de verdade: responder em português e chamar uma ferramenta. */
  app.post('/api/admin/ia/testar', async (req) => {
    sessao(req, 'admin');
    const d = Config.parse(req.body);
    const inicio = Date.now();
    try {
      const m = await modeloParaTeste(b, d);
      const resposta = await m.gerar({ sistema: 'Você testa uma conexão. Chame a ferramenta ping.', mensagens: [{ papel: 'user', texto: 'Chame a ferramenta ping agora.' }],
        ferramentas: [{ nome: 'ping', descricao: 'Confirma a conexão.', parametros: { type: 'object', properties: {}, required: [], additionalProperties: false } }] });
      const ferramenta = resposta.chamadas.some((c) => c.nome === 'ping');
      return { ok: ferramenta, ms: Date.now() - inicio, custoUsd: custoUsd(m, resposta.uso),
        mensagem: ferramenta ? 'Conexão e uso de ferramentas funcionando.' : 'O modelo respondeu, mas não chamou a ferramenta. O assistente depende disso: use outro modelo.' };
    } catch (e) { return { ok: false, ms: Date.now() - inicio, custoUsd: 0, mensagem: explicar(e, d.chave) }; }
  });

  app.get('/api/admin/metricas', async (req) => {
    sessao(req, 'admin');
    const c = (await b.query(`SELECT count(*)::int AS conversas,
        count(*) FILTER (WHERE status='encerrada' AND passada_em IS NULL AND EXISTS (SELECT 1 FROM turnos t WHERE t.conversa_id=conversas.id))::int AS resolvidas,
        count(*) FILTER (WHERE passada_em IS NOT NULL)::int AS passadas, count(*) FILTER (WHERE status='fila')::int AS "naFila"
      FROM conversas WHERE criada_em>now()-interval '7 days'`)).rows[0];
    const t = (await b.query(`SELECT count(*)::int AS turnos, COALESCE(sum(custo_usd),0)::float AS usd, count(*) FILTER (WHERE erro IS NOT NULL)::int AS "semIa",
        count(*) FILTER (WHERE cardinality(guarda)>0)::int AS guarda,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY espera_ms)::float AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY espera_ms)::float AS p95
      FROM turnos WHERE criado_em>now()-interval '7 days'`)).rows[0];
    return { ...c, ...t, custoPorResolvida: c.resolvidas ? (t.usd * config.cambio) / c.resolvidas : null, cambio: config.cambio };
  });
}
