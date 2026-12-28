import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import estatico from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { config } from '../config.ts';
import { ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { log } from '../log.ts';
import { iguais, hmac } from '../segredos.ts';
import { rotasAdmin } from './admin.ts';
import { rotasAssociado } from './associado.ts';
import { rotasPainel } from './painel.ts';
import { abrirSessao, limitePorIp, porCookie, type Papel } from './sessao.ts';

export async function criarApp(s: Servicos): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: config.proxies ? (_ip, salto) => salto < config.proxies : false, bodyLimit: 64_000 });

  app.addHook('onSend', async (req, r) => {
    r.header('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    r.header('x-content-type-options', 'nosniff');
    r.header('referrer-policy', 'no-referrer');
    if (req.url.startsWith('/api/') && !r.hasHeader('cache-control')) r.header('cache-control', 'no-store');
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, req, r) => {
    if (e instanceof ErroPedido) return r.code(e.codigo).send({ erro: e.message });
    if (e instanceof ZodError) return r.code(400).send({ erro: 'Dados inválidos.' });
    if (e.statusCode && e.statusCode < 500) return r.code(e.statusCode).send({ erro: e.statusCode === 413 ? 'O arquivo passa de 5 MB.' : 'Pedido inválido.' });
    log.erro('http', { rota: req.routeOptions.url, erro: e });
    return r.code(500).send({ erro: 'Falha interna. Tente de novo.' });
  });

  const tentativas = limitePorIp(10, 15 * 60_000);
  app.post('/api/entrar', async (req, r) => {
    tentativas(req);
    const d = z.object({ papel: z.enum(['admin', 'atendente']), senha: z.string().max(200), nome: z.string().trim().max(60).default('') }).parse(req.body);
    const certa = d.papel === 'admin' ? config.senhaAdmin : config.senhaAtendente;
    if (!iguais(hmac('senha', d.senha), hmac('senha', certa))) throw new ErroPedido(401, 'Senha incorreta.');
    if (d.papel === 'atendente' && d.nome.length < 2) throw new ErroPedido(400, 'Informe seu nome.');
    abrirSessao(req, r, d.papel as Papel, d.nome || 'admin');
    return { ok: true };
  });
  app.post('/api/sair', async (req, r) => { porCookie(req, r, 'admin', '', 0); porCookie(req, r, 'atendente', '', 0); return { ok: true }; });
  app.get('/api/saude', async () => { await s.banco.query('SELECT 1'); return { ok: true }; });

  rotasAssociado(app, s);
  rotasPainel(app, s);
  rotasAdmin(app, s);

  const pasta = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(pasta)) {
    await app.register(estatico, { root: pasta });
    app.setNotFoundHandler((req, r) => (req.method === 'GET' && !req.url.startsWith('/api/') ? r.sendFile('index.html') : r.code(404).send({ erro: 'Não encontrado.' })));
  }
  return app;
}
