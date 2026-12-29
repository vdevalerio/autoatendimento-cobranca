import type { Motivo } from './ferramentas.ts';

/**
 * Passagens para humano que não podem depender de o modelo lembrar. Só frases inequívocas: o resto
 * continua sendo interpretação do modelo.
 */
const GARANTIAS: [Motivo, RegExp][] = [
  // Furto contado sem a palavra "furto": "meu carro não tava mais lá". "O boleto do meu carro sumiu" e "sumiu do aplicativo" não são.
  ['sinistro', /(?<!\b(?:se|caso|d[oae]|n[oa]) )\b(?:meu|minha|o|a) (?:carro|moto|ve[ií]culo|caminh[aã]o) (?:sumiu|desapareceu|foi (?:roubad|furtad)[oa]|(?:j[aá] )?n[aã]o (?:t[aá]|est[aá]|tava|estava) mais (?:l[aá]|ali|onde|na (?:rua|garagem|vaga)|no (?:lugar|estacionamento)))(?![\p{L}])(?!.{0,12}\b(?:app|aplicativo|site|sistema|cadastro|boleto|contrato|lista|painel)\b)/iu],
  ['sinistro', /(?<!\bse )\b(?:arrombaram|me assaltaram)\b/iu],
  ['sinistro', /\b(bati|capotei|colidi)\s+(com\s+)?(o|a|meu|minha|de)\b|\b(bateram|roubaram|furtaram|levaram)\s+(n?o|n?a|em|meu|minha|no meu|na minha)\s*(meu|minha)?\s*(carro|moto|ve[ií]culo|caminh)|(?<!\bse eu )\b(sofri|acabei de sofrer)\s+um\s+acidente|\bfui\s+(roubad|furtad|assaltad)[oa]\b/iu],
  ['comprovante', /^\[Anexo enviado: [^\]]*conteúdo não lido\]/u],
  ['midia', /^\[Vídeo enviado/u],
  ['cancelamento', /(?<!não\s)(?<!nao\s)\b(quero|queria|vou|preciso|gostaria de|decidi)\s+(cancelar|sair\s+da\s+associa)/iu],
  ['reclamacao', /\b(meu advogado|minha advogada|procon|reclame aqui)\b|\bvou\s+(te\s+|lhe\s+)?(processar|entrar\s+(com|na)\s+(processo|justi[cç]a))/iu],
  ['contestacao', /\bn[aã]o\s+reconhe[cç]o\b|\bcobran[cç]a\s+(indevida|errada)|\b(cobran[cç]a|valor|boleto)\s+(t[aá]|est[aá])\s+errad[oa]/iu],
  ['desconto', /(?<!não\s)(?<!nao\s)\b(quero|queria|d[aã]o|dar|dando|d[aá]|tem|consigo|ganho|fazem|pedir)\s+(um\s+|algum\s+|\d+\s?%\s+de\s+)?(desconto|isen[cç][aã]o)|\b(tirar|tira|retirar|perdoar|zerar)\s+(o|a|os|as|meus?|minhas?)?\s*(juros|multas?|d[ií]vidas?)/iu],
  ['pediu_atendente', /(?<!não\s)(?<!nao\s)\b(quero|queria|preciso|posso|me deixa|gostaria de|prefiro)\s+(falar|conversar)\s+com\s+(uma?\s+|algum\s+)?(pessoa|atendente|humano|gente|algu[eé]m)|^\s*(atendente|humano)[\s.!?]*$/iu],
];

export function passagemGarantida(mensagens: string[]): Motivo | null {
  return GARANTIAS.find(([, re]) => mensagens.some((m) => re.test(m)))?.[0] ?? null;
}
