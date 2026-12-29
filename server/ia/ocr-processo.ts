/**
 * Roda num processo à parte (ver ocr.ts). Abre arquivo que veio de fora, com bibliotecas nativas: se um arquivo
 * malicioso derrubar isto, o atendimento continua, e aqui não há senha, chave nem acesso ao banco.
 */
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';

export interface Tarefa { n: number; op: 'ler' | 'foto' | 'preparar'; tipo: string; dados: Uint8Array; modelos?: { detection: string; recognition: string; charactersDictionary: string } }
export type Resposta = { n: number; texto: string; por: 'pdf' | 'local' } | { n: number; imagem: Uint8Array; largura: number; altura: number } | { n: number; erro: string };

const MAX_LADO = 1600, LADO_API = 1536, MAX_PIXELS = 50_000_000, MAX_PAGINAS = 2;

/** Largura e altura escritas no cabeçalho, antes de decodificar: poucos KB podem virar gigabytes de memória. */
function medidas(d: Buffer): [number, number] | null {
  if (d.length > 24 && d.readUInt32BE(0) === 0x89504e47) return [d.readUInt32BE(16), d.readUInt32BE(20)];
  if (d.length > 30 && d.toString('latin1', 0, 4) === 'RIFF' && d.toString('latin1', 8, 12) === 'WEBP') {
    const f = d.toString('latin1', 12, 16);
    if (f === 'VP8X') return [1 + d.readUIntLE(24, 3), 1 + d.readUIntLE(27, 3)];
    if (f === 'VP8L') { const b = d.readUInt32LE(21); return [1 + (b & 0x3fff), 1 + ((b >>> 14) & 0x3fff)]; }
    return [d.readUInt16LE(26) & 0x3fff, d.readUInt16LE(28) & 0x3fff];
  }
  if (d[0] === 0xff && d[1] === 0xd8) {
    for (let i = 2; i + 9 < d.length; ) {
      if (d[i] !== 0xff) { i++; continue; }
      const m = d[i + 1]!;
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)];
      i += m === 0x01 || (m >= 0xd0 && m <= 0xd9) ? 2 : 2 + d.readUInt16BE(i + 2);
    }
  }
  return null;
}

async function abrirImagem(d: Buffer, lado = MAX_LADO): Promise<Canvas> {
  const m = medidas(d);
  if (!m || !m[0] || !m[1] || m[0] * m[1] > MAX_PIXELS) throw new Error('Imagem com tamanho não aceito.');
  const im = await loadImage(d), k = Math.min(1, lado / Math.max(im.width, im.height));
  const c = createCanvas(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k)));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c;
}

/** Foto torta quase não é lida. O ângulo certo é o que junta as bordas das letras em menos linhas. */
function endireitar(im: Canvas): Canvas {
  const W = 500, H = Math.max(1, Math.round(im.height * W / im.width)), c = createCanvas(W, H), x = c.getContext('2d');
  x.drawImage(im, 0, 0, W, H);
  const p = x.getImageData(0, 0, W, H).data, g = new Float32Array(W * H), pts: number[] = [];
  for (let i = 0; i < g.length; i++) g[i] = 0.3 * p[i * 4]! + 0.59 * p[i * 4 + 1]! + 0.11 * p[i * 4 + 2]!;
  for (let y = Math.ceil(H * 0.08); y < H * 0.92; y++) for (let k = W * 0.12; k < W * 0.88; k++) if (Math.abs(g[y * W + k]! - g[y * W + k - 1]!) > 40) pts.push(k, y);
  const nota = (a: number) => {
    const t = Math.tan(a * Math.PI / 180), h = new Float32Array(H + 400);
    for (let i = 0; i < pts.length; i += 2) { const q = Math.round(pts[i + 1]! - pts[i]! * t) + 200; if (q >= 0 && q < h.length) h[q]!++; }
    let s = 0;
    for (let i = 1; i < h.length; i++) s += (h[i]! - h[i - 1]!) ** 2;
    return s;
  };
  const zero = nota(0);
  let melhor = 0, max = zero;
  const tentar = (a: number) => { const s = nota(a); if (s > max) { max = s; melhor = a; } };
  for (let a = -12; a <= 12; a += 0.5) tentar(a);
  const centro = melhor;
  for (let a = centro - 0.4; a <= centro + 0.4; a += 0.1) tentar(a);
  return Math.abs(melhor) < 0.4 || max < zero * 1.15 ? im : girar(im, -melhor);
}
function girar(im: Canvas, graus: number, fundo?: string): Canvas {
  const o = createCanvas(im.width, im.height), y = o.getContext('2d');
  if (fundo) { y.fillStyle = fundo; y.fillRect(0, 0, o.width, o.height); }
  y.translate(o.width / 2, o.height / 2); y.rotate(graus * Math.PI / 180); y.drawImage(im, -o.width / 2, -o.height / 2);
  return o;
}

async function abrirPdf(d: Buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const raiz = new URL('.', import.meta.resolve('pdfjs-dist/package.json')).pathname;
  return getDocument({ data: new Uint8Array(d), standardFontDataUrl: `${raiz}standard_fonts/`, cMapUrl: `${raiz}cmaps/`, wasmUrl: `${raiz}wasm/`, maxImageSize: MAX_PIXELS, verbosity: 0 }).promise;
}
type Pdf = Awaited<ReturnType<typeof abrirPdf>>;

async function textoDoPdf(pdf: Pdf): Promise<string> {
  const saida: string[] = [];
  for (let n = 1; n <= Math.min(MAX_PAGINAS, pdf.numPages); n++) {
    const itens = (await (await pdf.getPage(n)).getTextContent()).items.flatMap((i) => ('str' in i && i.str.trim() ? [{ t: i.str, x: i.transform[4] as number, y: i.transform[5] as number }] : []));
    itens.sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas: (typeof itens)[] = [];
    for (const i of itens) { const u = linhas.at(-1); if (u && Math.abs(u[0]!.y - i.y) < 3) u.push(i); else linhas.push([i]); }
    saida.push(...linhas.map((l) => l.sort((a, b) => a.x - b.x).map((i) => i.t).join(' ')));
  }
  return saida.join('\n');
}
async function desenharPagina(pdf: Pdf, n: number, lado = MAX_LADO): Promise<Canvas> {
  const pagina = await pdf.getPage(n), um = pagina.getViewport({ scale: 1 });
  const v = pagina.getViewport({ scale: lado / Math.max(um.width, um.height, 1) }), c = createCanvas(Math.ceil(v.width), Math.ceil(v.height));
  await pagina.render({ canvas: c as never, canvasContext: c.getContext('2d') as never, viewport: v }).promise;
  return c;
}

let leitor: Promise<{ recognize(b: ArrayBuffer): Promise<{ text: string }> }> | null = null;
async function ocr(c: Canvas, model: NonNullable<Tarefa['modelos']>): Promise<string> {
  leitor ??= import('ppu-paddle-ocr').then(async ({ PaddleOcrService }) => { const s = new PaddleOcrService({ model }); await s.initialize(); return s; });
  const b = endireitar(c).toBuffer('image/png');
  return (await (await leitor).recognize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer)).text;
}

async function fazer(t: Tarefa): Promise<Resposta> {
  const d = Buffer.from(t.dados);
  if (t.op === 'foto') { // demonstração: como o arquivo ficaria se a pessoa fotografasse a tela
    const c = girar(await desenharPagina(await abrirPdf(d), 1), 3, '#5b4a3a');
    return { n: t.n, imagem: c.toBuffer('image/jpeg', 80), largura: c.width, altura: c.height };
  }
  if (t.op === 'preparar') { // cópia menor para o modelo por API: sai mais barata e sem os metadados da foto, como o local onde foi tirada
    const c = t.tipo === 'application/pdf' ? await desenharPagina(await abrirPdf(d), 1, LADO_API) : await abrirImagem(d, LADO_API);
    return { n: t.n, imagem: c.toBuffer('image/jpeg', 85), largura: c.width, altura: c.height };
  }
  if (t.tipo !== 'application/pdf') return { n: t.n, por: 'local', texto: await ocr(await abrirImagem(d), t.modelos!) };
  const pdf = await abrirPdf(d), texto = await textoDoPdf(pdf);
  if (texto.replace(/\s/g, '').length >= 40) return { n: t.n, por: 'pdf', texto };
  if (!t.modelos) throw new Error('sem_modelo');
  const partes: string[] = [];
  for (let n = 1; n <= Math.min(MAX_PAGINAS, pdf.numPages); n++) partes.push(await ocr(await desenharPagina(pdf, n), t.modelos!));
  return { n: t.n, por: 'local', texto: partes.join('\n') };
}

process.on('message', (t: Tarefa) => {
  fazer(t).catch((e): Resposta => ({ n: t.n, erro: e instanceof Error ? e.message : 'Falha na leitura.' })).then((r) => process.send!(r));
});
process.on('disconnect', () => process.exit(0));
