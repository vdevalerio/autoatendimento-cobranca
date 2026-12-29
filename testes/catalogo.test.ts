import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { EMAIL_ADMIN, EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { entrar, subir } from './apoio.ts';

let a: Awaited<ReturnType<typeof subir>>, admin: Awaited<ReturnType<typeof entrar>>, servidor: Server, url = '';
const recebidas: (string | undefined)[] = [];
let resposta: { status: number; corpo: unknown; para?: string } = { status: 200, corpo: { data: [{ id: 'qwen3:4b' }, { id: 'models/outro' }] } };
beforeAll(async () => {
  a = await subir(); admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
  servidor = createServer((q, r) => { recebidas.push(q.headers.authorization); r.writeHead(resposta.status, { 'content-type': 'application/json', ...(resposta.para && { location: resposta.para }) }).end(JSON.stringify(resposta.corpo)); });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/v1`;
});
afterAll(async () => { servidor.close(); await a.derrubar(); });

const modelo = (id: string, x: object = {}) => ({ id, name: id.toUpperCase(), tool_call: true, release_date: '2026-10-07', modalities: { output: ['text'] }, limit: { context: 1000 }, cost: { input: 0.1, output: 0.5 }, ...x });
const publicar = (models: Record<string, unknown>) => { a.rede.buscar = async () => Readable.from([Buffer.from(JSON.stringify({ groq: { models }, openai: { models: { 'gpt-x': modelo('gpt-x') } } }))]) as IncomingMessage; };
const groq = { provedor: 'openai', urlBase: 'https://api.groq.com/openai/v1/' };
const buscar = (d: object) => admin('POST', '/api/admin/ia/catalogo/buscar', d);
const guardado = async (d: object) => (await admin('POST', '/api/admin/ia/catalogo', d)).json();

test('guarda no banco o que o assistente consegue usar, com preço, origem e data', async () => {
  expect(await guardado(groq)).toEqual({ modelos: [], origem: null, buscadoEm: null });
  publicar({ bom: modelo('bom'), velho: modelo('velho', { status: 'deprecated' }), voz: modelo('voz', { modalities: { output: ['audio'] } }), mudo: modelo('mudo', { tool_call: false }),
    semPreco: modelo('semPreco', { cost: undefined, release_date: '2026-01-01' }), estranho: { id: 5 }, negativo: modelo('negativo', { cost: { input: -1, output: -1 }, release_date: '2025-01-01' }) });
  const r = await buscar(groq);
  expect(r.statusCode).toBe(200);
  const c = await guardado(groq);
  expect(c.modelos.map((m: { modelo: string; entrada: number | null }) => [m.modelo, m.entrada])).toEqual([['bom', 0.1], ['semPreco', null], ['negativo', null]]);
  expect(c.origem).toBe('models.dev'); expect(Date.now() - Date.parse(c.buscadoEm)).toBeLessThan(10_000);
  // uma busca atualiza todos os provedores conhecidos
  expect((await guardado({ provedor: 'openai' })).modelos).toHaveLength(1);
});

test('busca que falha ou volta vazia mantém o que estava guardado', async () => {
  const antes = await guardado(groq);
  a.rede.buscar = async () => { throw new Error('sem internet'); };
  const r = await buscar(groq);
  expect(r.statusCode).toBe(400); expect(r.json().erro).toMatch(/digitar/);
  publicar({});
  expect((await buscar(groq)).statusCode).toBe(400);
  expect(await guardado(groq)).toEqual(antes);
});

test('endereço próprio lista os modelos dele, sem inventar preço, e a chave salva não vai para outro lugar', async () => {
  await admin('PUT', '/api/admin/ia', { provedor: 'openai', urlBase: url, modelo: 'qwen3:4b', chave: 'sk-salva-SEGREDO-1234', precoEntrada: 0, precoSaida: 0 });
  const r = await buscar({ provedor: 'openai', urlBase: url });
  expect(r.json().modelos.map((m: { modelo: string; entrada: null; naConta: boolean }) => [m.modelo, m.entrada, m.naConta])).toEqual([['outro', null, true], ['qwen3:4b', null, true]]);
  expect(recebidas).toEqual(['Bearer sk-salva-SEGREDO-1234']); expect(r.body).not.toContain('SEGREDO');
  const vizinho = url.replace('/v1', '/v2');
  expect((await buscar({ provedor: 'openai', urlBase: vizinho })).json().erro).toMatch(/informe a chave de novo/);
  expect(recebidas).toHaveLength(1);
  resposta = { status: 302, corpo: {}, para: vizinho }; // redirecionamento não leva a chave junto
  expect((await buscar({ provedor: 'openai', urlBase: url })).statusCode).toBe(400);
  expect(recebidas).toHaveLength(2);
  expect((await guardado({ provedor: 'openai', urlBase: url })).modelos).toHaveLength(2);
});

test('atualizar o catálogo não muda o preço em uso, e só quem configura a IA alcança', async () => {
  const antes = (await a.banco.query('SELECT * FROM config_ia')).rows;
  publicar({ bom: modelo('bom', { cost: { input: 9, output: 9 } }) });
  await buscar(groq);
  expect((await a.banco.query('SELECT * FROM config_ia')).rows).toEqual(antes);
  const at = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
  for (const rota of ['', '/buscar']) expect((await at('POST', `/api/admin/ia/catalogo${rota}`, groq)).statusCode).toBe(403);
});
