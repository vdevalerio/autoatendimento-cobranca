import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { EMAIL_ADMIN } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { lerFala, nomeSeguro, tipoReal } from '../server/dominio/midia.ts';
import type { Ouvinte } from '../server/ia/audio.ts';
import { ate, Cliente, entrar, subir } from './apoio.ts';

const JOANA = '987.654.321-00';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(100, 2)]);
const PDF = Buffer.from('%PDF-1.4 teste');
const arq = (d: Buffer, tipo: string, nome?: string) => ({ tipo, nome, base64: d.toString('base64') });

let a: Awaited<ReturnType<typeof subir>>;
let admin: Awaited<ReturnType<typeof entrar>>;
/** Faz o papel da Meta: guarda o que foi enviado e entrega o arquivo pedido. */
let meta: (url: string, init: any) => Response | Promise<Response>;
let pedidas: { url: string; init: any }[] = [];
const ok = () => Response.json({ display_phone_number: '+55 62 3000-0000', id: 'midia-1' });

beforeAll(async () => {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: any, init?: any) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return real(url, init);
    pedidas.push({ url: u, init });
    return meta(u, init);
  });
  meta = ok;
  a = await subir();
  admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin);
});
afterEach(() => { meta = ok; pedidas = []; a.etapas.ouvintes = []; a.ia.roteiro = () => ({ texto: 'Certo.' }); });
afterAll(async () => { await a.derrubar(); vi.unstubAllGlobals(); });

const ouve = (f: () => string, id: Ouvinte['id'] = 'local', custoUsd = 0): Ouvinte => ({ id, aceita: () => true, transcrever: async () => ({ texto: f(), custoUsd }) });
const novo = () => new Cliente(a.app, a.banco).abrir();
const anexos = async (c: Cliente) => (await a.banco.query('SELECT * FROM anexos WHERE conversa_id=$1 ORDER BY proxima_em', [c.id])).rows;
const ultimoTexto = async (c: Cliente) => (await c.ver()).mensagens.filter((m: any) => m.autor === 'associado').at(-1);

test('o tipo sai do conteúdo, não do que foi declarado', () => {
  expect(tipoReal(PNG, 'audio/ogg')).toBe('image/png');
  expect(tipoReal(OGG, 'image/png')).toBe('audio/ogg');
  expect(tipoReal(MP4, 'video/mp4')).toBe('video/mp4');
  expect(tipoReal(MP4, 'audio/mp4')).toBe('audio/mp4');
  expect(tipoReal(Buffer.from('<html><script>'), 'image/png')).toBe(null);
  expect(tipoReal(Buffer.from('<svg onload=x>'), 'image/svg+xml')).toBe(null);
  expect(tipoReal(Buffer.alloc(0), 'image/png')).toBe(null);
  expect(nomeSeguro('../../e"vil\r\n.html', 'application/pdf')).toMatch(/^[\w.]+\.pdf$/);
});

test('número ditado vira dígito, e valor em dinheiro não vira CPF', () => {
  expect(lerFala('meu CPF é nove oito sete, seis cinco quatro, três dois um, zero zero').texto).toContain('98765432100');
  expect(lerFala('987.654.321-00').texto).toBe('98765432100');
  expect(lerFala('é 9 8 7 6 5 4 3 2 1 0')).toMatchObject({ numeroIncerto: true });
  expect(lerFala('é 9 8 7 6 5 4 3 2 1 0').texto).not.toMatch(/\d/);
  expect(lerFala('um dois três quatro cinco seis').texto).toBe('123456');
  expect(lerFala('posso dar 300 reais de entrada').texto).toBe('posso dar 300 reais de entrada');
});

test('áudio vira texto e é respondido como se tivesse sido escrito', async () => {
  a.etapas.ouvintes = [ouve(() => 'Como funciona o rateio?')];
  a.ia.roteiro = () => ({ texto: 'Resposta sobre o rateio.' });
  const c = await novo();
  expect((await c.mandar('', randomUUID(), arq(OGG, 'audio/ogg'))).statusCode).toBe(202);
  await c.esperar(/Resposta sobre o rateio/);
  expect(await ultimoTexto(c)).toMatchObject({ texto: 'Como funciona o rateio?', anexo: { estado: 'pronto', aberto: true } });
  expect((await anexos(c))[0]).toMatchObject({ transcrito_por: 'local' });
});

test('o serviço local vem antes do pago; se cai, o pago assume e o custo é contado', async () => {
  let pagas = 0;
  const pago = ouve(() => { pagas++; return 'Quero saber do rateio'; }, 'api', 0.002);
  a.etapas.ouvintes = [ouve(() => 'Quero saber do rateio'), pago];
  const c = await novo();
  await c.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await c.esperar(/Certo/);
  expect(pagas).toBe(0);
  a.etapas.ouvintes = [ouve(() => { throw new Error('caiu'); }), pago];
  const d = await novo();
  await d.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await d.esperar(/Certo/);
  expect(pagas).toBe(1);
  expect(Number((await anexos(d))[0].custo_usd)).toBe(0.002);
  expect((await anexos(d))[0].transcrito_por).toBe('api');
});

test('sem transcrição, com falha ou sem fala, a pessoa recebe uma saída em vez de silêncio', async () => {
  const c = await novo();
  await c.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await c.esperar(/Não consegui ouvir seu áudio.*atendente/);
  let vezes = 0;
  a.etapas.ouvintes = [ouve(() => { vezes++; throw new Error('fora do ar'); })];
  const d = await novo();
  await d.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await d.esperar(/Não consegui ouvir/);
  expect(vezes).toBe(2);
  a.etapas.ouvintes = [ouve(() => '')];
  const e = await novo();
  await e.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await e.esperar(/Não entendi o que foi dito/);
});

test('CPF falado identifica, mas não fica no banco nem na gravação', async () => {
  a.etapas.ouvintes = [ouve(() => 'Meu CPF é nove oito sete seis cinco quatro três dois um zero zero')];
  const c = await novo();
  await c.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  expect(await c.codigo()).toMatch(/\d{6}/);
  expect((await anexos(c))[0]).toMatchObject({ estado: 'apagado', dados: null });
  const guardado = JSON.stringify((await a.banco.query('SELECT texto FROM mensagens WHERE conversa_id=$1', [c.id])).rows);
  expect(guardado).not.toMatch(/98765432100|nove oito/);
  expect((await a.app.inject({ url: `/api/anexos/${(await anexos(c))[0].id}`, headers: { cookie: c.cookie } })).statusCode).toBeGreaterThanOrEqual(400);
  a.etapas.ouvintes = [ouve(() => 'é 9 8 7 6 5 4 3 2 1 0')];
  const d = await novo();
  await d.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await d.esperar(/não com os 11 dígitos/);
  expect((await anexos(d))[0].dados).toBe(null);
});

test('"confirmo" falado não fecha acordo: pede por escrito', async () => {
  const c = await novo();
  await c.identificar(JOANA);
  a.ia.roteiro = () => ({ chamadas: [{ nome: 'simular_parcelamento', args: { vezes: 4 } }] });
  await c.mandar('quero parcelar em 4x');
  await ate(async () => (await a.banco.query(`SELECT 1 FROM propostas WHERE conversa_id=$1`, [c.id])).rowCount);
  await ate(async () => (await a.banco.query(`SELECT 1 FROM conversas WHERE id=$1 AND processar_em IS NULL AND trava IS NULL`, [c.id])).rowCount);
  a.etapas.ouvintes = [ouve(() => 'Confirmo.')];
  await c.mandar('', randomUUID(), arq(OGG, 'audio/ogg'));
  await c.esperar(/confirmação por escrito/);
  expect(a.sim.acordos).toHaveLength(0);
  await c.mandar('CONFIRMO');
  await ate(async () => a.sim.acordos.length === 1);
});

test('foto, vídeo e PDF chegam inteiros a quem atende, e o modelo sabe que não viu', async () => {
  const c = await novo();
  for (const [d, tipo, marca] of [[PNG, 'image/png', /imagem, conteúdo não lido/], [MP4, 'video/mp4', /Vídeo enviado, conteúdo não visto/], [PDF, 'application/pdf', /PDF, conteúdo não lido/]] as const) {
    expect((await c.mandar('olha isso', randomUUID(), arq(d, tipo, 'minha foto.x'))).statusCode).toBe(202);
    const m = await ultimoTexto(c);
    expect(m.texto).toMatch(marca);
    const r = await a.app.inject({ url: `/api/anexos/${m.anexo.id}`, headers: { cookie: c.cookie } });
    expect(r.rawPayload.equals(d)).toBe(true);
    expect(r.headers['content-type']).toContain(tipo);
  }
});

test('arquivo toca por trechos e não abre para outra conversa', async () => {
  const c = await novo(), outro = await novo();
  await c.mandar('video', randomUUID(), arq(MP4, 'video/mp4'));
  const url = `/api/anexos/${(await ultimoTexto(c)).anexo.id}`;
  const parte = (range: string, cookie = c.cookie) => a.app.inject({ url, headers: { cookie, range } });
  const r = await parte('bytes=0-9');
  expect(r.statusCode).toBe(206);
  expect(r.headers['content-range']).toBe(`bytes 0-9/${MP4.length}`);
  expect(r.rawPayload).toHaveLength(10);
  expect((await parte('bytes=-4')).rawPayload).toHaveLength(4);
  expect((await parte('bytes=9999-')).statusCode).toBe(416);
  expect((await parte('bytes=0-9', outro.cookie)).statusCode).toBe(404);
});

test('formato desconhecido e arquivo grande demais são recusados com explicação', async () => {
  const c = await novo();
  const ruim = await c.mandar('', randomUUID(), arq(Buffer.from('MZ programa'), 'image/png'));
  expect(ruim.statusCode).toBe(415);
  expect(ruim.body).toMatch(/Aceito foto/);
  const grande = await c.mandar('', randomUUID(), arq(Buffer.concat([PNG, Buffer.alloc(5_000_001)]), 'image/png'));
  expect(grande.statusCode).toBe(413);
  expect(await anexos(c)).toHaveLength(0);
});

const V = { numeroId: '111', token: 'token-de-acesso-123', segredoApp: 'segredo-do-app-456', verificacao: 'palavra-combinada' };
const webhook = (m: object, contato: object = {}) => {
  const payload = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '111' }, contacts: [contato], messages: [{ id: randomUUID(), ...m }] } }] }] });
  return a.app.inject({ method: 'POST', url: '/api/canais/whatsapp', payload, headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + createHmac('sha256', V.segredoApp).update(payload).digest('hex') } });
};
const doContato = async (de: string) => (await a.banco.query('SELECT c.id, a.tipo, a.estado, a.dados FROM conversas c LEFT JOIN anexos a ON a.conversa_id=c.id WHERE c.contato=$1', [de])).rows;
const textos = () => pedidas.filter((p) => typeof p.init?.body === 'string').map((p) => JSON.parse(p.init.body));

test('WhatsApp: baixa a foto só de endereço da Meta, e quem não mostra o telefone também é atendido', async () => {
  expect((await admin('PUT', '/api/admin/canais/whatsapp', { ativo: true, valores: V })).statusCode).toBe(200);
  meta = (u) => (u.includes('/foto-1') ? Response.json({ url: 'https://lookaside.fbsbx.com/x', mime_type: 'image/png' })
    : u.startsWith('https://lookaside') ? new Response(new Uint8Array(PNG)) : u.includes('/foto-ruim') ? Response.json({ url: 'https://exemplo.com/x', mime_type: 'image/png' }) : ok());
  await webhook({ from: '5562911110001', type: 'image', image: { id: 'foto-1', caption: 'meu carro' } });
  await ate(async () => (await doContato('5562911110001'))[0]?.estado === 'pronto');
  expect((await doContato('5562911110001'))[0].dados.equals(PNG)).toBe(true);

  await webhook({ from: '5562911110002', type: 'image', image: { id: 'foto-ruim' } });
  await ate(async () => (await doContato('5562911110002'))[0]?.estado === 'falhou');
  expect(pedidas.some((p) => p.url.includes('exemplo.com'))).toBe(false);
  await ate(async () => textos().some((t) => t.to === '+5562911110002' && /não chegou até aqui/.test(t.text?.body)));

  for (const u of ['BR.aaa', 'BR.bbb']) await webhook({ from_user_id: u, type: 'text', text: { body: 'como funciona o rateio?' } }, { user_id: u, profile: { name: u } });
  const x = await doContato('BR.aaa'), y = await doContato('BR.bbb');
  expect(x[0].id).not.toBe(y[0].id);
  await ate(async () => textos().some((t) => t.recipient === 'BR.aaa' && !t.to));
});

test('WhatsApp: áudio é baixado, transcrito e respondido; figurinha não vai para o modelo', async () => {
  a.etapas.ouvintes = [ouve(() => 'Como funciona o rateio?')];
  meta = (u) => (u.includes('/voz-1') ? Response.json({ url: 'https://lookaside.fbsbx.com/v', mime_type: 'audio/ogg; codecs=opus' }) : u.startsWith('https://lookaside') ? new Response(new Uint8Array(OGG)) : ok());
  await webhook({ from: '5562911110003', type: 'audio', audio: { id: 'voz-1', voice: true } });
  await ate(async () => textos().some((t) => t.to === '+5562911110003' && t.text?.body === 'Certo.'));
  const antes = a.pedidos.length;
  await webhook({ from: '5562911110004', type: 'sticker', sticker: { id: 's' } });
  await ate(async () => textos().some((t) => t.to === '+5562911110004' && /figurinha/.test(t.text?.body)));
  expect(a.pedidos.length).toBe(antes);
});

test('atendente manda arquivo pelo WhatsApp, e o formato que ele não entrega é recusado antes', async () => {
  a.ia.roteiro = () => ({ chamadas: [{ nome: 'transferir_para_atendente', args: { motivo: 'pediu_atendente', resumo: 'x' } }] });
  const de = '5562911110005';
  await webhook({ from: de, type: 'text', text: { body: 'quero falar com uma pessoa' } });
  const id = (await ate(async () => (await a.banco.query(`SELECT id FROM conversas WHERE contato=$1 AND status='fila'`, [de])).rows[0])).id;
  await admin('POST', `/api/painel/conversas/${id}/assumir`);
  const r = await admin('POST', `/api/painel/conversas/${id}/mensagens`, { texto: '', anexo: arq(PDF, 'application/pdf', 'boleto junho.pdf') });
  expect(r.statusCode).toBeLessThan(300);
  const m = await ate(async () => textos().find((t) => t.type === 'document'));
  expect(m).toMatchObject({ to: `+${de}`, document: { id: 'midia-1', filename: 'boleto junho.pdf' } });
  expect(pedidas.find((p) => p.url.endsWith('/media'))!.init.body.get('file').size).toBe(PDF.length);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)]);
  expect((await admin('POST', `/api/painel/conversas/${id}/mensagens`, { texto: '', anexo: arq(webm, 'video/webm') })).statusCode).toBe(415);
});
