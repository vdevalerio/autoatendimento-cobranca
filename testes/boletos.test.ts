import { afterAll, beforeAll, expect, test } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PastaLocal } from '../server/arquivos/armazem.ts';
import { config } from '../server/config.ts';
import { hojeBrasilia, somarDias } from '../server/dominio/datas.ts';
import { codigoDe, emitirOriginal, emitirSegundaVia, semearBase } from '../simulador/boletos.ts';
import { acharBoleto, atualizar, boletosDe, clientesDaBase } from '../simulador/dados.ts';
import { ate, Cliente, entrar, subir } from './apoio.ts';

const MARCOS = '12345678909', JOANA = '98765432100';
let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); a.etapas.regras = true; });
afterAll(() => a.derrubar());
const pasta = mkdtempSync(join(tmpdir(), 'boletos-')), ar = new PastaLocal(pasta);
afterAll(() => rmSync(pasta, { recursive: true, force: true }));
const boleto = (id: string) => acharBoleto(id, new Set())!;

test('armazém: guarda e lê por chave, e não sai da pasta', async () => {
  await ar.guardar('a/b.pdf', Buffer.from('x'), 'application/pdf');
  expect(String(await ar.ler('a/b.pdf'))).toBe('x');
  expect(await ar.ler('a/nada.pdf')).toBeNull();
  expect(await ar.existe('a/nada.pdf')).toBe(false);
  expect(ar.chaveDe(ar.endereco('a/b.pdf'))).toBe('a/b.pdf');
  for (const ruim of ['../x', 'a/../../x', '/etc/passwd', 'a//b', '', '.env']) await expect(ar.ler(ruim), ruim).rejects.toThrow(/inválida/);
  for (const fora of ['https://erp.exemplo.test/a.pdf', `${ar.endereco('a')}/../../x`]) expect(ar.chaveDe(fora)).toBeNull();
});

test('base: todo cliente tem PDF de cada boleto, e repetir não refaz', async () => {
  const r = await semearBase(ar);
  expect(r.clientes).toBe(60);
  expect(new Set(clientesDaBase().map((c) => c.cpf)).size).toBe(60);
  for (const c of clientesDaBase()) {
    const bs = boletosDe(c, new Set());
    expect(bs.length, c.id).toBeGreaterThan(0);
    for (const b of bs) expect((await ar.ler(`boletos/${c.id}/${b.id}/original-${b.vencimento}.pdf`))!.subarray(0, 5).toString()).toBe('%PDF-');
  }
  expect(await semearBase(ar)).toEqual(r);
});

test('linha digitável: 47 dígitos, um código por boleto e o valor no fim; código de barras com 44', () => {
  const b = boleto('marcos-b1'), { linha, barras } = codigoDe(b, '2026-12-31', 1234.56);
  expect(linha.replace(/\D/g, '')).toHaveLength(47);
  expect(linha).toMatch(/^9999\d\.\d{5} \d{5}\.\d{6} \d{5}\.\d{6} \d 16770000123456$/);
  expect(barras).toMatch(/^9999\d{40}$/);
  expect(codigoDe(boleto('joana-b1'), '2026-12-31', 1234.56).linha).not.toBe(linha);
});

test('2ª via: vencido sai com encargos e data nova; a vencer é o próprio original', async () => {
  const b = boleto('joana-b1'), v = await emitirSegundaVia(ar, b), texto = String(await ar.ler(v.chave));
  expect(v.vencimento).toBe(somarDias(hojeBrasilia(), 3));
  expect(texto).toContain(`R$ ${atualizar(b).total.toFixed(2).replace('.', ',')}`);
  expect(texto).toContain(v.linha);
  const futuro = { ...b, vencimento: somarDias(hojeBrasilia(), 5) };
  expect(await emitirSegundaVia(ar, futuro)).toMatchObject({ chave: await emitirOriginal(ar, futuro), vencimento: futuro.vencimento });
});

test('site: quem provou a identidade abre o PDF; outra pessoa e quem não se identificou, não', async () => {
  const dono = await new Cliente(a.app, a.banco).abrir(), outra = await new Cliente(a.app, a.banco).abrir(), anonima = await new Cliente(a.app, a.banco).abrir();
  await dono.identificar(MARCOS); await outra.identificar(JOANA);
  await dono.mandar('quero a segunda via do boleto'); await dono.esperar(/Aqui está a 2ª via/);
  const { cartao } = (await dono.ver()).mensagens.find((m: any) => m.cartao?.tipo === 'boleto');
  expect(cartao.urlPdf).toBe(`/api/boletos/marcos-b1/${hojeBrasilia()}`);
  const abrir = (cookie: string) => a.app.inject({ url: cartao.urlPdf, headers: { cookie } });
  const r = await abrir(dono.cookie);
  expect(r.statusCode).toBe(200);
  expect(r.headers['content-type']).toBe('application/pdf');
  expect(r.body).toContain('Marcos Almeida');
  expect((await abrir(outra.cookie)).statusCode).toBe(404);
  expect((await abrir(anonima.cookie)).statusCode).toBe(404);
  expect((await a.app.inject({ url: cartao.urlPdf })).statusCode).toBeGreaterThanOrEqual(401);
  const equipe = await entrar(a.app, 'admin@associacao.local', config.senhaAdmin);
  expect((await equipe('GET', cartao.urlPdf)).statusCode).toBe(200);
});

test('mensageria: o PDF vai como documento, depois do texto, e o texto não leva link do site', async () => {
  const contato = '5562991110001';
  const mandar = (texto: string) => a.app.inject({ method: 'POST', url: '/api/demo/canais/whatsapp', payload: { id: crypto.randomUUID(), contato, texto } });
  await mandar('quero a segunda via do boleto'); await mandar(MARCOS);
  const falas = async () => (await a.app.inject({ url: `/api/demo/canais/whatsapp?contato=${contato}` })).json() as { texto: string; anexo: { id: string; nome: string } | null }[];
  const l = await ate(async () => { const f = await falas(); return f.some((x) => x.anexo) && f; });
  const i = l.findIndex((x) => x.anexo);
  expect(l[i - 1]!.texto).toMatch(/Linha digitável: 9999/);
  expect(l.map((x) => x.texto).join()).not.toMatch(/\/api\/|armazem/);
  expect(l[i]!.anexo!.nome).toMatch(/^boleto-\d{4}-\d{2}\.pdf$/);
  expect((await a.app.inject({ url: `/api/demo/anexos/${l[i]!.anexo!.id}` })).body.slice(0, 5)).toBe('%PDF-');
});

test('demonstração: lista os clientes com os boletos, e cada um abre', async () => {
  const l = (await a.app.inject({ url: '/api/demo/clientes' })).json() as { boletos: { id: string }[] }[];
  expect(l).toHaveLength(60);
  expect((await a.app.inject({ url: `/api/demo/boletos/${l[20]!.boletos[0]!.id}` })).headers['content-type']).toBe('application/pdf');
  expect((await a.app.inject({ url: '/api/demo/boletos/nao-existe' })).statusCode).toBe(404);
});
