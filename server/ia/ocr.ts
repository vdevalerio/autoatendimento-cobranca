import { type ChildProcess, fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import type { Resposta, Tarefa } from './ocr-processo.ts';

/** PDF escaneado: só aqui se sabe que ele precisa do modelo. */
const SEM_MODELO = 'sem_modelo';

export interface Leitura { texto: string; por: 'pdf' | 'local' }

/** PP-OCRv6 tiny (Apache-2.0), 6 MB no total. Baixado uma vez, na primeira foto, e conferido pelo SHA-256. */
const FONTES = ['https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/main', 'https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models/raw/main'];
const ARQUIVOS = {
  detection: ['detection/ort/PP-OCRv6_tiny_det.ort', '2816e82d26a09d6af722492f80f3059d458377c084eca88f34d84ddf9b385580'],
  recognition: ['recognition/ort/PP-OCRv6_tiny_rec.ort', 'efc46adf1bde1e05b58748268abb0e71791bfa8616c435676bbca13d1ea47767'],
  charactersDictionary: ['recognition/ppocrv6_tiny_dict.txt', '2f3717bbd530b681b6db3be35cc485e8a41a932b9558b833986bf0894eb21f2d'],
} as const;
const confere = (b: Buffer, sha: string) => createHash('sha256').update(b).digest('hex') === sha;

/** Subpasta da pasta de modelos: a tela Modelos só lista o primeiro nível, e estes não são de escolha. */
async function garantirModelos(): Promise<NonNullable<Tarefa['modelos']>> {
  const pasta = join(config.pastaModelos, 'ocr');
  await mkdir(pasta, { recursive: true });
  const prontos = await Promise.all(Object.entries(ARQUIVOS).map(async ([nome, [caminho, sha]]) => {
    const destino = join(pasta, caminho.split('/').at(-1)!);
    const atual = await readFile(destino).catch(() => null);
    if (atual && confere(atual, sha)) return [nome, destino];
    for (const fonte of FONTES) {
      const r = await fetch(`${fonte}/${caminho}`, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
      const b = r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
      if (!b || !confere(b, sha)) continue;
      const parcial = `${destino}.${randomUUID()}`;
      await writeFile(parcial, b); await rename(parcial, destino);
      return [nome, destino];
    }
    throw new Error('Não deu para baixar o modelo de leitura de imagens.');
  }));
  return Object.fromEntries(prontos);
}

const LIMITE_MS = 40_000, OCIOSO_MS = 5 * 60_000;
type Pedido = Omit<Tarefa, 'n' | 'dados'> & { dados: Buffer };

/** Um arquivo por vez, num processo que fecha depois de 5 minutos sem uso: carregado, ele ocupa perto de 900 MB. */
class Processo {
  private filho: ChildProcess | null = null;
  private fila: Promise<unknown> = Promise.resolve();
  private n = 0;
  private ocioso: NodeJS.Timeout | undefined;

  pedir(t: Pedido): Promise<Resposta> {
    const r = this.fila.then(() => this.fazer(t));
    this.fila = r.catch(() => {});
    return r;
  }
  parar(): void { clearTimeout(this.ocioso); this.filho?.kill('SIGKILL'); this.filho = null; }

  private fazer(t: Pedido): Promise<Resposta> {
    clearTimeout(this.ocioso);
    // sem o ambiente do servidor: as chaves e a senha do banco não entram no processo que abre arquivo de fora
    const f = this.filho ??= fork(new URL('./ocr-processo.ts', import.meta.url), [], { serialization: 'advanced', env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const n = ++this.n;
    return new Promise<Resposta>((ok, erro) => {
      const fim = (acao: () => void, matar: boolean) => {
        clearTimeout(limite); f.off('message', chegou); f.off('exit', caiu); f.off('error', caiu);
        if (matar) this.parar(); else { this.ocioso = setTimeout(() => this.parar(), OCIOSO_MS); this.ocioso.unref(); }
        acao();
      };
      const chegou = (r: Resposta) => { if (r.n === n) fim(() => ('erro' in r ? erro(new Error(r.erro)) : ok(r)), false); };
      const caiu = () => fim(() => erro(new Error('O leitor de arquivos parou no meio.')), true);
      const limite = setTimeout(() => fim(() => erro(new Error('A leitura passou do tempo.')), true), LIMITE_MS);
      f.on('message', chegou); f.on('exit', caiu); f.on('error', caiu);
      f.send({ ...t, n } satisfies Tarefa, (e) => { if (e) caiu(); });
    });
  }
}
const processo = new Processo();
export const pararLeitura = (): void => processo.parar();

/** PDF com texto é lido direto, sem modelo nenhum. Foto e PDF escaneado passam pelo OCR. */
export async function lerArquivo(dados: Buffer, tipo: string): Promise<Leitura> {
  const pdf = tipo === 'application/pdf';
  const r = await processo.pedir({ op: 'ler', tipo, dados, modelos: pdf ? undefined : await garantirModelos() })
    .catch(async (e) => { if (!pdf || e.message !== SEM_MODELO) throw e; return processo.pedir({ op: 'ler', tipo, dados, modelos: await garantirModelos() }); });
  if (!('texto' in r)) throw new Error('Resposta inesperada do leitor.');
  return { texto: r.texto, por: r.por };
}
export interface Imagem { base64: string; largura: number; altura: number }
/** A foto (ou a 1ª página do PDF escaneado) pronta para o modelo por API. */
export async function prepararImagem(dados: Buffer, tipo: string): Promise<Imagem> {
  const r = await processo.pedir({ op: 'preparar', tipo, dados });
  if (!('imagem' in r)) throw new Error('Resposta inesperada do leitor.');
  return { base64: Buffer.from(r.imagem).toString('base64'), largura: r.largura, altura: r.altura };
}
export async function fotografar(pdf: Buffer): Promise<Buffer> {
  const r = await processo.pedir({ op: 'foto', tipo: 'application/pdf', dados: pdf });
  if (!('imagem' in r)) throw new Error('Resposta inesperada do leitor.');
  return Buffer.from(r.imagem);
}
