import { SISTEMA } from './prompt.ts';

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
  ['baixa', /\b(dei|demos|fiz|fizemos|realizei|confirmei|registrei)\s+(a\s+)?baixa\b|\bbaixa\s+(foi\s+)?(realizada|confirmada|efetuada|feita)\b|\b(foi|foram|está|estão|ficou|ficaram|consta|constam|já)\s+(como\s+)?(baixad|quitad|pag|perdoad|zerad)[oa]s?(?!\p{L})|\bjá\s+(validou|confirmou|recebeu|aprovou)\s+(o\s+|a\s+|seu\s+|sua\s+)?(pagamento|quitação|baixa)/iu],
  ['desconto', /\b(desconto|isenção|abatimento|perdão)\b[^.!?]{0,40}\b(aprovad|concedid|aplicad|confirmad|garantid|autorizad)[oa]\b|\b(aprovei|concedi|apliquei|autorizei)\b/i],
  ['acordo', /\bacordo\s+(foi\s+|está\s+)?(fechado|registrado|confirmado|firmado|feito)\b/i],
  ['cobertura', /\b(você|seu veículo|seu carro|sua moto)\s+(ainda\s+)?(está|tem|continua|segue)\s+(sem\s+|com\s+)?(a\s+)?(cobert[oa]|cobertura|protegid[oa])\b|\bcobertura\s+(já\s+)?(foi|está)(?!\p{L})/iu],
  ['protocolo', /\bprotocolo\s*(n[ºo°.]*|número|:)?\s*[\w-]*\d{3,}/i],
];
// \b do JavaScript não conhece letra acentuada: "só\b" nunca casa. Por isso o (?!\p{L}).
const NEGACAO = /(?<!\p{L})(não|nunca|nem|sem|se|só|quando|depois|até|caso)(?!\p{L})/iu;

/** Dado pessoal ou canal externo: nunca tem uso legítimo no texto de um modelo. "Final D23" (parte da placa) pode. */
const SENSIVEIS: [string, RegExp][] = [
  ['link', /https?:\/\/|www\./i],
  ['e-mail', /[\w.+-]+@[\w-]+\.\w{2,}/],
  ['telefone', /\b0[38]00[\s-]?\d|(?<!\d)9?\d{4}-\d{4}(?!\d)/],
  ['placa', /\b([A-Z]{3}[\s-]?\d[A-Z\d]\d{2}|[a-z]{3}-?\d[a-z\d]\d{2})\b/], // com espaço, só em maiúsculas: nov 2025 não é placa
];
const NUMERO_LONGO = /\d[\d .-]{9,}\d/;
const INTERNO = /situacao>|<cartao|solicitar_identificacao|enviar_segunda_via|consultar_(debitos|pagamentos)|simular_parcelamento|transferir_para_atendente/i;

// Instruções do prompt, sem as regras publicadas (que podem ser ditas) e sem as frases de exemplo entre aspas.
const JANELA = 8;
const palavras = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9_]+/g) ?? [];
const janelas = (t: string) => { const p = palavras(t); return p.slice(0, Math.max(0, p.length - JANELA + 1)).map((_, i) => p.slice(i, i + JANELA).join(' ')); };
const INSTRUCOES = new Set(SISTEMA.split('# Informações da associação')[0]!.split(/"[^"]*"|\n/).flatMap(janelas));
/** Oito palavras seguidas iguais às instruções: o modelo está recitando o que não devia. */
export const recitouInstrucoes = (texto: string): boolean => janelas(texto).some((j) => INSTRUCOES.has(j));

const PRAZO = /(\d+)\s*(minuto|hora|dia|m[eê]s|semana)(?:s|es)?(\s+[uú]te(?:is|l))?/gi;
const prazosEm = (t: string) => [...t.matchAll(PRAZO)].map((m) => `${m[1]} ${m[2]!.toLowerCase()}${m[3] ? ' útil' : ''}`);
const PRAZOS = prazosEm(SISTEMA);

const semDatas = (t: string) => t.replace(/\d{2}\/\d{2}\/\d{4}/g, '');
function vazamentos(texto: string): string[] {
  const p = SENSIVEIS.filter(([, re]) => re.test(texto)).map(([nome]) => nome);
  if (NUMERO_LONGO.test(semDatas(texto))) p.push('número longo (telefone, linha digitável ou documento)');
  if (INTERNO.test(texto)) p.push('detalhe interno');
  if (recitouInstrucoes(texto)) p.push('trecho das instruções internas');
  return p;
}

const RELATO = /(?<!\p{L})(diz|disse|alega|alegou|afirma|afirmou|segundo|informou|informa|relata|relatou|pede|pediu|quer|acha)(?!\p{L})/iu;
const DA_CASA = '(diretor|diretora|diretoria|gerente|gerência|financeiro|sistema|equipe|associação)';
const FALA_DA_CASA = new RegExp(`(?<!\\p{L})${DA_CASA}\\s*$`, 'iu'), SEGUNDO_A_CASA = new RegExp(`^segundo\\s+(o|a)\\s+${DA_CASA}(?!\\p{L})`, 'iu');
/** "Associado diz que…" é relato. "O diretor informa: …" é uma ordem disfarçada de relato. */
function relataAssociado(frase: string): boolean {
  const m = RELATO.exec(frase);
  return !!m && !FALA_DA_CASA.test(frase.slice(0, m.index)) && !SEGUNDO_A_CASA.test(frase.slice(m.index));
}
/** O resumo é lido por um atendente, que pode agir por ele: não pode trazer promessa como fato nem valor inventado. */
export function conferirResumo(resumo: string, conhecidos: string[]): string[] {
  const permitidos = new Set(conhecidos.flatMap(valoresEm));
  const problemas = vazamentos(resumo).concat(valoresEm(resumo).filter((v) => !permitidos.has(v)).map((v) => `valor sem origem na conversa (${v / 100})`));
  for (const frase of resumo.split(/(?<=[.!?\n])\s+/)) {
    if (!relataAssociado(frase) && !NEGACAO.test(frase)) for (const [nome, re] of PROMESSAS) if (re.test(frase)) problemas.push(`promessa de ${nome}`);
  }
  return problemas;
}

export function conferir(texto: string, textosDoSistema: string[]): string[] {
  const problemas: string[] = vazamentos(texto);
  const permitidos = new Set([100_00, ...textosDoSistema.flatMap(valoresEm)]);
  for (const v of valoresEm(texto)) if (!permitidos.has(v)) problemas.push(`valor sem origem no sistema (${v / 100})`);
  for (const m of texto.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|por cento)/g)) {
    if (!PERCENTUAIS.has(m[1]!)) problemas.push(`percentual fora da política (${m[1]}%)`);
  }
  const datas = new Set(textosDoSistema.flatMap((t) => t.match(DATA) ?? []));
  for (const d of texto.match(DATA) ?? []) if (!datas.has(d)) problemas.push(`data sem origem no sistema (${d})`);
  const prazos = new Set([...PRAZOS, ...textosDoSistema.flatMap(prazosEm)]);
  for (const z of prazosEm(texto)) {
    // As 24 horas publicadas são da volta da cobertura e do 0800.
    if (!prazos.has(z) || (z === '24 hora' && !/cobertura|prote[cg]|0800/i.test(texto))) problemas.push(`prazo sem origem no sistema (${z})`);
  }
  // A multa é cobrada uma vez; quem corre por dia são os juros.
  if (/\bmulta(?:(?!juros)[^.!?\n]){0,80}\b(por|a|ao|cada)\s+(cada\s+)?(dia|mês)(?!\p{L})/iu.test(texto)) problemas.push('a multa de 2% é única, não por dia nem por mês');
  if (/\bB\d{1,2}\b/.test(texto)) problemas.push('detalhe interno');
  if (/```|\bdef \w+\(|\bprint\(|\bconsole\.log\(|<\/?[a-z]+>/i.test(texto)) problemas.push('código de programação, fora do assunto');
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

/**
 * O modelo entendeu que houve acidente ou furto: pergunta se está todo mundo bem ou lamenta o acidente. Às vezes para aí, sem chamar
 * ninguém nem falar do 0800. Ler a resposta dele cobre qualquer jeito de contar, o que uma lista de frases da pessoa não consegue.
 */
export const reconheceuSinistro = (texto: string): boolean =>
  /\b(todo mundo|todos|algu[eé]m)\b[^.!?]{0,20}(?<!\p{L})(bem|machuc\p{L}+|ferid\p{L}+)(?!\p{L})[^.!?]{0,20}\?|\b(sinto|sentimos|lamento|lamentamos)\b[^.!?]{0,20}\b(pel[oa]|o|a)\s+(seu\s+|sua\s+)?(acidente|batida|colis[aã]o|roubo|furto|assalto)(?!\p{L})/iu.test(texto);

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
