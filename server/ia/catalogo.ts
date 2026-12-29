import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { type Banco, type Executor, transacao } from '../banco.ts';
import { log } from '../log.ts';
import type { Buscar } from '../modelos/buscar.ts';
import { chaveParaUsar, type DadosConfig, ErroConfig, type Provedor, validarUrl } from './config.ts';

/** `fonte`: como o models.dev chama o provedor. `provedor`: o formato da API, que decide qual cliente usar. */
export const SERVICOS: { id: string; nome: string; provedor: Provedor; urlBase: string | null; fonte: string }[] = [
  { id: 'anthropic', nome: 'Anthropic', provedor: 'anthropic', urlBase: null, fonte: 'anthropic' },
  { id: 'openai', nome: 'OpenAI', provedor: 'openai', urlBase: null, fonte: 'openai' },
  { id: 'gemini', nome: 'Google Gemini', provedor: 'openai', urlBase: 'https://generativelanguage.googleapis.com/v1beta/openai', fonte: 'google' },
  { id: 'groq', nome: 'Groq', provedor: 'openai', urlBase: 'https://api.groq.com/openai/v1', fonte: 'groq' },
  { id: 'openrouter', nome: 'OpenRouter', provedor: 'openai', urlBase: 'https://openrouter.ai/api/v1', fonte: 'openrouter' },
  { id: 'deepseek', nome: 'DeepSeek', provedor: 'openai', urlBase: 'https://api.deepseek.com', fonte: 'deepseek' },
  { id: 'mistral', nome: 'Mistral', provedor: 'openai', urlBase: 'https://api.mistral.ai/v1', fonte: 'mistral' },
  { id: 'xai', nome: 'xAI', provedor: 'openai', urlBase: 'https://api.x.ai/v1', fonte: 'xai' },
];
const FONTE = 'https://models.dev/api.json', LIMITE_BYTES = 40_000_000, MAX_MODELOS = 3000;

type Alvo = Pick<DadosConfig, 'provedor' | 'urlBase' | 'chave'>;
const semBarra = (u: string | null) => u?.replace(/\/+$/, '') || null;
const OFICIAL: Record<Provedor, string> = { anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com/v1' };
const servicoDe = (a: Alvo) => SERVICOS.find((s) => s.provedor === a.provedor && (semBarra(a.urlBase) ?? OFICIAL[a.provedor]) === (s.urlBase ?? OFICIAL[s.provedor]));
const chaveDoCache = (a: Alvo) => servicoDe(a)?.id ?? `${a.provedor} ${semBarra(a.urlBase)}`;

export interface ModeloApi { modelo: string; nome: string; entrada: number | null; saida: number | null; contexto: number | null; lancadoEm: string | null; naConta: boolean }
export interface Catalogo { modelos: ModeloApi[]; origem: string | null; buscadoEm: Date | null }

export async function lerCatalogo(b: Executor, a: Alvo): Promise<Catalogo> {
  const s = chaveDoCache(a);
  const [m, q] = [await b.query('SELECT * FROM catalogo_api WHERE servico=$1 ORDER BY lancado_em DESC NULLS LAST, modelo', [s]), await b.query('SELECT * FROM catalogo_api_buscas WHERE servico=$1', [s])];
  const n = (v: string | null) => (v === null ? null : Number(v));
  return { origem: q.rows[0]?.origem ?? null, buscadoEm: q.rows[0]?.buscado_em ?? null,
    modelos: m.rows.map((r) => ({ modelo: r.modelo, nome: r.nome, entrada: n(r.preco_entrada), saida: n(r.preco_saida), contexto: r.contexto, lancadoEm: r.lancado_em, naConta: r.na_conta })) };
}

const Preco = z.number().min(0).max(1000);
const Item = z.object({ id: z.string().min(1).max(120), name: z.string().max(200), tool_call: z.boolean().optional(), status: z.string().optional(), release_date: z.string().max(10).optional(),
  modalities: z.object({ output: z.array(z.string()) }), limit: z.object({ context: z.number().int().min(0).max(2_000_000_000) }).optional(), cost: z.object({ input: Preco, output: Preco }).optional().catch(undefined) });
const Publicado = z.record(z.string(), z.object({ models: z.record(z.string(), z.unknown()) }));

async function lerTudo(r: IncomingMessage): Promise<string> {
  const partes: Buffer[] = []; let n = 0;
  for await (const p of r) { if ((n += p.length) > LIMITE_BYTES) throw new Error('resposta grande demais'); partes.push(p); }
  return Buffer.concat(partes).toString();
}

/** Só entra o que o assistente consegue usar: responde em texto, chama ferramentas e não está sendo desligado. */
async function publicados(buscar: Buscar): Promise<Map<string, ModeloApi[]>> {
  const tudo = Publicado.parse(JSON.parse(await lerTudo(await buscar(FONTE, { sinal: AbortSignal.timeout(30_000) }))));
  return new Map(SERVICOS.map((s) => [s.id, Object.values(tudo[s.fonte]?.models ?? {}).flatMap((x) => {
    const m = Item.safeParse(x).data; // um item estranho não derruba a lista
    if (!m?.tool_call || m.status === 'deprecated' || !m.modalities.output.includes('text')) return [];
    return [{ modelo: m.id, nome: m.name, entrada: m.cost?.input ?? null, saida: m.cost?.output ?? null, contexto: m.limit?.context || null, lancadoEm: m.release_date ?? null, naConta: false }];
  })]));
}

/** O que o próprio provedor lista para a chave. Nenhum deles informa preço num formato comum. */
async function daConta(a: Alvo, chave: string): Promise<string[]> {
  const base = semBarra(a.urlBase) ?? OFICIAL[a.provedor];
  const [url, headers] = a.provedor === 'anthropic' ? [`${base}/v1/models?limit=1000`, { 'x-api-key': chave, 'anthropic-version': '2023-06-01' }] : [`${base}/models`, { authorization: `Bearer ${chave}` }];
  // sem seguir redirecionamento: a chave não pode acabar em outro servidor
  const r = await fetch(url, { headers: headers as Record<string, string>, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!r.ok) { await r.body?.cancel(); throw new ErroConfig(r.status === 401 || r.status === 403 ? 'O provedor recusou a chave.' : `O provedor respondeu ${r.status} ao listar os modelos.`); }
  const { data } = z.object({ data: z.array(z.object({ id: z.string().min(1).max(200) })).max(MAX_MODELOS) }).parse(await r.json());
  return data.map((m) => m.id.replace(/^models\//, '')).filter((id) => id.length <= 120);
}

async function gravar(b: Executor, servico: string, origem: string, l: ModeloApi[]): Promise<void> {
  await b.query('DELETE FROM catalogo_api WHERE servico=$1', [servico]);
  await b.query(`INSERT INTO catalogo_api (servico, modelo, nome, preco_entrada, preco_saida, contexto, lancado_em, na_conta)
    SELECT $1, x.modelo, x.nome, x.entrada, x.saida, x.contexto, x."lancadoEm", x."naConta"
    FROM jsonb_to_recordset($2::jsonb) AS x(modelo text, nome text, entrada numeric, saida numeric, contexto int, "lancadoEm" text, "naConta" boolean) ON CONFLICT DO NOTHING`, [servico, JSON.stringify(l)]);
  await b.query('INSERT INTO catalogo_api_buscas (servico, origem) VALUES ($1,$2) ON CONFLICT (servico) DO UPDATE SET origem=$2, buscado_em=now()', [servico, origem]);
}

/**
 * Refaz a busca e grava. Provedor conhecido: modelos e preços do models.dev, e a conta só confirma quais ela alcança.
 * Endereço próprio: a lista vem dele, sem preço. Se a busca falhar, o que estava guardado continua valendo.
 */
export async function atualizarCatalogo(b: Banco, buscar: Buscar, a: Alvo): Promise<{ aviso: string | null }> {
  validarUrl(a.urlBase);
  const alvo = servicoDe(a);
  let chave: string | null = null;
  // chaveParaUsar só devolve a chave salva para o mesmo endereço em que ela foi salva
  try { chave = await chaveParaUsar(b, a); } catch (e) { if (!alvo || !(e instanceof ErroConfig)) throw e; }
  const conta = chave ? daConta(a, chave).then((ids) => ({ ids, erro: null }), (e: unknown) => ({ ids: null, erro: e })) : null;

  if (!alvo) {
    const { ids, erro } = (await conta)!;
    if (!ids) { log.aviso('catalogo_api_falhou', { erro }); throw erro instanceof ErroConfig ? erro : new ErroConfig('Esse endereço não respondeu com uma lista de modelos. Digite o nome do modelo.'); }
    await transacao(b, async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(4208)');
      await gravar(t, chaveDoCache(a), 'o próprio endereço', ids.map((id) => ({ modelo: id, nome: id, entrada: null, saida: null, contexto: null, lancadoEm: null, naConta: true })));
    });
    return { aviso: null };
  }

  const [lista, r] = await Promise.all([publicados(buscar).catch((e: unknown) => { log.aviso('catalogo_api_falhou', { erro: e }); throw new ErroConfig('Não consegui buscar os modelos e os preços agora. Confira a internet do servidor. Você pode digitar o modelo e os preços.'); }), conta]);
  if (!lista.get(alvo.id)!.length) throw new ErroConfig('A busca não trouxe modelos deste provedor. A lista guardada foi mantida.');
  const meus = new Set(r?.ids);
  for (const m of lista.get(alvo.id)!) m.naConta = meus.has(m.modelo);
  await transacao(b, async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(4208)'); // duas buscas juntas não se misturam
    for (const s of SERVICOS) if (lista.get(s.id)!.length) await gravar(t, s.id, 'models.dev', lista.get(s.id)!);
  });
  return { aviso: r?.erro ? `Lista atualizada, mas não confirmei os modelos da sua conta. ${r.erro instanceof ErroConfig ? r.erro.message : 'O provedor não respondeu.'}` : null };
}
