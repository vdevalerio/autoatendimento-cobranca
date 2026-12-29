import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { EMAIL_ADMIN, EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { config } from '../server/config.ts';
import { reconhecer } from '../server/modelos/arquivo.ts';
import { buscar, enderecoInterno, examinar, type Buscar } from '../server/modelos/buscar.ts';
import { CATALOGO } from '../server/modelos/catalogo.ts';
import { ate, entrar, subir } from './apoio.ts';

function gguf(arquitetura: string, tamanho = 200_000): Buffer {
  const texto = (t: string) => { const b = Buffer.alloc(8 + t.length); b.writeBigUInt64LE(BigInt(t.length)); b.write(t, 8); return b; };
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  // um campo numérico e uma lista antes do que interessa: o leitor precisa saber pular
  const cabeca = Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(3), texto('general.x'), u32(4), u32(7),
    texto('general.tags'), u32(9), u32(8), u64(2), texto('a'), texto('bc'), texto('general.architecture'), u32(8), texto(arquitetura)]);
  return Buffer.concat([cabeca, randomBytes(tamanho - cabeca.length)]);
}
function ggml(vocabulario: number, tamanho = 100_000): Buffer { const b = randomBytes(tamanho); b.write('lmgg', 0, 'latin1'); b.writeInt32LE(vocabulario, 4); return b; }
const resposta = (corpo: Buffer | Readable, status = 200, headers: Record<string, string> = {}) =>
  Object.assign(corpo instanceof Buffer ? Readable.from([corpo]) : corpo, { statusCode: status, headers }) as unknown as IncomingMessage;
/** Um repositório que aceita continuar de um ponto, como os de verdade. */
const servir = (arquivo: Buffer): Buscar => async (_u, o) => {
  const desde = o?.desde ?? 0, parte = arquivo.subarray(desde, o?.ate === undefined ? undefined : o.ate + 1);
  return resposta(parte, o?.desde || o?.ate ? 206 : 200, { 'content-length': String(parte.length), 'content-range': `bytes ${desde}-/${arquivo.length}` });
};
const soma = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('reconhecer o arquivo pelo conteúdo', () => {
  test('separa texto de áudio e recusa o que a plataforma não roda', () => {
    expect(reconhecer(gguf('qwen3'))).toBe('texto');
    expect(reconhecer(ggml(51865))).toBe('audio');
    expect(reconhecer(ggml(51866))).toBe('audio');
    expect(() => reconhecer(ggml(51864))).toThrow(/inglês/);
    expect(() => reconhecer(gguf('clip'))).toThrow(/não conversa/);
    expect(() => reconhecer(gguf('nomic-bert'))).toThrow(/não conversa/);
    expect(() => reconhecer(Buffer.from('<!doctype html>'))).toThrow(/Formato/);
    expect(() => reconhecer(Buffer.from('GGUF'))).toThrow(/incompleto/);
  });
});

describe('links', () => {
  test('não alcança a rede interna, nem sem https', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '169.254.169.254', '172.20.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:7f00:1']) expect(enderecoInterno(ip), ip).toBe(true);
    for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) expect(enderecoInterno(ip), ip).toBe(false);
    await expect(buscar('http://huggingface.co/x')).rejects.toThrow(/https/);
    await expect(buscar('https://127.0.0.1/x')).rejects.toThrow(/interno/);
    await expect(buscar('https://[::1]/x')).rejects.toThrow(/interno/);
    await expect(buscar('https://localhost/x')).rejects.toThrow(/interno/);
    await expect(buscar('file:///etc/passwd')).rejects.toThrow(/https/);
  });

  test('página do Hugging Face vira lista de arquivos que servem, do menor para o maior', async () => {
    const pedidos: string[] = [];
    const arvore = [['m-Q8_0.gguf', 9], ['m-Q4_K_M.gguf', 5], ['mmproj-F16.gguf', 1], ['m-00001-of-00002.gguf', 3], ['ggml-small.bin', 4], ['ggml-small.en.bin', 4], ['pytorch_model.bin', 7], ['README.md', 1]]
      .map(([path, size]) => ({ type: 'file', path, size, lfs: { oid: 'a'.repeat(64) } }));
    const falso: Buscar = async (u) => { pedidos.push(u); return resposta(u.includes('/tree/') ? Buffer.from(JSON.stringify(arvore)) : u.includes('/api/') ? Buffer.from('{"cardData":{"license":"apache-2.0"}}') : gguf('llama')); };
    const lista = await examinar('https://huggingface.co/dono/modelo-GGUF', falso);
    expect(lista.map((o) => [o.arquivo, o.tipo, o.licenca])).toEqual([['ggml-small.bin', 'audio', 'apache-2.0'], ['m-Q4_K_M.gguf', 'texto', 'apache-2.0'], ['m-Q8_0.gguf', 'texto', 'apache-2.0']]);
    expect(await examinar('dono/modelo-GGUF', falso)).toHaveLength(3);
    const [um] = await examinar('https://huggingface.co/dono/modelo-GGUF/blob/main/m-Q4_K_M.gguf', falso);
    expect(um).toMatchObject({ url: 'https://huggingface.co/dono/modelo-GGUF/resolve/main/m-Q4_K_M.gguf', bytes: 5, sha256: 'a'.repeat(64) });
    await expect(examinar('https://exemplo.org/pagina', async () => resposta(Buffer.from('<html>'), 200, { 'content-type': 'text/html' }))).rejects.toThrow(/página/);
    const [direto] = await examinar('https://exemplo.org/a/voz.bin?x=1', servir(ggml(51865)));
    expect(direto).toMatchObject({ arquivo: 'voz.bin', tipo: 'audio', bytes: 100_000 });
  });

  test('o catálogo tem versão e soma fixas', () => {
    for (const m of CATALOGO) { expect(m.url).toMatch(/\/resolve\/[0-9a-f]{40}\//); expect(m.sha256).toMatch(/^[0-9a-f]{64}$/); }
    expect(new Set(CATALOGO.map((m) => m.id)).size).toBe(CATALOGO.length);
    expect(new Set(CATALOGO.map((m) => m.tipo))).toEqual(new Set(['texto', 'audio']));
  });
});

describe('depósito', () => {
  let a: Awaited<ReturnType<typeof subir>>;
  let admin: Awaited<ReturnType<typeof entrar>>;
  beforeAll(async () => { a = await subir(); await a.servicos.deposito.iniciar(); admin = await entrar(a.app, EMAIL_ADMIN, config.senhaAdmin); });
  afterAll(() => a.derrubar());
  const d = () => a.servicos.deposito;
  const um = async (id: string) => (await d().listar()).find((m) => m.id === id);
  const estado = (id: string, e: string) => ate(async () => { const m = await um(id); return m?.estado === e && m; });
  const opcao = (b: Buffer, arquivo: string, tipo: 'texto' | 'audio' = 'texto') => ({ url: `https://exemplo.org/${arquivo}`, arquivo, tipo, bytes: b.length, sha256: soma(b), licenca: null });
  const ponteiro = (tipo: string) => readFileSync(join(config.pastaModelos, `.ativo-${tipo}`), 'utf8').trim();

  test('baixa, continua de onde parou quando a conexão cai e confere a soma', async () => {
    const arquivo = gguf('qwen3'), pontos: number[] = [];
    a.rede.buscar = async (u, o) => {
      pontos.push(o?.desde ?? 0);
      if (pontos.length > 1) return servir(arquivo)(u, o);
      return resposta(Readable.from((async function* () { yield arquivo.subarray(0, 120_000); throw new Error('caiu'); })()), 200, { 'content-length': String(arquivo.length) });
    };
    const id = await d().baixar(opcao(arquivo, 'bom.gguf'), 'link');
    expect(await estado(id, 'pronto')).toMatchObject({ sha256: soma(arquivo), bytes: arquivo.length });
    expect(pontos).toEqual([0, 120_000]);
    expect(readFileSync(join(config.pastaModelos, 'bom.gguf')).equals(arquivo)).toBe(true);
    await expect(d().baixar(opcao(arquivo, 'bom.gguf'), 'link')).rejects.toThrow(/já está na lista/);
  });

  test('arquivo trocado, de outro tipo ou sem espaço não entra em uso', async () => {
    const arquivo = gguf('qwen3');
    a.rede.buscar = servir(gguf('qwen3'));
    const trocado = await d().baixar(opcao(arquivo, 'trocado.gguf'), 'link');
    expect((await estado(trocado, 'falhou')).erro).toMatch(/diferente do original/);
    await expect(d().usar(trocado)).rejects.toThrow(/não está pronto/);
    const visao = gguf('clip');
    a.rede.buscar = servir(visao);
    expect((await estado(await d().baixar(opcao(visao, 'visao.gguf'), 'link'), 'falhou')).erro).toMatch(/não conversa/);
    await expect(d().baixar({ ...opcao(arquivo, 'enorme.gguf'), bytes: 1e15 }, 'link')).rejects.toThrow(/espaço/);
    a.rede.buscar = servir(arquivo);
    await d().tentarDeNovo(trocado);
    await estado(trocado, 'pronto');
    expect(readdirSync(config.pastaModelos).filter((f) => f.endsWith('.part'))).toEqual([]);
  });

  test('cancelar um download em andamento apaga o que já veio', async () => {
    const arquivo = gguf('qwen3');
    a.rede.buscar = async (_u, o) => resposta(Readable.from((async function* () { yield arquivo.subarray(0, 100_000); await new Promise((_, erro) => o!.sinal!.addEventListener('abort', () => erro(new Error('abortado')))); })()), 200);
    const id = await d().baixar(opcao(arquivo, 'lento.gguf'), 'link');
    await ate(async () => (await um(id))!.recebidos >= 100_000);
    await d().apagar(id);
    expect(await um(id)).toBeUndefined();
    expect(existsSync(join(config.pastaModelos, `${id}.part`))).toBe(false);
  });

  test('envio pela tela: guarda o bom, recusa o ruim e não deixa sobra', async () => {
    const enviar = async (nome: string, corpo: Buffer, quem: 'admin' | 'atendente' = 'admin') => {
      const login = await a.app.inject({ method: 'POST', url: '/api/entrar', payload: quem === 'admin' ? { email: EMAIL_ADMIN, senha: config.senhaAdmin } : { email: EMAIL_ATENDENTE, senha: config.senhaAtendente } });
      return a.app.inject({ method: 'POST', url: `/api/admin/modelos/enviar?nome=${encodeURIComponent(nome)}`, payload: corpo, headers: { 'content-type': 'application/octet-stream', cookie: String(login.headers['set-cookie']).split(';')[0]! } });
    };
    const r = await enviar('../../Voz Boa.bin', ggml(51865));
    expect(r.statusCode).toBe(200);
    expect(await um(r.json().id)).toMatchObject({ tipo: 'audio', origem: 'envio', arquivo: 'Voz-Boa.bin', estado: 'pronto' });
    const antes = readdirSync(config.pastaModelos).length;
    const ruim = await enviar('foto.gguf', Buffer.concat([Buffer.from('\x89PNG'), randomBytes(90_000)]));
    expect([ruim.statusCode, ruim.json().erro]).toEqual([400, expect.stringMatching(/Formato/)]);
    expect((await enviar('x.gguf', gguf('qwen3'), 'atendente')).statusCode).toBe(403);
    expect(readdirSync(config.pastaModelos)).toHaveLength(antes);
  });

  test('trocar, desligar e apagar: um em uso por tipo, e o motor recebe a escolha', async () => {
    const [primeiro, segundo] = (await d().listar()).filter((m) => m.tipo === 'texto' && m.estado === 'pronto');
    const voz = (await d().listar()).find((m) => m.tipo === 'audio')!;
    for (const m of [primeiro!, voz]) expect((await admin('POST', `/api/admin/modelos/${m.id}/usar`)).statusCode).toBe(200);
    expect(ponteiro('texto')).toMatch(new RegExp(` ${primeiro!.arquivo}$`));
    expect(ponteiro('audio')).toMatch(/ Voz-Boa\.bin$/);
    await admin('POST', `/api/admin/modelos/${segundo!.id}/usar`);
    expect(ponteiro('texto')).toMatch(new RegExp(` ${segundo!.arquivo}$`));
    expect((await d().listar()).filter((m) => m.ativo).map((m) => m.id).sort()).toEqual([segundo!.id, voz.id].sort());
    expect((await admin('DELETE', `/api/admin/modelos/${segundo!.id}`)).json().erro).toMatch(/em uso/);
    expect((await admin('DELETE', `/api/admin/modelos/${primeiro!.id}`)).statusCode).toBe(200);
    expect(existsSync(join(config.pastaModelos, primeiro!.arquivo))).toBe(false);

    const { etapas } = (await admin('GET', '/api/admin/ia')).json();
    expect(etapas).toMatchObject({ localAtivo: true, localUrl: null, audioLocalAtivo: true });
    await admin('PUT', '/api/admin/etapas', { ...etapas, localAtivo: false }); // desliga a etapa: descarrega, mas lembra da escolha
    expect(ponteiro('texto')).toBe('');
    await admin('PUT', '/api/admin/etapas', etapas);
    expect(ponteiro('texto')).toMatch(new RegExp(` ${segundo!.arquivo}$`));
    await admin('POST', `/api/admin/modelos/${segundo!.id}/parar`);
    expect(ponteiro('texto')).toBe('');
    expect((await admin('PUT', '/api/admin/etapas', etapas)).json().erro).toMatch(/Escolha um na tela Modelos/);
    const tela = (await admin('GET', '/api/admin/modelos')).json();
    expect(tela.motores.texto).toMatchObject({ ligado: false, estado: 'ausente' });
    const atendente = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
    expect((await atendente('GET', '/api/admin/modelos')).statusCode).toBe(403);
  });

  test('ao ligar: aproveita arquivos deixados na pasta, nota os que sumiram e retoma downloads', async () => {
    const b = await subir();
    try {
      const arquivo = gguf('qwen3');
      writeFileSync(join(config.pastaModelos, 'deixado.gguf'), gguf('gemma4'));
      writeFileSync(join(config.pastaModelos, 'lixo.txt'), 'nada');
      const nova = async (nome: string, est: string) => (await b.banco.query(`INSERT INTO modelos (tipo, nome, arquivo, origem, url, bytes, estado, ativo) VALUES ('texto',$1,$1,'link',$2,$3,$4,$4='pronto') RETURNING id`, [nome, `https://exemplo.org/${nome}`, arquivo.length, est])).rows[0].id as string;
      const sumiu = await nova('sumiu.gguf', 'pronto'), meio = await nova('meio.gguf', 'baixando');
      writeFileSync(join(config.pastaModelos, `${meio}.part`), arquivo.subarray(0, 50_000));
      b.rede.buscar = servir(arquivo);
      await b.servicos.deposito.iniciar();
      const lista = await ate(async () => { const l = await b.servicos.deposito.listar(); return l.find((m) => m.id === meio)?.estado === 'pronto' && l; });
      expect(lista.find((m) => m.id === sumiu)).toMatchObject({ estado: 'falhou', ativo: false });
      expect(lista.find((m) => m.nome === 'deixado.gguf')).toMatchObject({ origem: 'pasta', estado: 'pronto' });
      expect(lista).toHaveLength(3);
      expect(readFileSync(join(config.pastaModelos, 'meio.gguf')).equals(arquivo)).toBe(true);
    } finally { await b.derrubar(); }
  });

  test('arquivo que já está na máquina vira o do catálogo, sem religar nem baixar', async () => {
    const b = await subir(), certo = gguf('qwen3'), parecido = gguf('qwen3');
    const item = { ...CATALOGO[0]!, id: 'teste', nome: 'Modelo de teste', bytes: certo.length, sha256: soma(certo), url: 'https://exemplo.org/teste.gguf' };
    CATALOGO.push(item);
    try {
      const dep = b.servicos.deposito, por = async (arquivo: string) => (await dep.listar()).find((m) => m.arquivo === arquivo);
      const deixar = (nome: string, x: Buffer, haMs = 60_000) => { const c = join(config.pastaModelos, nome), t = new Date(Date.now() - haMs); writeFileSync(c, x); utimesSync(c, t, t); };
      await dep.iniciar();
      deixar('copia.gguf', certo); deixar('mesmo-tamanho.gguf', parecido); deixar('copiando.gguf', gguf('gemma4', 150_000), 0);
      await dep.varrer();
      expect(await ate(async () => { const m = await por('copia.gguf'); return m?.origem === 'catalogo' && m; })).toMatchObject({ nome: 'Modelo de teste', url: item.url, estado: 'pronto', conferindo: false });
      expect(await ate(async () => { const m = await por('mesmo-tamanho.gguf'); return m?.sha256 && m; })).toMatchObject({ origem: 'pasta', url: null, conferindo: false });
      expect(await por('copiando.gguf')).toBeUndefined();
      // some e volta: não precisa baixar
      rmSync(join(config.pastaModelos, 'copia.gguf')); await dep.varrer();
      expect(await por('copia.gguf')).toMatchObject({ estado: 'falhou' });
      deixar('copia.gguf', certo); await dep.varrer();
      expect(await por('copia.gguf')).toMatchObject({ estado: 'pronto', erro: null });
      // apagado não volta na varredura seguinte
      const { id } = (await por('copia.gguf'))!;
      await Promise.all([dep.apagar(id), dep.varrer()]); await dep.varrer();
      expect(await por('copia.gguf')).toBeUndefined();
      expect(existsSync(join(config.pastaModelos, 'copia.gguf'))).toBe(false);
    } finally { CATALOGO.pop(); await b.derrubar(); }
  });
});
