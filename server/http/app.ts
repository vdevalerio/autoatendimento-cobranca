import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import estatico from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { config } from '../config.ts';
import { ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { log } from '../log.ts';
import { ligarRegistro } from '../registro.ts';
import { rotasAcesso } from './acesso.ts';
import { rotasAdmin } from './admin.ts';
import { rotasAssociado } from './associado.ts';
import { rotasCanais } from './canais.ts';
import { rotasModelos } from './modelos.ts';
import { rotasPainel } from './painel.ts';
import { rotasSistema } from './sistema.ts';

export async function criarApp(s: Servicos): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: config.proxies ? (_ip, salto) => salto < config.proxies : false, bodyLimit: 64_000 });

  app.addHook('onSend', async (req, r) => {
    r.header('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    r.header('x-content-type-options', 'nosniff');
    r.header('referrer-policy', 'no-referrer');
    if (req.url.startsWith('/api/') && !r.hasHeader('cache-control')) r.header('cache-control', 'no-store');
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, req, r) => {
    if (e instanceof ErroPedido) return r.code(e.codigo).send({ erro: e.message });
    if (e instanceof ZodError) return r.code(400).send({ erro: 'Dados inválidos.' });
    if (e.statusCode && e.statusCode < 500) return r.code(e.statusCode).send({ erro: e.statusCode === 413 ? 'O arquivo é grande demais.' : 'Pedido inválido.' });
    log.erro('http', { rota: req.routeOptions.url, erro: e });
    return r.code(500).send({ erro: 'Falha interna. Tente de novo.' });
  });

  const rotas = ligarRegistro(app, s.banco);
  app.get('/api/saude', async () => { await s.banco.query('SELECT 1'); return { ok: true }; });

  rotasAcesso(app, s);
  rotasAssociado(app, s);
  rotasPainel(app, s);
  rotasAdmin(app, s);
  rotasModelos(app, s);
  rotasCanais(app, s);
  rotasSistema(app, s, rotas);

  const pasta = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(pasta)) {
    await app.register(estatico, { root: pasta });
    app.setNotFoundHandler((req, r) => (req.method === 'GET' && !req.url.startsWith('/api/') ? r.sendFile('index.html') : r.code(404).send({ erro: 'Não encontrado.' })));
  }
  return app;
}
