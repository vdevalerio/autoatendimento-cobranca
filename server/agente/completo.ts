import { passagemGarantida } from './garantias.ts';
import { ler } from './regras.ts';

const ABERTURA = /\b(ajud\w+|d[uú]vidas?|pergunt\w+|informa\w+|algu[eé]m|tudo (bem|bom)|como vai)\b/i;
const CONTINUA = /(\.\.|…|[,;:]|\b(e|ou|mas|de|d[oae]s?|com|para|pra|em|que|se|o|a|um|uma))\s*$/i;

/**
 * O pedido está inteiro nesta mensagem? Então não há por que esperar outra. Na dúvida é não, e vale a espera longa.
 * "Quero parcelar" fica de fora: o número de vezes costuma vir na mensagem seguinte.
 */
export function pedidoCompleto(texto: string): boolean {
  const t = texto.trim();
  if (['sinistro', 'pediu_atendente'].includes(passagemGarantida([t]) ?? '')) return true;
  if (CONTINUA.test(t)) return false;
  if (t.endsWith('?')) return t.split(/\s+/).length >= 3 && !ABERTURA.test(t);
  const lida = ler([t]);
  if (!lida) return false;
  const tem = (re: RegExp) => lida.palavras.some((p) => re.test(p));
  if (tem(/^(parcel|acordo|dividir|(re)?negociar)/)) return !!lida.vezes;
  if (tem(/^quanto$/) && tem(/^dev(o|endo)$/)) return true;
  return tem(/^(boleto|fatura)s?$/) && tem(/^(quero|queria|preciso|mand\w+|envi\w+|emit\w+|ger[ae]r?)$/);
}
