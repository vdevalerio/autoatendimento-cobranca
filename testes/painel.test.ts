import { afterAll, beforeAll, expect, test } from 'vitest';
import { config } from '../server/config.ts';
import { Cliente, subir } from './apoio.ts';

let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); });
afterAll(() => a.derrubar());

async function entrar(papel: 'admin' | 'atendente', nome = '') {
  const r = await a.app.inject({ method: 'POST', url: '/api/entrar', payload: { papel, nome, senha: papel === 'admin' ? config.senhaAdmin : config.senhaAtendente } });
  expect(r.statusCode).toBe(200);
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  return (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => a.app.inject({ method, url, payload, headers: { cookie } });
}

test('a chave da IA não volta em nenhuma resposta e fica cifrada no banco', async () => {
  const admin = await entrar('admin');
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

test('atendente não entra no admin, e ninguém entra sem sessão', async () => {
  const at = await entrar('atendente', 'Bia');
  expect((await at('GET', '/api/admin/ia')).statusCode).toBe(401);
  for (const url of ['/api/admin/ia', '/api/admin/metricas', '/api/painel/conversas']) expect((await a.app.inject({ url })).statusCode).toBe(401);
});

test('só um atendente assume; o assistente se cala; conversa volta ao assistente', async () => {
  a.ia.roteiro = () => ({ chamadas: [{ nome: 'transferir_para_atendente', args: { motivo: 'desconto', resumo: 'Quer desconto.' } }] });
  const c = await new Cliente(a.app, a.banco).abrir();
  await c.mandar('quero falar com gente');
  await c.esperar(/Passei sua conversa/);
  const [x, y] = [await entrar('atendente', 'Bia'), await entrar('atendente', 'Caio')];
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
