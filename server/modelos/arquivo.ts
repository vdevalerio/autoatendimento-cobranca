import { open } from 'node:fs/promises';

export type TipoModelo = 'texto' | 'audio';
export class ErroModelo extends Error {}

/** Basta o começo do arquivo para saber o que ele é. */
export const CABECALHO = 64 * 1024;
/** GGUF também guarda visão, busca e imagem: nada disso conversa. */
const NAO_CONVERSA = /^(clip|.*bert.*|t5encoder|whisper|wav.*|flux|sd\d?|sdxl|.*image.*|wan|.*embed.*|.*rerank.*)$/;

function arquitetura(b: Buffer): string | null {
  const TAMANHO: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  try {
    let p = 24; // assinatura, versão, nº de tensores e nº de campos
    const texto = () => { const n = Number(b.readBigUInt64LE(p)); if (p + 8 + n > b.length) throw new RangeError(); const t = b.toString('utf8', p + 8, p + 8 + n); p += 8 + n; return t; };
    for (let i = Number(b.readBigUInt64LE(16)); i > 0; i--) {
      const chave = texto(), tipo = b.readUInt32LE(p); p += 4;
      if (tipo === 8) { const v = texto(); if (chave === 'general.architecture') return v; }
      else if (tipo === 9) {
        const de = b.readUInt32LE(p); let n = Number(b.readBigUInt64LE(p + 4)); p += 12;
        if (de === 8) while (n--) texto(); else if (TAMANHO[de]) p += TAMANHO[de] * n; else return null;
      } else if (TAMANHO[tipo]) p += TAMANHO[tipo]; else return null;
    }
  } catch { /* passou do trecho lido */ }
  return null;
}

/** Diz o tipo pelo conteúdo, nunca pelo nome. Lança ErroModelo se a plataforma não consegue rodar. */
export function reconhecer(inicio: Buffer): TipoModelo {
  const sinal = inicio.toString('latin1', 0, 4);
  if (sinal === 'GGUF') {
    const a = arquitetura(inicio);
    if (!a || NAO_CONVERSA.test(a)) throw new ErroModelo(a ? `Este arquivo é um modelo do tipo "${a}", que não conversa. Escolha um modelo de texto ou de transcrição.` : 'O arquivo GGUF está incompleto ou não informa o tipo do modelo.');
    return 'texto';
  }
  if (sinal === 'lmgg' && inicio.length >= 8) {
    const vocabulario = inicio.readInt32LE(4);
    if (vocabulario === 51864) throw new ErroModelo('Este modelo de transcrição só entende inglês. Use a versão sem ".en" no nome.');
    if (vocabulario > 51864 && vocabulario < 52000) return 'audio';
  }
  throw new ErroModelo('Formato não reconhecido. Use GGUF para texto ou ggml (.bin) do whisper.cpp para transcrição.');
}

export async function lerInicio(caminho: string): Promise<Buffer> {
  const f = await open(caminho);
  try { const b = Buffer.alloc(CABECALHO); const { bytesRead } = await f.read(b, 0, CABECALHO, 0); return b.subarray(0, bytesRead); } finally { await f.close(); }
}
