import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CORES, PERMISSOES, TELAS } from '../acesso/permissoes.ts';
import * as acesso from '../acesso/usuarios.ts';
import { ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { log } from '../log.ts';
import { naoLidas } from '../notificacoes.ts';
import { marcarAtor } from '../registro.ts';
import { exigir, lerCookie, limitador, logado, porCookie } from './sessao.ts';

const Id = z.object({ id: z.uuid() });
const Usuario = z.object({ nome: z.string().trim().min(2).max(60), email: z.string().trim().max(200).regex(/^[^\s@]+@[^\s@]+$/), perfilId: z.uuid(), ativo: z.boolean() });
const Perfil = z.object({ nome: z.string().trim().min(2).max(40), descricao: z.string().trim().max(200).default(''), cor: z.enum(CORES), permissoes: z.array(z.string().max(60)).max(50), inicio: z.string().max(40) });

export function rotasAcesso(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  const porIp = limitador(40, 15 * 60_000), porConta = limitador(8, 15 * 60_000);

  app.post('/api/entrar', async (req, r) => {
    const d = z.object({ email: z.string().trim().max(200), senha: z.string().max(200) }).parse(req.body);
    const conta = `${req.ip} ${d.email.toLowerCase()}`; // com o IP junto, ninguém tranca a conta de outra pessoa de fora
    porIp.contar(req.ip);
    // tentativa já barrada não gasta a cota do IP: uma pessoa insistindo não tranca o escritório inteiro
    try { porConta.contar(conta); } catch (e) { porIp.devolver(req.ip); throw e; }
    const ok = await acesso.entrar(b, d.email, d.senha);
    if (!ok) { log.aviso('entrada_recusada', { ip: req.ip }); throw new ErroPedido(401, 'E-mail ou senha incorretos.'); }
    porIp.devolver(req.ip); porConta.zerar(conta); marcarAtor(req, ok.eu.id);
    porCookie(req, r, 'equipe', ok.token, acesso.DURACAO_S);
    log.info('entrada', { usuario: ok.eu.id });
    return ok.eu;
  });
  app.post('/api/sair', async (req, r) => {
    const token = lerCookie(req, 'equipe');
    const eu = await acesso.daSessao(b, token);
    if (eu) marcarAtor(req, eu.id);
    if (token) await acesso.sair(b, token);
    porCookie(req, r, 'equipe', '', 0);
    return { ok: true };
  });
  app.get('/api/eu', async (req) => { const eu = await logado(b, req); return { ...eu, naoLidas: eu.permissoes.includes('notificacoes.ver') ? await naoLidas(b, eu.id) : 0 }; });
  app.put('/api/eu/senha', async (req) => {
    const eu = await logado(b, req);
    const d = z.object({ atual: z.string().max(200), nova: z.string().max(200) }).parse(req.body);
    if (d.nova.length < 10) throw new ErroPedido(400, 'Use pelo menos 10 caracteres na nova senha.');
    porConta.contar(`senha ${eu.id}`);
    await acesso.trocarSenha(b, eu, d.atual, d.nova, lerCookie(req, 'equipe')!);
    porConta.zerar(`senha ${eu.id}`);
    log.info('senha_trocada', { usuario: eu.id });
    return { ok: true };
  });

  app.get('/api/usuarios', async (req) => { await exigir(b, req, 'usuarios.gerenciar'); return acesso.listarUsuarios(b); });
  app.post('/api/usuarios', async (req, r) => {
    const eu = await exigir(b, req, 'usuarios.gerenciar');
    const novo = await acesso.criarUsuario(b, eu, Usuario.omit({ ativo: true }).parse(req.body));
    log.info('usuario_criado', { por: eu.id, usuario: novo.id });
    return r.code(201).send(novo);
  });
  app.put('/api/usuarios/:id', async (req) => {
    const eu = await exigir(b, req, 'usuarios.gerenciar'), { id } = Id.parse(req.params), d = Usuario.parse(req.body);
    await acesso.editarUsuario(b, eu, id, d);
    log.info('usuario_alterado', { por: eu.id, usuario: id, perfil: d.perfilId, ativo: d.ativo });
    return { ok: true };
  });
  app.post('/api/usuarios/:id/senha', async (req) => {
    const eu = await exigir(b, req, 'usuarios.gerenciar'), { id } = Id.parse(req.params);
    if (id === eu.id) throw new ErroPedido(400, 'Para a sua senha, use Minha senha.');
    const senha = await acesso.redefinirSenha(b, eu, id);
    log.info('senha_redefinida', { por: eu.id, usuario: id });
    return { senha };
  });

  // quem gerencia a equipe também precisa da lista, para escolher o perfil de cada pessoa
  app.get('/api/perfis', async (req) => { await exigir(b, req, 'perfis.gerenciar', 'usuarios.gerenciar'); return { perfis: await acesso.listarPerfis(b), permissoes: PERMISSOES, telas: TELAS, cores: CORES }; });
  app.post('/api/perfis', async (req, r) => {
    const eu = await exigir(b, req, 'perfis.gerenciar');
    const id = await acesso.criarPerfil(b, eu, Perfil.parse(req.body));
    log.info('perfil_criado', { por: eu.id, perfil: id });
    return r.code(201).send({ id });
  });
  app.put('/api/perfis/:id', async (req) => {
    const eu = await exigir(b, req, 'perfis.gerenciar'), { id } = Id.parse(req.params), d = Perfil.parse(req.body);
    await acesso.editarPerfil(b, eu, id, d);
    log.info('perfil_alterado', { por: eu.id, perfil: id, permissoes: d.permissoes });
    return { ok: true };
  });
  app.delete('/api/perfis/:id', async (req) => {
    const eu = await exigir(b, req, 'perfis.gerenciar'), { id } = Id.parse(req.params);
    await acesso.apagarPerfil(b, eu, id);
    log.info('perfil_apagado', { por: eu.id, perfil: id });
    return { ok: true };
  });
}
