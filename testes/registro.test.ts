import Fastify from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { TODAS } from '../server/acesso/permissoes.ts';
import { EMAIL_ADMIN, EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { log } from '../server/log.ts';
import { ligarRegistro } from '../server/registro.ts';
import { ate, Cliente, entrar, subir } from './apoio.ts';

let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); });
afterAll(() => a.derrubar());

const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const admin = () => entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
const acoes = async (acao: string) => (await a.banco.query('SELECT * FROM registros WHERE acao=$1 ORDER BY id DESC', [acao])).rows;
const CPF = '987.654.321-00';

test('ação da equipe fica com autor, alvo e resultado; a recusada também', async () => {
  const pedir = await admin(), eu = (await pedir('GET', '/api/eu')).json();
  const p = await pedir('POST', '/api/perfis', { nome: 'Registro', descricao: '', cor: 'verde', permissoes: ['conversas.ver'], inicio: 'chamados' });
  expect((await acoes('perfil.criar'))[0]).toMatchObject({ ator_tipo: 'equipe', ator_id: eu.id, alvo_tipo: 'perfil', alvo_id: p.json().id, resultado: 'ok' });
  const atendente = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
  expect((await atendente('DELETE', `/api/perfis/${p.json().id}`)).statusCode).toBe(403);
  expect((await acoes('perfil.apagar'))[0]).toMatchObject({ alvo_id: p.json().id, resultado: 'recusada' });
  const lista = (await pedir('GET', `/api/registros?de=${hoje()}&ate=${hoje()}`)).json();
  expect(lista.registros.find((r: { acao: string }) => r.acao === 'Criou um perfil de acesso')).toMatchObject({ ator: eu.nome, alvo: 'Registro', resultado: 'ok' });
});

test('senha errada fica registrada sem o e-mail digitado e vira notificação que soma', async () => {
  const errar = () => a.app.inject({ method: 'POST', url: '/api/entrar', payload: { email: 'curioso@exemplo.test', senha: 'segredo-digitado' } });
  await errar(); await errar();
  expect((await acoes('sessao.entrar'))[0]).toMatchObject({ ator_tipo: 'desconhecido', ator_id: null, alvo_id: null, resultado: 'recusada' });
  const pedir = await admin();
  const n = await ate(async () => (await pedir('GET', '/api/notificacoes')).json().notificacoes.find((x: { titulo: string; vezes: number }) => /Senha errada/.test(x.titulo) && x.vezes === 2));
  expect(n.nova).toBe(true);
  expect((await pedir('GET', '/api/eu')).json().naoLidas).toBeGreaterThan(0);
  const { agora } = (await pedir('GET', '/api/notificacoes')).json();
  expect((await pedir('POST', '/api/notificacoes/lidas', { ate: agora })).statusCode).toBe(200);
  expect((await pedir('GET', '/api/eu')).json().naoLidas).toBe(0);
  log.erro('ia_falhou', { modelo: 'modelo-x' });
  await ate(async () => (await pedir('GET', '/api/eu')).json().naoLidas === 1);
});

test('conversa do associado é registrada sem CPF, código nem texto', async () => {
  const c = await new Cliente(a.app, a.banco).abrir();
  await c.mandar('frase-que-nao-pode-vazar'); await c.mandar(CPF);
  const codigo = await c.codigo();
  const linhas = (await a.banco.query('SELECT acao FROM registros WHERE alvo_id=$1', [c.id])).rows.map((r) => r.acao);
  expect(linhas).toEqual(expect.arrayContaining(['conversa.iniciada', 'conversa.mensagem', 'codigo.gerado']));
  const tudo = JSON.stringify([(await a.banco.query('SELECT acao, ator_tipo, alvo_tipo, alvo_id, resultado FROM registros')).rows, (await a.banco.query('SELECT evento, detalhe FROM notificacoes')).rows]);
  for (const x of [CPF, `"${codigo}"`, 'frase-que-nao-pode-vazar', 'curioso@', 'segredo-digitado', config.senhaAdmin]) expect(tudo).not.toContain(x);
});

test('documentação interna é só do Administrador, mesmo para quem recebe todas as outras permissões', async () => {
  const pedir = await admin();
  const p = await pedir('POST', '/api/perfis', { nome: 'Quase tudo', descricao: '', cor: 'azul', permissoes: TODAS, inicio: 'chamados' });
  expect(p.statusCode).toBe(201);
  const u = await pedir('POST', '/api/usuarios', { nome: 'Quase', email: 'quase@teste.local', perfilId: p.json().id });
  const outra = await entrar(a.app, 'quase@teste.local', u.json().senha);
  await outra('PUT', '/api/eu/senha', { atual: u.json().senha, nova: 'uma-senha-nova-1' });
  expect((await outra('GET', '/api/registros?de=2026-01-01&ate=2026-01-02')).statusCode).toBe(200);
  for (const url of ['/api/admin/documentacao', '/api/admin/documentacao/seguranca', '/api/admin/documentacao/rotas']) {
    expect((await outra('GET', url)).statusCode).toBe(403);
    expect((await a.app.inject({ url })).statusCode).toBe(401);
    expect((await pedir('GET', url)).statusCode).toBe(200);
  }
  for (const url of ['/api/notificacoes', '/api/registros?de=2026-01-01&ate=2026-01-02']) expect((await a.app.inject({ url })).statusCode).toBe(401);
});

test('toda rota aparece uma vez, dentro do grupo da sua funcionalidade', async () => {
  const { texto } = (await (await admin())('GET', '/api/admin/documentacao/rotas')).json() as { texto: string };
  expect(texto).not.toContain('## Outras rotas');
  const grupo = (rota: string) => texto.slice(0, texto.indexOf(rota)).split('\n').findLast((l) => l.startsWith('## '));
  expect(grupo('| `/api/perfis/:id` |')).toMatch(/^## Equipe e perfis · \d+ rotas$/);
  expect(grupo('| `/api/admin/canais` |')).toMatch(/^## Canais/);
  const linhas = texto.split('\n').filter((l) => /^\| (GET|POST|PUT|DELETE) /.test(l));
  expect(new Set(linhas).size).toBe(linhas.length);
  expect(linhas.length).toBe([...texto.matchAll(/^## .* · (\d+) rotas?$/gm)].reduce((n, m) => n + Number(m[1]), 0));
});

test('não há documentação sem entrar, e o painel não mostra decisões nem cortes', async () => {
  for (const url of ['/api/documentacao', '/api/documentacao/visao-geral', '/api/documentacao/decisoes']) expect((await a.app.inject({ url })).statusCode).toBe(404);
  const pedir = await admin(), lista = (await pedir('GET', '/api/admin/documentacao')).json() as { id: string }[];
  expect(lista.map((d) => d.id)).toEqual(['visao-geral', 'avaliacao', 'uso-de-ia', 'operacao', 'seguranca', 'arquitetura', 'rotas']);
  for (const d of lista) expect((await pedir('GET', `/api/admin/documentacao/${d.id}`)).statusCode).toBe(200);
  for (const id of ['decisoes', 'cortes', '..%2F.env']) expect((await pedir('GET', `/api/admin/documentacao/${id}`)).statusCode).toBe(404);
});

test('rota nova que muda algo e não está no registro impede o servidor de subir', () => {
  const app = Fastify(); ligarRegistro(app, a.banco);
  expect(() => app.post('/api/esquecida', async () => ({}))).toThrow(/registro\.ts/);
});
