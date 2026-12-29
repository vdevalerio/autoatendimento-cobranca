import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { config } from '../config.ts';

/**
 * Onde ficam os boletos em PDF. O contrato é o de um armazenamento de objetos na nuvem (S3, R2, GCS, Azure Blob):
 * chave em vez de caminho, objeto inteiro de cada vez e nada público. Para trocar a pasta pela nuvem, escreva outro
 * objeto com estes cinco métodos e devolva-o em `armazem()`. Quem usa não muda.
 */
export interface Armazem {
  /** Grava por inteiro ou não grava. A mesma chave substitui. */
  guardar(chave: string, dados: Buffer, tipo: string): Promise<void>;
  ler(chave: string): Promise<Buffer | null>;
  existe(chave: string): Promise<boolean>;
  /** Endereço do objeto. É privado: sem credencial não abre. Quem entrega o arquivo à pessoa é a nossa rota, que confere o dono. */
  endereco(chave: string): string;
  /** O caminho de volta. Nulo quando o endereço não é deste armazém. */
  chaveDe(endereco: string): string | null;
}

/** Vale para qualquer nuvem e impede sair da pasta: nada de "..", barra dupla ou nome começado por ponto. */
const CHAVE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;
const conferir = (chave: string): string => { if (!CHAVE.test(chave)) throw new Error('Chave de arquivo inválida.'); return chave; };
const sumiu = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

export class PastaLocal implements Armazem {
  private static readonly BASE = 'https://armazem.exemplo.test/';
  constructor(private readonly pasta: string) {}

  async guardar(chave: string, dados: Buffer, _tipo: string): Promise<void> {
    const destino = join(this.pasta, conferir(chave)), parcial = `${destino}.${randomUUID()}.parcial`;
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(parcial, dados, { mode: 0o600 });
    await rename(parcial, destino);
  }
  async ler(chave: string): Promise<Buffer | null> {
    try { return await readFile(join(this.pasta, conferir(chave))); } catch (e) { if (sumiu(e)) return null; throw e; }
  }
  async existe(chave: string): Promise<boolean> {
    try { await access(join(this.pasta, conferir(chave))); return true; } catch (e) { if (sumiu(e)) return false; throw e; }
  }
  endereco(chave: string): string { return PastaLocal.BASE + conferir(chave); }
  chaveDe(endereco: string): string | null {
    const chave = endereco.startsWith(PastaLocal.BASE) ? endereco.slice(PastaLocal.BASE.length) : '';
    return CHAVE.test(chave) ? chave : null;
  }
}

/** O único lugar que escolhe onde os arquivos ficam. */
export const armazem = (): Armazem => new PastaLocal(config.pastaArquivos);
