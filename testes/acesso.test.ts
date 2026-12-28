import { afterAll, beforeAll, expect, test } from 'vitest';
import { EMAIL_ADMIN, EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { ate, Cliente, entrar, subir } from './apoio.ts';

let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); });
afterAll(() => a.derrubar());

const SENHA = 'uma-senha-nova-1';
const perfil = (nome: string, permissoes: string[], inicio: string) => ({ nome, descricao: '', cor: 'verde', permissoes, inicio });
type Pedir = Awaited<ReturnType<typeof entrar>>;
/** Cria um perfil e uma pessoa nele, já com a senha definitiva. */
async function pessoa(admin: Pedir, nome: string, permissoes: string[], inicio: string) {
  const p = await admin('POST', '/api/perfis', perfil(nome, permissoes, inicio));
  expect(p.statusCode).toBe(201);
  const email = `${nome.toLowerCase().replace(/\W/g, '')}@teste.local`;
  const u = await admin('POST', '/api/usuarios', { nome, email, perfilId: p.json().id });
  expect(u.statusCode).toBe(201);
  const primeira = await entrar(a.app, email, u.json().senha);
  expect((await primeira('PUT', '/api/eu/senha', { atual: u.json().senha, nova: 'uma-senha-nova-1' })).statusCode).toBe(200);
  return { id: u.json().id as string, perfilId: p.json().id as string, email, pedir: primeira };
}

test('um perfil criado no painel já define o que a pessoa abre e onde ela cai', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const { pedir } = await pessoa(admin, 'Supervisão', ['conversas.ver', 'indicadores.ver'], 'indicadores');
  const eu = (await pedir('GET', '/api/eu')).json();
  expect(eu).toMatchObject({ inicio: 'indicadores', permissoes: ['conversas.ver', 'indicadores.ver'], perfil: { nome: 'Supervisão' } });
  expect((await pedir('GET', '/api/painel/conversas')).statusCode).toBe(200);
  expect((await pedir('GET', '/api/admin/metricas')).statusCode).toBe(200);
  for (const url of ['/api/admin/ia', '/api/usuarios', '/api/perfis']) expect((await pedir('GET', url)).statusCode).toBe(403);
  expect((await pedir('POST', `/api/painel/conversas/${eu.id}/assumir`)).statusCode).toBe(403);
});

test('mudar o perfil ou desativar a pessoa vale na sessão que já está aberta', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const p = await pessoa(admin, 'Plantão', ['conversas.atender'], 'atendimento');
  a.ia.roteiro = () => ({ chamadas: [{ nome: 'transferir_para_atendente', args: { motivo: 'desconto', resumo: 'x' } }] });
  const c = await new Cliente(a.app, a.banco).abrir();
  await c.mandar('quero falar com gente');
  await c.esperar(/Passei sua conversa/);
  expect((await p.pedir('POST', `/api/painel/conversas/${c.id}/assumir`)).statusCode).toBe(200);
  expect((await admin('PUT', `/api/perfis/${p.perfilId}`, perfil('Plantão', ['conversas.ver'], 'atendimento'))).statusCode).toBe(200);
  expect((await p.pedir('POST', `/api/painel/conversas/${c.id}/mensagens`, { texto: 'oi' })).statusCode).toBe(403);
  // quem estava sendo atendido volta para a fila em vez de ficar falando sozinho
  await ate(async () => (await c.ver()).status === 'fila');
  expect((await admin('PUT', `/api/usuarios/${p.id}`, { nome: 'Plantão', email: p.email, perfilId: p.perfilId, ativo: false })).statusCode).toBe(200);
  expect((await p.pedir('GET', '/api/eu')).statusCode).toBe(401);
});

test('ninguém concede nem mexe em mais do que tem', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const g = await pessoa(admin, 'Gerente', ['usuarios.gerenciar', 'perfis.gerenciar', 'conversas.ver'], 'equipe');
  const { perfis } = (await admin('GET', '/api/perfis')).json();
  const adm = perfis.find((p: { protegido: boolean }) => p.protegido);
  const usuarios = (await admin('GET', '/api/usuarios')).json();
  const chefe = usuarios.find((u: { email: string }) => u.email === EMAIL_ADMIN);
  expect((await g.pedir('POST', '/api/perfis', perfil('Atalho', ['ia.configurar'], 'ia'))).statusCode).toBe(403);
  expect((await g.pedir('POST', '/api/usuarios', { nome: 'Amigo', email: 'amigo@teste.local', perfilId: adm.id })).statusCode).toBe(403);
  expect((await g.pedir('POST', `/api/usuarios/${chefe.id}/senha`)).statusCode).toBe(403);
  expect((await g.pedir('PUT', `/api/usuarios/${chefe.id}`, { nome: 'x y', email: EMAIL_ADMIN, perfilId: g.perfilId, ativo: true })).statusCode).toBe(403);
  expect((await g.pedir('PUT', `/api/perfis/${g.perfilId}`, perfil('Gerente', ['usuarios.gerenciar'], 'equipe'))).statusCode).toBe(400);
  expect((await g.pedir('PUT', `/api/usuarios/${g.id}`, { nome: 'Gerente', email: g.email, perfilId: adm.id, ativo: true })).statusCode).toBe(403);
});

test('o administrador não se tranca para fora, e perfil em uso não some', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const { perfis } = (await admin('GET', '/api/perfis')).json();
  const adm = perfis.find((p: { protegido: boolean }) => p.protegido), at = perfis.find((p: { nome: string }) => p.nome === 'Atendente');
  const eu = (await admin('GET', '/api/eu')).json();
  expect((await admin('PUT', `/api/perfis/${adm.id}`, perfil('Administrador', ['conversas.ver'], 'atendimento'))).statusCode).toBe(409);
  expect((await admin('PUT', `/api/usuarios/${eu.id}`, { nome: eu.nome, email: eu.email, perfilId: at.id, ativo: true })).statusCode).toBe(400);
  expect((await admin('PUT', `/api/usuarios/${eu.id}`, { nome: eu.nome, email: eu.email, perfilId: adm.id, ativo: false })).statusCode).toBe(400);
  expect((await admin('DELETE', `/api/perfis/${at.id}`)).statusCode).toBe(409);
  expect((await admin('POST', '/api/perfis', perfil('atendente', ['conversas.ver'], 'atendimento'))).statusCode).toBe(409);
  expect((await admin('POST', '/api/perfis', perfil('Torto', ['conversas.ver'], 'ia'))).statusCode).toBe(400);
});

test('senha temporária só serve para trocar a senha; sair encerra a sessão', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const at = (await admin('GET', '/api/perfis')).json().perfis.find((p: { nome: string }) => p.nome === 'Atendente');
  const u = (await admin('POST', '/api/usuarios', { nome: 'Nova Pessoa', email: 'Nova@Teste.local', perfilId: at.id })).json();
  const nova = await entrar(a.app, 'nova@teste.local', u.senha);
  expect((await nova('GET', '/api/eu')).json().trocarSenha).toBe(true);
  expect((await nova('GET', '/api/painel/conversas')).statusCode).toBe(403);
  expect((await nova('PUT', '/api/eu/senha', { atual: 'errada', nova: 'uma-senha-nova-1' })).statusCode).toBe(400);
  expect((await nova('PUT', '/api/eu/senha', { atual: u.senha, nova: 'uma-senha-nova-1' })).statusCode).toBe(200);
  expect((await nova('GET', '/api/painel/conversas')).statusCode).toBe(200);
  await nova('POST', '/api/sair');
  expect((await nova('GET', '/api/eu')).statusCode).toBe(401);
  // nem a senha nem o hash saem na lista
  expect((await admin('GET', '/api/usuarios')).body).not.toMatch(/senha_hash|senhaHash|uma-senha/);
});

test('senha errada e e-mail inexistente respondem igual, e tentativas demais são barradas', async () => {
  const tentar = (email: string) => a.app.inject({ method: 'POST', url: '/api/entrar', payload: { email, senha: 'x' } });
  const [x, y] = [await tentar(EMAIL_ATENDENTE), await tentar('ninguem@teste.local')];
  expect([x.statusCode, x.body]).toEqual([y.statusCode, y.body]);
  for (let i = 0; i < 8; i++) await tentar('ninguem@teste.local');
  expect((await tentar('ninguem@teste.local')).statusCode).toBe(429);
  await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente); // as outras contas seguem entrando
});

test('desativar a pessoa no meio do login ou de assumir uma conversa vale para os dois', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const p = await pessoa(admin, 'Corrida', ['conversas.atender'], 'atendimento');
  const c = await new Cliente(a.app, a.banco).abrir();
  await a.banco.query(`UPDATE conversas SET status='fila', passada_em=now() WHERE id=$1`, [c.id]);
  // a transação de quem administra ainda está aberta quando os dois pedidos chegam
  const t = await a.banco.connect();
  try {
    await t.query('BEGIN');
    await t.query(`UPDATE usuarios SET ativo=false WHERE id=$1`, [p.id]);
    const login = a.app.inject({ method: 'POST', url: '/api/entrar', payload: { email: p.email, senha: SENHA } });
    const assumir = p.pedir('POST', `/api/painel/conversas/${c.id}/assumir`);
    await new Promise((r) => setTimeout(r, 700));
    await t.query('COMMIT');
    expect((await login).statusCode).toBe(401);
    expect((await assumir).statusCode).toBe(403);
  } finally { t.release(); }
  expect((await a.banco.query('SELECT status FROM conversas WHERE id=$1', [c.id])).rows[0].status).toBe('fila');
});

test('trocar a própria senha não desfaz uma redefinição feita ao mesmo tempo', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const p = await pessoa(admin, 'Troca', ['conversas.ver'], 'atendimento');
  const t = await a.banco.connect();
  try {
    await t.query('BEGIN');
    await t.query(`UPDATE usuarios SET senha_hash='redefinida' WHERE id=$1`, [p.id]);
    const troca = p.pedir('PUT', '/api/eu/senha', { atual: SENHA, nova: 'outra-senha-boa-1' });
    await new Promise((r) => setTimeout(r, 900));
    await t.query('COMMIT');
    expect((await troca).statusCode).toBe(409);
  } finally { t.release(); }
  expect((await a.banco.query('SELECT senha_hash FROM usuarios WHERE id=$1', [p.id])).rows[0].senha_hash).toBe('redefinida');
});
