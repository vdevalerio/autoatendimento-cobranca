import OpenAI, { toFile } from 'openai';
import { extensao } from '../dominio/midia.ts';

export interface Ouvido { texto: string; custoUsd: number }
/** Quem transforma áudio em texto. As etapas são tentadas em ordem: a gratuita antes da paga. */
export interface Ouvinte {
  id: 'local' | 'api';
  aceita(tipo: string, bytes: number): boolean;
  transcrever(dados: Buffer, tipo: string): Promise<Ouvido>;
}

/** Cerca de 4 minutos de mensagem de voz. Segura o custo de um áudio de uma hora. */
const MAIOR_NA_API = 500_000;
const NA_API = new Set(['audio/ogg', 'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/flac']);
/** Só para estimar quando o serviço não informa a duração: 16 kbit/s é o mínimo usual de voz, então o erro é para mais. */
const BYTES_POR_SEGUNDO = 2_000;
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
    async transcrever(dados, tipo) {
      const r = await cliente.audio.transcriptions.create({ file: await toFile(dados, `audio.${extensao(tipo)}`, { type: tipo }), model: c.modelo, response_format: 'json', ...idioma });
      const segundos = r.usage?.type === 'duration' ? r.usage.seconds : dados.length / BYTES_POR_SEGUNDO;
      const texto = (r.text ?? '').trim();
      return { texto: INVENTADAS.test(texto) ? '' : texto, custoUsd: (segundos / 60) * c.precoPorMinuto };
    },
  };
}
