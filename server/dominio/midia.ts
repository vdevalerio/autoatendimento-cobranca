export type Classe = 'imagem' | 'audio' | 'video' | 'documento';
export const NOME_DA_CLASSE: Record<Classe, string> = { imagem: 'imagem', audio: 'áudio', video: 'vídeo', documento: 'PDF' };

const MB = 1_000_000;
export const LIMITES: Record<Classe, number> = { imagem: 5 * MB, documento: 10 * MB, audio: 16 * MB, video: 16 * MB };
export const MAIOR_ARQUIVO = 16 * MB;
/** Corpo JSON com o maior arquivo em base64, mais folga para o resto. */
export const MAIOR_CORPO = Math.ceil(MAIOR_ARQUIVO * 4 / 3) + 100_000;
export const ACEITOS = 'Aceito foto (JPG, PNG ou WEBP), PDF, áudio e vídeo (MP4, MOV, 3GP ou WEBM).';

export const classeDe = (tipo: string): Classe =>
  tipo.startsWith('image/') ? 'imagem' : tipo.startsWith('audio/') ? 'audio' : tipo.startsWith('video/') ? 'video' : 'documento';

/**
 * Descobre o tipo pelos primeiros bytes: o que o navegador ou o serviço declara não é confiável.
 * MP4 e WEBM são recipientes que servem para som e imagem; só aí o declarado desempata.
 */
export function tipoReal(d: Buffer, declarado = ''): string | null {
  const texto = (de: number, ate: number) => d.subarray(de, ate).toString('latin1');
  const comeca = (...bytes: number[]) => bytes.every((b, i) => d[i] === b);
  const audio = declarado.startsWith('audio/');
  if (comeca(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (comeca(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (texto(0, 4) === 'RIFF') return texto(8, 12) === 'WEBP' ? 'image/webp' : texto(8, 12) === 'WAVE' ? 'audio/wav' : null;
  if (texto(0, 5) === '%PDF-') return 'application/pdf';
  if (texto(0, 4) === 'OggS') return 'audio/ogg';
  if (texto(0, 5) === '#!AMR') return 'audio/amr';
  if (texto(0, 4) === 'fLaC') return 'audio/flac';
  if (texto(0, 3) === 'ID3') return 'audio/mpeg';
  if (comeca(0x1a, 0x45, 0xdf, 0xa3)) return audio ? 'audio/webm' : 'video/webm';
  if (texto(4, 8) === 'ftyp') {
    const marca = texto(8, 12);
    if (/^(heic|heix|hevc|mif1|msf1|avif|avis)$/.test(marca)) return null; // foto de iPhone sem conversão: nem todo navegador abre
    if (marca.startsWith('M4A') || marca.startsWith('M4B') || audio) return 'audio/mp4';
    return marca.startsWith('3g') ? 'video/3gpp' : marca === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (d[0] === 0xff && (d[1]! & 0xf6) === 0xf0) return 'audio/aac';
  if (d[0] === 0xff && (d[1]! & 0xe0) === 0xe0 && (d[1]! & 0x06) !== 0) return 'audio/mpeg';
  return null;
}

const EXTENSAO: Record<string, string> = { 'image/jpeg': 'jpg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/3gpp': '3gp', 'video/quicktime': 'mov' };
export const extensao = (tipo: string): string => EXTENSAO[tipo] ?? tipo.split('/')[1]!;

/** O nome vem de fora: fica só o que é seguro mostrar e pôr num cabeçalho, sempre com a extensão do tipo real. */
export function nomeSeguro(nome: string | undefined | null, tipo: string): string {
  const base = (nome ?? '').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _.()-]/gu, '').trim().slice(0, 80);
  return `${base || NOME_DA_CLASSE[classeDe(tipo)].normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.${extensao(tipo)}`;
}

const FALADOS: Record<string, string> = { zero: '0', um: '1', uma: '1', dois: '2', duas: '2', 'três': '3', tres: '3', quatro: '4', cinco: '5', seis: '6', meia: '6', sete: '7', oito: '8', nove: '9' };
const FALADO = Object.keys(FALADOS).join('|');
const FALADOS_JUNTOS = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:${FALADO}|\\d+)[\\s,.;-]+){3,}(?:${FALADO}|\\d+)(?![\\p{L}\\p{N}])`, 'giu');

/**
 * Prepara a transcrição para os mesmos testes do texto digitado: "um dois três", "1, 2, 3" e "123 456" viram um número só.
 * `numeroIncerto`: ditou algo do tamanho de um CPF, mas com dígito a mais ou a menos. Também não pode ser gravado.
 */
export function lerFala(fala: string): { texto: string; numeroIncerto: boolean } {
  let numeroIncerto = false;
  const emDigitos = fala.trim().replace(FALADOS_JUNTOS, (t) => t.replace(new RegExp(FALADO, 'giu'), (p) => FALADOS[p.toLowerCase()]!));
  const texto = emDigitos.replace(/(?<![\d$])\d(?:[\s,.;-]{0,3}\d){5,}/g, (t) => {
    const n = t.replace(/\D/g, '');
    if (n.length === 11) return n;
    if (n.length >= 9 && n.length <= 14) { numeroIncerto = true; return '[número ditado]'; }
    return n.length === 6 && !/R\$|reais/i.test(emDigitos) && emDigitos.replace(/\d/g, '').length <= 45 ? n : t;
  });
  return { texto, numeroIncerto };
}
