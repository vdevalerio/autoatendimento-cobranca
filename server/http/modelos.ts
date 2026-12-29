import { totalmem } from 'node:os';
import type { FastifyInstance } from 'fastify';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { log } from '../log.ts';
import { ErroModelo } from '../modelos/arquivo.ts';
import { examinar } from '../modelos/buscar.ts';
import { CATALOGO } from '../modelos/catalogo.ts';
import { TIPOS, verMotor } from '../modelos/motores.ts';
import { exigir } from './sessao.ts';

type PorId = { Params: { id: string } };

/** Baixar, enviar, trocar e apagar modelos. O mesmo caminho para todos os tipos. */
export function rotasModelos(app: FastifyInstance, s: Servicos): void {
  const b = s.banco, d = s.deposito;
  const tentar = async <T>(f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) {
      if (e instanceof ErroModelo) throw new ErroPedido(400, e.message);
      if (e instanceof Error && !(e as { statusCode?: number }).statusCode && /repositório|ENOTFOUND|EAI_AGAIN|ECONN|resposta|socket/i.test(e.message)) throw new ErroPedido(502, 'Não consegui falar com o repositório. Confira o link e a internet do servidor.');
      throw e;
    }
  };

  app.get('/api/admin/modelos', async (req) => {
    await exigir(b, req, 'ia.configurar');
    await d.varrer().catch((e) => log.erro('modelo_varredura', { erro: e })); // a lista ainda abre
    const [modelos, livre, e] = await Promise.all([d.listar(), d.livre(), b.query('SELECT local_ativo AS "ligadoTexto", audio_local_ativo AS "ligadoAudio", local_url IS NOT NULL AS "externoTexto", audio_local_url IS NOT NULL AS "externoAudio" FROM config_etapas')]);
    const c = e.rows[0];
    const motores = Object.fromEntries(await Promise.all(TIPOS.map(async (t) => {
      const [ligado, externo] = t === 'texto' ? [c.ligadoTexto, c.externoTexto] : [c.ligadoAudio, c.externoAudio];
      return [t, { ligado, externo: ligado && externo, estado: (await verMotor(t, ligado && !externo ? modelos.find((m) => m.ativo && m.tipo === t)?.arquivo ?? null : null, true)).estado }];
    })));
    return { modelos: modelos.map(({ sha256: _s, arquivo, ...m }) => ({ ...m, arquivo })), catalogo: CATALOGO, motores, livre, memoria: totalmem() };
  });

  app.post('/api/admin/modelos/examinar', async (req) => {
    await exigir(b, req, 'ia.configurar');
    const { link } = z.object({ link: z.string().trim().min(3).max(2000) }).parse(req.body);
    return { opcoes: await tentar(() => examinar(link)) };
  });

  app.post('/api/admin/modelos', async (req) => {
    const eu = await exigir(b, req, 'ia.configurar');
    const p = z.union([z.object({ catalogo: z.string().max(80) }), z.object({ url: z.string().trim().max(2000) })]).parse(req.body);
    const id = await tentar(async () => {
      if ('catalogo' in p) {
        const c = CATALOGO.find((x) => x.id === p.catalogo);
        if (!c) throw new ErroModelo('Esse modelo não está no catálogo.');
        return d.baixar({ ...c, arquivo: decodeURIComponent(c.url.split('/').at(-1)!) }, 'catalogo');
      }
      // examina de novo: tamanho, licença e conferência vêm do repositório, não do navegador
      const o = (await examinar(p.url))[0]!;
      const doCatalogo = CATALOGO.find((x) => x.sha256 === o.sha256);
      return d.baixar(doCatalogo ? { ...o, nome: doCatalogo.nome, url: doCatalogo.url } : o, doCatalogo ? 'catalogo' : 'link');
    });
    log.info('modelo_baixar', { por: eu.id, modelo: id });
    return { id };
  });

  // O corpo não é lido pelo Fastify: vai em fluxo para o disco.
  app.register(async (interno) => {
    interno.removeAllContentTypeParsers();
    interno.addContentTypeParser('application/octet-stream', (_req, corpo, pronto) => pronto(null, corpo));
    interno.post<{ Querystring: { nome?: string } }>('/api/admin/modelos/enviar', async (req) => {
      const eu = await exigir(b, req, 'ia.configurar');
      const nome = z.string().trim().min(1).max(200).parse(req.query.nome);
      const id = await tentar(() => d.receber(nome, Number(req.headers['content-length']) || null, req.body as Readable));
      log.info('modelo_enviado', { por: eu.id, modelo: id });
      return { id };
    });
  });

  const acao = (rota: string, f: (id: string) => Promise<unknown>) => app.post<PorId>(`/api/admin/modelos/:id/${rota}`, async (req) => {
    const eu = await exigir(b, req, 'ia.configurar'), id = z.uuid().parse(req.params.id);
    await tentar(() => f(id));
    log.info(`modelo_${rota}`, { por: eu.id, modelo: id });
    return { ok: true };
  });
  acao('usar', async (id) => { await d.usar(id); void s.etapas().catch(() => {}); });
  acao('parar', (id) => d.pararDeUsar(id));
  acao('tentar', (id) => d.tentarDeNovo(id));
  app.delete<PorId>('/api/admin/modelos/:id', async (req) => {
    const eu = await exigir(b, req, 'ia.configurar'), id = z.uuid().parse(req.params.id);
    await tentar(() => d.apagar(id));
    log.info('modelo_apagado', { por: eu.id, modelo: id });
    return { ok: true };
  });
}
