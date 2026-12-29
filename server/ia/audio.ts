import OpenAI, { toFile } from 'openai';
import { extensao } from '../dominio/midia.ts';

export interface Ouvido { texto: string; custoUsd: number }
/** Quem transforma áudio em texto. As etapas são tentadas em ordem: a gratuita antes da paga. */
export interface Ouvinte {
  id: 'local' | 'api';
  aceita(tipo: string, bytes: number): boolean;
  /** Custo previsto, para mais. Quem não informa é gratuito. */
  previsaoUsd?(dados: Buffer): number;
  transcrever(dados: Buffer, tipo: string): Promise<Ouvido>;
}

/** Cerca de 4 minutos de mensagem de voz. Segura o custo de um áudio de uma hora. */
const MAIOR_NA_API = 500_000;
const NA_API = new Set(['audio/ogg', 'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/flac']);
/** Quando o arquivo não diz a duração: 16 kbit/s é o mínimo usual de voz, então o erro costuma ser para mais. */
const BYTES_POR_SEGUNDO = 2_000;
/** O Opus em Ogg (voz do WhatsApp e do Telegram) traz a duração na última página, em amostras de 48 kHz. */
export function segundosDe(dados: Buffer): number {
  const porTamanho = dados.length / BYTES_POR_SEGUNDO;
  const pagina = dados.lastIndexOf('OggS');
  if (pagina < 0 || pagina + 14 > dados.length || !dados.subarray(0, 200).includes('OpusHead')) return porTamanho;
  const amostras = Number(dados.readBigInt64LE(pagina + 6));
  return amostras > 0 ? Math.max(amostras / 48_000, dados.length / 32_000) : porTamanho;
}
/** Frases que o Whisper inventa em trechos sem fala. */
const INVENTADAS = /^\W*(legendas? (pela|por)( a)? comunidade.*|transcri[cç][aã]o e legendas.*|legendado por.*|obrigad[oa] por assistir.*|inscreva-se.*|\.+)\W*$/iu;

interface ConfigOuvinte { id: Ouvinte['id']; url: string | null; chave: string; modelo: string; precoPorMinuto: number; limiteMs: number }

export function ouvinteOpenAi(c: ConfigOuvinte): Ouvinte {
  const cliente = new OpenAI({ apiKey: c.chave, baseURL: c.url ?? undefined, timeout: c.limiteMs, maxRetries: 0 });
  // os modelos gpt-transcribe trocaram `language` por uma lista
  const idioma = c.modelo.startsWith('gpt-transcribe') ? { languages: ['pt'] } : { language: 'pt' };
  return {
    id: c.id,
    aceita: (tipo, bytes) => c.id === 'local' || (NA_API.has(tipo) && bytes <= MAIOR_NA_API),
    previsaoUsd: (dados) => (segundosDe(dados) / 60) * c.precoPorMinuto,
    async transcrever(dados, tipo) {
      const r = await cliente.audio.transcriptions.create({ file: await toFile(dados, `audio.${extensao(tipo)}`, { type: tipo }), model: c.modelo, response_format: 'json', ...idioma });
      const segundos = r.usage?.type === 'duration' ? r.usage.seconds : segundosDe(dados);
      const texto = (r.text ?? '').trim();
      return { texto: INVENTADAS.test(texto) ? '' : texto, custoUsd: (segundos / 60) * c.precoPorMinuto };
    },
  };
}
