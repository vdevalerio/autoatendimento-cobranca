import type { RespostaIa } from '../ia/tipos.ts';
import { passagemGarantida } from './garantias.ts';
import type { Situacao } from './situacao.ts';

/**
 * Primeira etapa: responde sem IA o que dá para entender com certeza. A certeza vem de um vocabulário
 * fechado: se sobrar uma palavra desconhecida ("não", "da moto", "de dezembro", "desconto"), o pedido
 * sobe para um modelo. Assim a regra erra por falta, nunca por excesso.
 */
export const normalizar = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const conjunto = (s: string) => new Set(s.trim().split(/\s+/));

const CORTESIA = 'oi oie ola opa bom boa dia tarde noite tudo bem td por favor pfv pf pfvr obrigado obrigada obg';
const LIGACAO = 'a o as os e um uma uns de do da dos das em no na com para pra pro que se ai aqui ja ainda eu me mim meu minha meus minhas voce vc vcs voces';
const PEDIDO = 'quero queria qro gostaria preciso precisava posso pode podem poderia consigo consegue conseguem ser tem tenho como saber ver fazer to ta estou esta';
const ENVIO = conjunto('manda mandar mande mandem envia enviar envie enviem emitir emite gerar gera gere baixar imprimir pegar receber reenviar reenvia solicitar pedir');
const BOLETO = conjunto('boleto boletos bolets bolet fatura faturas');
const DEBITO = conjunto('quanto devo devendo divida dividas debito debitos valor total');
const PARCELA = conjunto('parcelar parcelamento parcelado parcela parcelas acordo dividir negociar renegociar');
const PAGO = conjunto('paguei pago pagamento pagamentos caiu confirmou confirmado consta constou');
const NEUTRAS = conjunto(`${CORTESIA} ${LIGACAO} ${PEDIDO} qual quais algum alguma pagar quitar mensalidade mensalidades
  atrasado atrasada atrasados atrasadas vencido vencida vencidos vencidas aberto pendente pendentes pendencia pendencias
  todos todas hoje ontem agora vezes conferir consultar verificar`);

interface Lida { palavras: string[]; vezes?: number }
function ler(mensagens: string[]): Lida | null {
  let t = normalizar(mensagens.join(' ')).replaceAll('[cpf informado]', ' ');
  t = t.replace(/\b(2 ?[ao]?|segunda|seg) via\b/g, ' boleto ');
  const numeros = [...t.matchAll(/\b(\d{1,2}) ?(x|vezes|parcelas)(?![a-z])/g)];
  if (numeros.length > 1) return null;
  const vezes = numeros[0] && Number(numeros[0][1]);
  if (numeros[0]) t = t.replace(numeros[0][0], ' parcelar ');
  return { palavras: t.replace(/[.,;:!?()"'-]+/g, ' ').trim().split(/\s+/).filter(Boolean), vezes };
}

const resposta = (texto: string, ...chamadas: RespostaIa['chamadas']): RespostaIa => ({ texto, chamadas, uso: { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 } });

/** Perguntas gerais, com o texto da política publicada. "Minha" e "meu" ficam de fora: aí a pergunta é sobre a pessoa. */
const GERAIS = `${CORTESIA} a o as os e de do da em no por para com que qual quais quanto quantos quantas como funciona sao tem ha cobra cobram cobrado voces`;
const PERGUNTAS: { chave: RegExp; palavras: Set<string>; texto: string }[] = [
  { chave: /\b(juros|multa)\b/, palavras: conjunto(`${GERAIS} juros multa taxa atraso atrasar atrasa atrasado quando se eu boleto mensalidade mes dia dias`),
    texto: 'Depois do vencimento, a mensalidade tem multa de 2% sobre o valor original, cobrada uma única vez, e juros de 1% ao mês, calculados por dia de atraso. Se quiser ver o valor atualizado, escreva "quanto devo".' },
  { chave: /\b(como funciona|regras?|quantas (vezes|parcelas)|entrada|minim[ao])\b.*\b(parcel|acordo)|\b(parcel|acordo).*\b(como funciona|regras?|quantas (vezes|parcelas)|entrada|minim[ao])\b/,
    palavras: conjunto(`${GERAIS} parcelamento parcelar parcela parcelas acordo regra regras vezes entrada minima minimo maximo posso pode da valor`),
    texto: 'As mensalidades em atraso podem ser parceladas em até 4x, contando a entrada. A entrada mínima é de 30% do valor atualizado e cada parcela precisa ter pelo menos R$ 100,00. Só pode haver um acordo por vez, e atrasar uma parcela cancela o acordo. Para ver uma simulação, escreva "quero parcelar".' },
  { chave: /\bcobertura\b/, palavras: conjunto(`${GERAIS} cobertura suspende suspensa perco perde perder atraso atrasar atrasado dias boleto mensalidade se eu quando volta`),
    texto: 'Atraso de mais de 30 dias suspende a cobertura do veículo. Ela volta 24 horas depois da confirmação do pagamento.' },
];
const AGRADECE = conjunto(`${CORTESIA} muito muita valeu vlw brigado brigada ok certo beleza blz so isso mesmo era tchau ate mais pela pelo ajuda atencao`);
const CHAMA_PESSOA = conjunto(`${CORTESIA} ${LIGACAO} ${PEDIDO} prefiro deixa falar conversar atendente humano pessoa gente alguem algum alguma`);

export function responderPorRegras(pendentes: string[], doAssociado: string[], s: Situacao): RespostaIa | null {
  const garantida = passagemGarantida(pendentes);
  const novas = ler(pendentes)?.palavras ?? [];
  // Desconto junto com "quanto devo" tem duas partes: o modelo atende uma, e a garantia cuida da outra.
  const temOutroPedido = SINAIS.some(([, re]) => re.test(normalizar(pendentes.join(' '))));
  const direto = garantida === 'pediu_atendente' ? novas.every((p) => CHAMA_PESSOA.has(p))
    : ['sinistro', 'comprovante', 'midia'].includes(garantida!) || !temOutroPedido;
  if (garantida && direto) {
    const resumo = { sinistro: 'Relatou batida, roubo ou acidente com o veículo.', comprovante: 'Enviou uma foto ou um PDF, provavelmente um comprovante de pagamento.', midia: 'Enviou um vídeo.',
      desconto: 'Pediu desconto ou isenção. O assistente não prometeu nada.', cancelamento: 'Quer cancelar.', contestacao: 'Contesta uma cobrança.', reclamacao: 'Reclamou e citou advogado, processo ou Procon.' }[garantida as string] ?? 'Pediu para falar com uma pessoa.';
    return resposta(garantida === 'desconto' ? 'Não posso conceder nem confirmar desconto por aqui.' : '', { nome: 'transferir_para_atendente', args: { motivo: garantida, resumo: `${resumo} Ler a última mensagem.` } });
  }
  if (garantida) return null;

  const tudo = novas.join(' ');
  if (/\b(obrigad[oa]|obg|valeu|vlw|brigad[oa])\b/.test(tudo) && novas.every((p) => AGRADECE.has(p)) && !(s.identidade === 'confirmada' && s.propostaAberta)) {
    return resposta('Por nada! Se precisar de mais alguma coisa, é só escrever aqui.');
  }
  const geral = PERGUNTAS.find((q) => q.chave.test(tudo) && novas.every((p) => q.palavras.has(p)));
  if (geral) return resposta(geral.texto);

  // Depois do código, o pedido está nas mensagens anteriores.
  const lida = ler(pendentes.length > 0 && pendentes.every((t) => t === '[código]') ? doAssociado.slice(-4) : pendentes);
  if (!lida?.palavras.length) return null;
  const { palavras, vezes } = lida;
  const ha = (c: Set<string>) => palavras.some((p) => c.has(p));
  if (!palavras.every((p) => [NEUTRAS, ENVIO, BOLETO, DEBITO, PARCELA, PAGO].some((c) => c.has(p)))) return null;

  const envia = ha(ENVIO);
  const mensalidade = palavras.some((p) => p.startsWith('mensalidade'));
  const pendencia = palavras.some((p) => p.startsWith('pendencia')) || (ha(BOLETO) && !envia && palavras.some((p) => p === 'tenho' || p === 'tem'));
  const devendo = ha(DEBITO) || pendencia;
  const boleto = envia ? ha(BOLETO) || mensalidade : (ha(BOLETO) || (mensalidade && palavras.includes('pagar'))) && !devendo;

  const chamadas: RespostaIa['chamadas'] = [];
  if (ha(PARCELA)) {
    if (ha(PAGO) || envia) return null;
    chamadas.push({ nome: 'simular_parcelamento', args: vezes ? { vezes } : {} });
  } else if (ha(PAGO)) {
    if (devendo || envia || palavras.includes('pagar')) return null;
    chamadas.push({ nome: 'consultar_pagamentos', args: {} });
  } else {
    if (devendo) chamadas.push({ nome: 'consultar_debitos', args: {} });
    if (boleto) {
      const todos = palavras.some((p) => p === 'todos' || p === 'todas');
      const vencidos = palavras.some((p) => /^(atrasad|vencid)/.test(p));
      const refs = s.identidade === 'confirmada' && todos ? (s.boletos ?? []).filter((b) => !vencidos || b.diasAtraso > 0).map((b) => b.ref) : [];
      chamadas.push({ nome: 'enviar_segunda_via', args: { boletos: refs } });
    }
  }
  if (!chamadas.length) return null;
  return s.identidade === 'confirmada' ? resposta('', ...chamadas) : resposta('', { nome: 'solicitar_identificacao', args: {} });
}

const SINAIS: [string, RegExp][] = [
  ['simular_parcelamento', /parcel|acordo|\b\d ?x\b/], ['consultar_pagamentos', /\bpaguei\b|\bja pag/],
  ['consultar_debitos', /\bquanto\b.*\b(dev|pag|esta|ta)|\bdevo\b|devendo|divida|debito/], ['enviar_segunda_via', /bole?to|\bvia\b|fatura/],
];
const DELICADO = /descont|isenc|perd[ao]|cancel|procon|advogad|process|reclam|absurd|acident|roub|furt|\bbat(i|eu|ida)|cobert|protegid/;

/** Confere a classificação do modelo local com as palavras do pedido. Se não combinam, o pedido sobe. */
export function porQueSubir(chamadas: RespostaIa['chamadas'], mensagens: string[], s: Situacao, haMelhor = false): string | null {
  const t = normalizar(mensagens.join(' '));
  if (DELICADO.test(t)) return 'assunto delicado';
  const sinais = SINAIS.filter(([, re]) => re.test(t)).map(([nome]) => nome);
  if (s.identidade !== 'confirmada') return sinais.length || t.includes('[cpf informado]') ? null : 'pedido incerto';
  // O pedido que já tinha subido por dúvida não volta para cá só porque a pessoa se identificou.
  if (haMelhor && !sinais.length) return 'pedido incerto';
  const falta = sinais.find((n) => !chamadas.some((c) => c.nome === n));
  if (falta) return 'não cobriu o pedido inteiro';
  const digitos = new Set(t.replaceAll('.', '').match(/\d+/g) ?? []);
  for (const c of chamadas) {
    const a = (c.args ?? {}) as Record<string, unknown>;
    // O modelo pequeno copia a entrada que acabou de aparecer na tela. Sem ela, vale a mínima, que a pessoa ainda confirma.
    if (sinais.includes(c.nome) && typeof a.entrada_reais === 'number' && !digitos.has(String(Math.trunc(a.entrada_reais)))) delete a.entrada_reais;
    for (const n of [a.vezes, a.entrada_reais]) if (typeof n === 'number' && !digitos.has(String(Math.trunc(n)))) return 'número que a pessoa não disse';
  }
  return null;
}
