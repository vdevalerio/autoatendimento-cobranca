import { afterAll, beforeAll, expect, test } from 'vitest';
import { EMAIL_ADMIN, EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { Cliente, entrar, subir } from './apoio.ts';

let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); });
afterAll(() => a.derrubar());

test('a chave da IA não volta em nenhuma resposta e fica cifrada no banco', async () => {
  const admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  const chave = 'sk-teste-SEGREDO-123456789-wxyz';
  const corpo = { provedor: 'openai', urlBase: 'http://127.0.0.1:9', modelo: 'm', chave, precoEntrada: 1, precoSaida: 1 };
  const respostas = [await admin('PUT', '/api/admin/ia', corpo), await admin('GET', '/api/admin/ia'), await admin('POST', '/api/admin/ia/testar', corpo)];
  for (const r of respostas) { expect(r.statusCode).toBe(200); expect(r.body).not.toContain('SEGREDO'); }
  expect(respostas[1]!.json().atual.chaveFinal).toBe('wxyz');
  expect(JSON.stringify((await a.banco.query('SELECT * FROM config_ia')).rows)).not.toContain('SEGREDO');
  // trocar a URL sem redigitar a chave mandaria a chave salva para outro servidor
  const desvio = await admin('PUT', '/api/admin/ia', { ...corpo, chave: undefined, urlBase: 'https://exemplo.test' });
  expect(desvio.statusCode).toBe(400);
});

test('atendente não configura a IA, e ninguém entra sem sessão', async () => {
  const at = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
  expect((await at('GET', '/api/admin/ia')).statusCode).toBe(403);
  for (const url of ['/api/admin/ia', '/api/admin/metricas', '/api/painel/conversas']) expect((await a.app.inject({ url })).statusCode).toBe(401);
});

test('só um atendente assume; o assistente se cala; conversa volta ao assistente', async () => {
  a.ia.roteiro = () => ({ chamadas: [{ nome: 'transferir_para_atendente', args: { motivo: 'desconto', resumo: 'Quer desconto.' } }] });
  const c = await new Cliente(a.app, a.banco).abrir();
  await c.mandar('quero falar com gente');
  await c.esperar(/Passei sua conversa/);
  const [x, y] = [await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente), await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin)];
  const rs = await Promise.all([x('POST', `/api/painel/conversas/${c.id}/assumir`), y('POST', `/api/painel/conversas/${c.id}/assumir`)]);
  expect(rs.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  const [dono, outro] = rs[0]!.statusCode === 200 ? [x, y] : [y, x];
  expect((await outro('POST', `/api/painel/conversas/${c.id}/mensagens`, { texto: 'oi' })).statusCode).toBe(409);
  expect((await dono('POST', `/api/painel/conversas/${c.id}/mensagens`, { texto: 'Olá, vou te ajudar.' })).statusCode).toBe(200);
  expect((await dono('GET', `/api/painel/conversas/${c.id}`)).json().notaInterna).toContain('15%');
  const n = a.pedidos.length;
  await c.mandar('obrigada, ainda aí?');
  await new Promise((r) => setTimeout(r, 500));
  expect(a.pedidos.length).toBe(n);
  // a nota interna é só do painel
  expect(JSON.stringify(await c.ver())).not.toContain('15%');
  await dono('POST', `/api/painel/conversas/${c.id}/devolver`);
  a.ia.roteiro = () => ({ texto: 'De volta.' });
  await c.mandar('e o meu boleto?');
  await c.esperar(/De volta/);
});

test('chamado encerrado sai da fila e fica em Concluídos, só para leitura', async () => {
  const at = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
  const abrir = async (nome: string) => (await at('POST', '/api/painel/conversas', { nome, texto: 'Pediu para ligar.' })).json().id as string;
  const [jose, bia] = [await abrir('José Histórico'), await abrir('Bia Histórico')];
  const ver = async (q = '') => (await at('GET', `/api/painel/concluidos?${q}`)).json() as { total: number; conversas: { id: string; atendente: string; encerradaPor: string }[] };
  expect((await ver('busca=historico')).total).toBe(0); // aberto ainda não é concluído
  for (const id of [jose, bia]) expect((await at('POST', `/api/painel/conversas/${id}/encerrar`)).statusCode).toBe(200);

  const abertas = (await at('GET', '/api/painel/conversas')).json().conversas.map((c: { id: string }) => c.id);
  expect(abertas).not.toContain(jose);
  expect((await ver('busca=historico')).conversas.map((c) => c.id)).toEqual([bia, jose]);
  expect((await ver('busca=historico&ordem=antigos')).conversas.map((c) => c.id)).toEqual([jose, bia]);
  expect((await ver('busca=jose')).conversas).toMatchObject([{ id: jose, encerradaPor: 'atendente' }]);
  expect((await ver('busca=equipe&motivosDaBusca=aberto_pela_equipe')).total).toBe(2);
  expect((await ver('busca=historico&canal=web')).total).toBe(0);
  expect(await ver('busca=historico&pagina=2')).toMatchObject({ total: 2, conversas: [] });
  expect((await at('GET', `/api/painel/conversas/${jose}`)).json()).toMatchObject({ status: 'encerrada', encerradaPor: 'atendente' });
  expect((await at('POST', `/api/painel/conversas/${jose}/mensagens`, { texto: 'oi' })).statusCode).toBe(409);

  // o que o assistente resolveu sozinho não é chamado: não aparece nem abre
  a.ia.roteiro = () => ({ texto: 'Tudo certo.' });
  const c = await new Cliente(a.app, a.banco).abrir();
  await a.banco.query(`UPDATE conversas SET status='encerrada', encerrada_em=now(), encerrada_por='associado' WHERE id=$1`, [c.id]);
  expect((await ver()).conversas.map((x) => x.id)).not.toContain(c.id);
  expect((await at('GET', `/api/painel/conversas/${c.id}`)).statusCode).toBe(404);
  expect((await a.app.inject({ url: '/api/painel/concluidos' })).statusCode).toBe(401);
});
