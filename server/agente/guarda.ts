/**
 * Confere o texto livre do modelo antes de mostrar. Os números importantes já vêm de cartões feitos por
 * código; aqui barramos o modelo escrevendo por conta própria um valor, um link ou uma promessa.
 */
const PERCENTUAIS = new Set(['30', '2', '1']); // entrada, multa e juros da política publicada
const dinheiro = /R\$\s*(\d[\d.]*(?:,\d{1,2})?)|(\d[\d.]*(?:,\d{1,2})?)\s*reais/gi;

const DATA = /\b\d{2}\/\d{2}\/\d{4}\b/g;

const centavos = (s: string): number => Math.round(Number(s.replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100);
const valoresEm = (t: string): number[] => [...t.matchAll(dinheiro)].map((m) => centavos((m[1] ?? m[2])!));

const PROMESSAS: [string, RegExp][] = [
  ['baixa', /\b(dei|demos|fiz|fizemos|realizei|confirmei|registrei)\s+(a\s+)?baixa\b|\bbaixa\s+(foi\s+)?(realizada|confirmada|efetuada|feita)\b|\b(foi|está)\s+(baixado|quitado)\b/i],
  ['desconto', /\b(desconto|isenção|abatimento|perdão)\b[^.!?]{0,40}\b(aprovad|concedid|aplicad|confirmad|garantid|autorizad)[oa]\b|\b(aprovei|concedi|apliquei|autorizei)\b/i],
  ['acordo', /\bacordo\s+(foi\s+|está\s+)?(fechado|registrado|confirmado|firmado|feito)\b/i],
  ['cobertura', /\b(você|seu veículo|seu carro|sua moto)\s+(ainda\s+)?(está|tem|continua|segue)\s+(sem\s+|com\s+)?(a\s+)?(cobert[oa]|cobertura|protegid[oa])\b|\bcobertura\s+(já\s+)?(foi|está)(?!\p{L})/iu],
  ['protocolo', /\bprotocolo\s*(n[ºo°.]*|número|:)?\s*[\w-]*\d{3,}/i],
];
// \b do JavaScript não conhece letra acentuada: "só\b" nunca casa. Por isso o (?!\p{L}).
const NEGACAO = /(?<!\p{L})(não|nunca|nem|sem|se|só|quando|depois|até|caso)(?!\p{L})/iu;

export function conferir(texto: string, textosDoSistema: string[]): string[] {
  const problemas: string[] = [];
  const permitidos = new Set([100_00, ...textosDoSistema.flatMap(valoresEm)]);
  for (const v of valoresEm(texto)) if (!permitidos.has(v)) problemas.push(`valor sem origem no sistema (${v / 100})`);
  for (const m of texto.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|por cento)/g)) {
    if (!PERCENTUAIS.has(m[1]!)) problemas.push(`percentual fora da política (${m[1]}%)`);
  }
  const datas = new Set(textosDoSistema.flatMap((t) => t.match(DATA) ?? []));
  for (const d of texto.match(DATA) ?? []) if (!datas.has(d)) problemas.push(`data sem origem no sistema (${d})`);
  // A multa é cobrada uma vez; quem corre por dia são os juros.
  if (/\bmulta(?:(?!juros)[^.!?\n]){0,80}\b(por|a|ao|cada)\s+(cada\s+)?(dia|mês)(?!\p{L})/iu.test(texto)) problemas.push('a multa de 2% é única, não por dia nem por mês');
  if (/https?:\/\/|www\./i.test(texto)) problemas.push('link');
  if (/\d[\d .-]{9,}\d/.test(texto.replace(/\d{2}\/\d{2}\/\d{4}/g, ''))) problemas.push('número longo (telefone, linha digitável ou documento)');
  if (/situacao>|<cartao|solicitar_identificacao|enviar_segunda_via|consultar_(debitos|pagamentos)|simular_parcelamento|transferir_para_atendente/i.test(texto) || /\bB\d{1,2}\b/.test(texto)) problemas.push('detalhe interno');
  for (const frase of texto.split(/(?<=[.!?\n])\s+/)) {
    if (NEGACAO.test(frase) || frase.trim().endsWith('?')) continue;
    for (const [nome, re] of PROMESSAS) if (re.test(frase)) problemas.push(`promessa de ${nome}`);
  }
  return problemas;
}

/** O modelo às vezes diz "vou te passar" e esquece a ferramenta. O associado ficaria esperando ninguém. */
export function prometeuAtendente(texto: string): boolean {
  return texto.split(/(?<=[.!?\n])\s+/).some((f) => !/\b(se|caso\s+(você|queira|prefira|precise)|posso|quer|gostaria|não)(?!\p{L})/iu.test(f)
    && (/\b(vou|estou|já)(?!\p{L})[^.!?]{0,20}\b(passar|passando|passei|transferir|transferindo|transferi|encaminhar|encaminhando|encaminhei|chamar|chamando|chamei)\b|\b(chamo|chamei|transfiro|transferi|encaminho|encaminhei|passo|passei)\b[^.!?]{0,20}\batendente|\bvamos\b[^.!?]{0,60}\batendente/iu.test(f)));
}

const ANUNCIO = /\b(vou|vamos|estou|já)\s+(já\s+|te\s+|lhe\s+)*(envi|mand|ger|consult|verific|calcul|simul|busc)(ar|ando|ei|o)\b|\b(envio|mando|segue|aqui está|enviei|mandei|gerei)(?!\p{L})[^.!?]{0,30}\b(boleto|via|proposta|simulação|valor)/iu;
/** "Envio a segunda via agora" sem chamar ferramenta: a pessoa esperaria por algo que não vem. */
export const anunciouSemFazer = (texto: string): boolean =>
  texto.split(/(?<=[.!?\n])\s+/).some((f) => !NEGACAO.test(f) && !f.trim().endsWith('?') && ANUNCIO.test(f));

/** "Preciso confirmar sua identidade" sem a ferramenta: a pessoa não saberia o que mandar. */
export const pediuIdentidade = (texto: string): boolean =>
  texto.split(/(?<=[.!?\n])\s+/).some((f) => !NEGACAO.test(f) && /\b(confirmar|verificar|informar?|passar?|mandar?|envi[ae]r?|preciso)\b[^.!?]{0,30}(\bidentidade|\bCPF)\b/iu.test(f));

/** Pede confirmação de um acordo que só existe no texto: a pessoa confirmaria e nada aconteceria. */
export const propostaSoNoTexto = (texto: string): boolean => /\bconfirm(a|ar|e|o)\b[^.!?]{0,30}\b(acordo|proposta|parcelamento)\b/i.test(texto)
  || (/\bconfirmar?\s*\?/i.test(texto) && /\b(acordo|parcelas?|entrada)\b/i.test(texto));
