import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import type { Servicos } from '../conversa/conversa.ts';
import { atualizarCatalogo, lerCatalogo, SERVICOS } from '../ia/catalogo.ts';
import { ErroConfig, lerConfigPublica, lerEtapas, modeloParaTeste, ouvinteApi, ouvinteLocal, PRECOS, salvarConfig, salvarEtapas, servidorLocal, validarUrlLocal } from '../ia/config.ts';
import { LIMITE_LOCAL_MS, modeloLocal } from '../ia/local.ts';
import { custoUsd } from '../ia/tipos.ts';
import { limpar, log } from '../log.ts';
import { lerComprovante } from '../dominio/comprovante.ts';
import { soDigitos } from '../dominio/cpf.ts';
import { fotografar, lerArquivo } from '../ia/ocr.ts';
import { buscar } from '../modelos/buscar.ts';
import { modelosAtivos } from '../modelos/motores.ts';
import { exigir } from './sessao.ts';

const Config = z.object({
  provedor: z.enum(['anthropic', 'openai']), urlBase: z.string().trim().max(300).transform((u) => u || null).nullable().default(null),
  modelo: z.string().trim().min(1).max(120), chave: z.string().trim().max(500).optional().transform((c) => c || undefined),
  precoEntrada: z.number().min(0).max(1000), precoSaida: z.number().min(0).max(1000),
});

const Alvo = Config.pick({ provedor: true, urlBase: true, chave: true });

const Externo = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().default(null);
const EtapasEntrada = z.object({ comprovanteLocalAtivo: z.boolean().default(true), comprovanteApiAtivo: z.boolean().default(true), regras: z.boolean(), localAtivo: z.boolean(), localUrl: Externo(300), localModelo: Externo(120),
  audioLocalAtivo: z.boolean(), audioLocalUrl: Externo(300), audioLocalModelo: Externo(120),
  audioApiAtivo: z.boolean(), audioApiModelo: z.string().trim().min(1).max(120), audioApiPreco: z.number().min(0).max(10) });

const SEM_MODELO = 'Nenhum modelo pronto. Escolha um na tela Modelos ou espere ele terminar de carregar.';

function silencio(): Buffer {
  const taxa = 16_000, w = Buffer.alloc(44 + taxa * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + taxa * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
  w.writeUInt32LE(taxa, 24); w.writeUInt32LE(taxa * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(taxa * 2, 40);
  return w;
}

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
  app.get('/api/admin/ia', async (req) => { await exigir(b, req, 'ia.configurar'); return { atual: (await lerConfigPublica(b)) ?? null, precos: PRECOS, servicos: SERVICOS.map(({ fonte: _f, ...x }) => x), etapas: await lerEtapas(b), ativos: await modelosAtivos(b) }; });

  app.put('/api/admin/ia', async (req, r) => {
    const eu = await exigir(b, req, 'ia.configurar');
    const d = Config.parse(req.body);
    try { await salvarConfig(b, d); } catch (e) { if (e instanceof ErroConfig) return r.code(400).send({ erro: e.message }); throw e; }
    log.info('config_ia_alterada', { por: eu.id, provedor: d.provedor, modelo: d.modelo, trocouChave: !!d.chave });
    return { atual: await lerConfigPublica(b) };
  });

  /** O que está guardado. POST porque o endereço é livre e pode ser interno: não deve parar no registro de acessos. */
  app.post('/api/admin/ia/catalogo', async (req) => { await exigir(b, req, 'ia.configurar'); return lerCatalogo(b, Alvo.parse(req.body)); });

  app.post('/api/admin/ia/catalogo/buscar', async (req, r) => {
    const eu = await exigir(b, req, 'ia.configurar');
    const d = Alvo.parse(req.body);
    try {
      const { aviso } = await atualizarCatalogo(b, s.buscar ?? buscar, d);
      const c = await lerCatalogo(b, d);
      log.info('catalogo_api_atualizado', { por: eu.id, provedor: d.provedor, modelos: c.modelos.length });
      return { ...c, aviso };
    } catch (e) { if (e instanceof ErroConfig) return r.code(400).send({ erro: e.message }); throw e; }
  });

  app.put('/api/admin/etapas', async (req, r) => {
    const eu = await exigir(b, req, 'ia.configurar');
    const d = EtapasEntrada.parse(req.body);
    try { await salvarEtapas(b, d); } catch (e) { if (e instanceof ErroConfig) return r.code(400).send({ erro: e.message }); throw e; }
    log.info('etapas_alteradas', { por: eu.id, regras: d.regras, local: d.localAtivo, modelo: d.localModelo });
    void s.etapas().catch(() => {}); // liga e já carrega o modelo local
    return { etapas: await lerEtapas(b) };
  });

  /** Usa o prompt de verdade e mede a segunda resposta: a primeira inclui carregar o modelo do disco. */
  app.post('/api/admin/etapas/testar', async (req) => {
    await exigir(b, req, 'ia.configurar');
    const d = EtapasEntrada.parse(req.body);
    if (d.localUrl) try { validarUrlLocal(d.localUrl); } catch (e) { return { ok: false, mensagem: explicar(e) }; }
    const servidor = await servidorLocal(b, 'texto', { ...d, localAtivo: true });
    if (!servidor) return { ok: false, mensagem: SEM_MODELO };
    const ms = await modeloLocal({ ...servidor, unico: false }).aquecer();
    if (ms === null) return { ok: false, mensagem: 'O modelo local não respondeu. Confira se o servidor está ligado.' };
    const seg = (ms / 1000).toFixed(1).replace('.', ',');
    return ms <= LIMITE_LOCAL_MS ? { ok: true, mensagem: `Funcionando: respondeu em ${seg} s.` }
      : { ok: false, mensagem: `Respondeu em ${seg} s, acima do limite de ${LIMITE_LOCAL_MS / 1000} s. Com um modelo por API configurado, esta etapa seria pulada. Use um modelo menor ou uma placa de vídeo.` };
  });

  /** Manda um segundo de silêncio: confere endereço, chave e modelo sem depender de uma gravação. */
  app.post('/api/admin/audio/testar', async (req) => {
    await exigir(b, req, 'ia.configurar');
    const { qual, ...d } = EtapasEntrada.extend({ qual: z.enum(['local', 'api']) }).parse(req.body);
    const inicio = Date.now();
    try {
      if (qual === 'local' && d.audioLocalUrl) validarUrlLocal(d.audioLocalUrl);
      const servidor = qual === 'local' ? await servidorLocal(b, 'audio', { ...d, audioLocalAtivo: true }) : null;
      if (qual === 'local' && !servidor) return { ok: false, mensagem: SEM_MODELO };
      const o = servidor ? ouvinteLocal(servidor, true) : await ouvinteApi(b, d);
      if (!o) return { ok: false, mensagem: 'Cadastre antes um modelo por API do tipo OpenAI.' };
      await o.transcrever(silencio(), 'audio/wav');
      return { ok: true, mensagem: `Funcionando: respondeu em ${((Date.now() - inicio) / 1000).toFixed(1).replace('.', ',')} s.` };
    } catch (e) { return { ok: false, mensagem: explicar(e) }; }
  });

  /** Lê a foto de um comprovante de exemplo e confere cada campo. Na primeira vez, inclui baixar os 6 MB do leitor. */
  app.post('/api/admin/comprovante/testar', async (req) => {
    await exigir(b, req, 'ia.configurar');
    const inicio = Date.now();
    try {
      const [{ PERSONAS, boletosDe }, { desenharComprovante, pagoHoje }] = await Promise.all([import('../../simulador/dados.ts'), import('../../simulador/comprovante.ts')]);
      const exemplo = pagoHoje(boletosDe(PERSONAS[0]!, new Set())[0]!);
      const lido = lerComprovante((await lerArquivo(await fotografar(desenharComprovante(exemplo)), 'image/jpeg')).texto);
      const certo = lido.linha === soDigitos(exemplo.linha) && lido.valor === Math.round(exemplo.valor * 100) && lido.pagoEm === exemplo.dia;
      return { ok: certo, mensagem: certo ? `Funcionando: leu a foto de exemplo em ${((Date.now() - inicio) / 1000).toFixed(1).replace('.', ',')} s.` : 'O leitor abriu a foto de exemplo, mas não achou todos os dados.' };
    } catch (e) { return { ok: false, mensagem: explicar(e) }; }
  });

  /** Testa o que o assistente usa de verdade: responder em português e chamar uma ferramenta. */
  app.post('/api/admin/ia/testar', async (req) => {
    await exigir(b, req, 'ia.configurar');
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
    await exigir(b, req, 'indicadores.ver');
    const c = (await b.query(`SELECT count(*)::int AS conversas,
        count(*) FILTER (WHERE status='encerrada' AND passada_em IS NULL AND EXISTS (SELECT 1 FROM turnos t WHERE t.conversa_id=conversas.id))::int AS resolvidas,
        count(*) FILTER (WHERE passada_em IS NOT NULL)::int AS passadas, count(*) FILTER (WHERE status='fila')::int AS "naFila"
      FROM conversas WHERE criada_em>now()-interval '7 days'`)).rows[0];
    const t = (await b.query(`SELECT count(*)::int AS turnos, COALESCE(sum(custo_usd),0)::float AS usd, count(*) FILTER (WHERE etapa='reserva' OR (etapa IS NULL AND erro IS NOT NULL))::int AS "semIa",
        count(*) FILTER (WHERE cardinality(guarda)>0)::int AS guarda,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY espera_ms)::float AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY espera_ms)::float AS p95
      FROM turnos WHERE criado_em>now()-interval '7 days'`)).rows[0];
    t.usd += (await b.query(`SELECT COALESCE(sum(custo_usd),0)::float AS usd FROM anexos WHERE criado_em>now()-interval '7 days'`)).rows[0].usd; // transcrição de áudio
    // dia no fuso de quem lê o painel; dias sem conversa aparecem com zero
    const porDia = (await b.query(`SELECT to_char(d, 'YYYY-MM-DD') AS dia, count(c.id)::int AS conversas, count(c.passada_em)::int AS passadas
      FROM generate_series((now() AT TIME ZONE 'America/Sao_Paulo')::date - 6, (now() AT TIME ZONE 'America/Sao_Paulo')::date, interval '1 day') d
      LEFT JOIN conversas c ON (c.criada_em AT TIME ZONE 'America/Sao_Paulo')::date = d::date GROUP BY d ORDER BY d`)).rows;
    const motivos = (await b.query(`SELECT motivo, count(*)::int AS n FROM conversas WHERE motivo IS NOT NULL AND passada_em>now()-interval '7 days' GROUP BY motivo ORDER BY n DESC, motivo LIMIT 6`)).rows;
    // Quem deu cada resposta. A economia supõe que, sem as etapas gratuitas, cada pedido custaria a média de uma chamada à API.
    const etapas = (await b.query(`SELECT etapa, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY espera_ms)::float AS p50 FROM turnos
      WHERE criado_em>now()-interval '7 days' AND NOT descartado AND etapa IS NOT NULL GROUP BY etapa`)).rows;
    const e = (await b.query(`SELECT avg(custo_usd) FILTER (WHERE custo_usd>0)::float AS media,
        count(*) FILTER (WHERE NOT descartado AND custo_usd=0 AND etapa IN ('regras','local') AND tentativas<>'[]')::int AS gratis
      FROM turnos WHERE criado_em>now()-interval '7 days'`)).rows[0];
    const economia = e.media ? e.media * e.gratis * config.cambio : null;
    return { ...c, ...t, etapas, economia, porDia, motivos, custoPorResolvida: c.resolvidas ? (t.usd * config.cambio) / c.resolvidas : null, cambio: config.cambio };
  });
}
