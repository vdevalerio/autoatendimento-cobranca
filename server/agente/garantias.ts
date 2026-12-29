import type { Motivo } from './ferramentas.ts';

/**
 * Passagens para humano que não podem depender de o modelo lembrar. Só frases inequívocas: o resto
 * continua sendo interpretação do modelo.
 */
const GARANTIAS: [Motivo, RegExp][] = [
  ['sinistro', /\b(bati|capotei|colidi)\s+(com\s+)?(o|a|meu|minha|de)\b|\b(bateram|roubaram|furtaram|levaram)\s+(n?o|n?a|em|meu|minha|no meu|na minha)\s*(meu|minha)?\s*(carro|moto|ve[ií]culo|caminh)|\bsofri\s+um\s+acidente/iu],
  ['comprovante', /^\[Anexo enviado/u],
  ['midia', /^\[Vídeo enviado/u],
  ['pediu_atendente', /(?<!não\s)(?<!nao\s)\b(quero|queria|preciso|posso|me deixa|gostaria de|prefiro)\s+(falar|conversar)\s+com\s+(uma?\s+|algum\s+)?(pessoa|atendente|humano|gente|algu[eé]m)|^\s*(atendente|humano)[\s.!?]*$/iu],
];

export function passagemGarantida(mensagens: string[]): Motivo | null {
  return GARANTIAS.find(([, re]) => mensagens.some((m) => re.test(m)))?.[0] ?? null;
}
