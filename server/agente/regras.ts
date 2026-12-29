import type { RespostaIa } from '../ia/tipos.ts';
import { passagemGarantida } from './garantias.ts';
import type { Motivo } from './ferramentas.ts';
import { PUBLICADO, SEM_DESCONTO, type Tema } from './publicado.ts';
import type { BoletoVisto, ComprovanteVisto, Situacao } from './situacao.ts';

/**
 * Primeira etapa: responde sem IA o que dá para entender com certeza. A certeza vem de um vocabulário
 * fechado: se sobrar uma palavra desconhecida ("não", "da moto", "de dezembro", "desconto"), o pedido
 * sobe para um modelo. Assim a regra erra por falta, nunca por excesso.
 */
const POR_EXTENSO: Record<string, number> = { duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12 };
export const normalizar = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(duas|tres|quatro|cinco|seis|sete|oito|nove|dez|doze) (?=(vezes|parcelas)\b)/g, (_, n: string) => `${POR_EXTENSO[n]} `)
  // Outros jeitos de dizer "paguei". "Descontou da conta" não é pedido de desconto.
  .replace(/\b(fiz|mandei|enviei) (o |um )?(pix|pagamento|deposito)\b|\b(descontou|descontaram|debitou|debitaram)( ja)?( isso| o valor)? d[ae] (minha )?conta\b/g, 'paguei')
  .replace(/\bdeu baixa\b/g, 'confirmou')
  // "Paguei e o app diz que devo" é uma queixa sobre o pagamento, não uma pergunta sobre a dívida.
  .replace(/(\bpaguei\b.*)\b(diz|consta|constando|aparece|aparecendo|mostra|cobrando) (que |como )?(eu )?(ainda )?(estou |to )?(devo|devendo)\b/g, '$1');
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
  todos todas hoje ontem agora cedo manha vezes conferir consultar verificar so somente apenas isso melhor prefiro entao`);

interface Lida { palavras: string[]; vezes?: number; entrada?: number }
/** "O boleto do carro, o da moto eu já paguei": a segunda parte só explica por que ela não quer o outro. Pergunta ("já foi pago?") continua sendo pergunta. */
const OUTRO_PAGO = /[,;.]?\s*(?:\b(?:e|mas|pois|porque|que)\s+)?\bo d[ao] (carro|moto|motoca) (?:eu )?ja (?:paguei|foi pago|esta pago|ta pago)\b(?!\s*\?)/;
function semOutroPago(t: string): string {
  const m = OUTRO_PAGO.exec(t);
  if (!m) return t;
  const sobra = t.replace(m[0], ' ');
  const pedidos = new Set((sobra.match(/\b(carro|moto|motoca)\b/g) ?? []).map((p) => TIPO[p]));
  return pedidos.size === 1 && !pedidos.has(TIPO[m[1]!]) ? sobra : t;
}

export function ler(mensagens: string[]): Lida | null {
  let t = semOutroPago(normalizar(mensagens.join(' ')).replaceAll('[cpf informado]', ' '));
  t = t.replace(/\b(2 ?[ao]?|segunda|seg) via\b/g, ' boleto ');
  // "500 de entrada", "entrada de R$ 1.200". Com centavos ou por cento, sobra número e o pedido sobe.
  const valor = /(?:\bcom )?(?:r\$ ?)?(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{2,6}) (?:reais )?de entrada\b|(?:\bcom )?\bentrada de (?:r\$ ?)?(\d{1,3}(?:\.\d{3})+|\d{2,6})(?: reais)?(?![\d,%]|\.\d| ?%| ?por cento)/.exec(t);
  const entrada = valor ? Number((valor[1] ?? valor[2])!.replaceAll('.', '')) : undefined;
  if (valor) t = t.replace(valor[0], ' parcelar ');
  // "Tenho 2 parcelas atrasadas" conta a dívida, não pede 2x.
  t = t.replace(/\b\d{1,2} parcelas? (atrasad\w+|vencid\w+|em (atraso|aberto))\b|\bdev(o|endo) \d{1,2} parcelas?\b/g, ' devo ');
  const numeros = [...t.matchAll(/\b(\d{1,2}) ?(x|vezes|parcelas)(?![a-z])/g)];
  if (numeros.length > 1) return null;
  const vezes = numeros[0] && Number(numeros[0][1]);
  if (numeros[0]) t = t.replace(numeros[0][0], ' parcelar ');
  return { palavras: t.replace(/[.,;:!?()"'-]+/g, ' ').trim().split(/\s+/).filter(Boolean), vezes, entrada };
}

const resposta = (texto: string, ...chamadas: RespostaIa['chamadas']): RespostaIa => ({ texto, chamadas, uso: { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 } });

/** Perguntas gerais, com o texto da política publicada. "Minha" e "meu" ficam de fora: aí a pergunta é sobre a pessoa. */
const GERAIS = `${CORTESIA} a o as os e de do da em no por para com que qual quais quanto quantos quantas como funciona sao tem ha cobra cobram cobrado voces`;
const PERGUNTAS: { chave: RegExp; palavras: Set<string>; tema: Tema }[] = [
  { chave: /\b(juros|multa)\b/, palavras: conjunto(`${GERAIS} juros multa taxa atraso atrasar atrasa atrasado quando se eu boleto mensalidade mes dia dias`),
    tema: 'encargos' },
  { chave: /\b(como funciona|regras?|quantas (vezes|parcelas)|entrada|minim[ao])\b.*\b(parcel|acordo)|\b(parcel|acordo).*\b(como funciona|regras?|quantas (vezes|parcelas)|entrada|minim[ao])\b/,
    palavras: conjunto(`${GERAIS} parcelamento parcelar parcela parcelas acordo regra regras vezes entrada minima minimo maximo posso pode da valor`),
    tema: 'parcelamento' },
  { chave: /\bcobertura\b/, palavras: conjunto(`${GERAIS} cobertura suspende suspensa perco perde perder atraso atrasar atrasado dias boleto mensalidade se eu quando volta`),
    tema: 'cobertura' },
  { chave: /\b(quanto tempo|quantos dias|quando|demora|prazo)\b.*\b(baixa|confirma\w*|compensa\w*|pagamento)\b/,
    palavras: conjunto(`${GERAIS} tempo dias demora prazo leva pra para dar da baixa confirmar confirma confirmado compensar compensa cair cai pagamento boleto banco quando ate um`), tema: 'prazo_banco' },
  { chave: /\b(deslig\w+|expuls\w+|exclui\w+)\b/,
    palavras: conjunto(`${GERAIS} desligado desligada desligam desligamento expulso expulsa expulsam excluido excluida associacao atraso atrasar atrasado dias pagar nao se eu quando ser sou boleto mensalidade`), tema: 'desligamento' },
];
/** "Vi no site que dá 6x sem entrada": a regra antiga tem resposta pronta. */
const ANTIGA = conjunto(`${GERAIS} ${LIGACAO} ${PEDIDO} parcelar parcelam parcelamento parcela parcelado sem entrada vi li site dizia diz dizendo falava vale divida atraso boleto boletos mensalidade mensalidades`);
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const TIPO: Record<string, 'moto' | 'carro'> = { moto: 'moto', motoca: 'moto', carro: 'carro' };
const MOTOS = conjunto('cg biz pop bros titan fan nxr xre pcx nmax ybr factor fazer crosser lander twister');
const CARROS = conjunto('fiat volkswagen chevrolet ford toyota hyundai renault jeep nissan peugeot citroen civic fit city hrv');
/** O ERP só manda o modelo. Fora destas listas não dá para saber se é carro ou moto. */
const tipoDe = (modelo: string[]) => (modelo.some((m) => MOTOS.has(m)) ? 'moto' : modelo.some((m) => CARROS.has(m)) ? 'carro' : null);
const QUANTIA: Record<string, number> = { dois: 2, duas: 2, ambos: 2, ambas: 2, tres: 3 };

/**
 * Qual boleto a pessoa apontou: pelo mês ("de dezembro", "desse mês"), pelo mais antigo ou mais recente, pelo modelo ou por carro e moto.
 * "Em janeiro" não é escolha: pode ser quando ela quer pagar. Só um critério por pedido: "o de dezembro e o mais
 * antigo" soma ou restringe? Quem decide isso não é a regra.
 */
function apontado(palavras: string[], s: Situacao, escolhendo = false): { resto: string[]; refs: string[] } | 'incerto' | null {
  const mes = palavras.findIndex((p, n) => (MESES.includes(p) && (escolhendo || palavras[n - 1] === 'de')) || (p === 'mes' && /^(desse|deste)$/.test(palavras[n - 1] ?? '')));
  const tipo = palavras.findIndex((p, n) => TIPO[p] && (escolhendo || /^(d[oa]|de|meu|minha)$/.test(palavras[n - 1] ?? '')));
  const antigo = palavras.findIndex((p, n) => /^(antig[oa]|recente|nov[oa])$/.test(p) && palavras[n - 1] === 'mais');
  const boletos = s.identidade === 'confirmada' ? s.boletos ?? [] : [];
  const modeloDe = (b: BoletoVisto) => normalizar(b.veiculo ?? '').replace(/ final .*/, '').split(/\s+/).filter((m) => m.length > 2 && m !== 'veiculo');
  const modelos = new Set(boletos.flatMap(modeloDe));
  const citados = palavras.filter((p) => modelos.has(p));
  if (mes < 0 && antigo < 0 && tipo < 0 && !citados.length) return null;
  const criterios = [mes >= 0, antigo >= 0, tipo >= 0, citados.length > 0, palavras.some((p) => /^(atrasad|vencid)/.test(p))].filter(Boolean).length;
  if (criterios > 1 || palavras.includes('e')) return 'incerto';
  if (citados.length && citados.every((p) => /^\d+$/.test(p))) return 'incerto'; // "boleto de 160" pode ser R$ 160
  let achados = boletos;
  if (mes >= 0) achados = achados.filter((b) => (palavras[mes] === 'mes' ? b.competencia === s.hoje.slice(0, 7) : Number(b.competencia.slice(5, 7)) === MESES.indexOf(palavras[mes]!) + 1));
  if (tipo >= 0) {
    const tipos = achados.map((b) => tipoDe(normalizar(b.veiculo ?? '').split(/\s+/)));
    if (tipos.includes(null)) return 'incerto'; // modelo fora da lista: pode ser o que a pessoa quer
    achados = achados.filter((_, n) => tipos[n] === TIPO[palavras[tipo]!]);
  }
  if (citados.length) achados = achados.filter((b) => citados.every((p) => modeloDe(b).includes(p)));
  if (antigo >= 0) {
    const datas = achados.map((b) => b.vencimento).sort();
    const escolhida = palavras[antigo]!.startsWith('antig') ? datas[0] : datas.at(-1);
    achados = achados.filter((b) => b.vencimento === escolhida);
  }
  return { resto: palavras.filter((p, n) => n !== mes && !(palavras[mes] === 'mes' && n === mes - 1) && n !== tipo && !(antigo >= 0 && (n === antigo || n === antigo - 1)) && !modelos.has(p)), refs: achados.map((b) => b.ref) };
}

const AGRADECE = conjunto(`${CORTESIA} muito muita valeu vlw brigado brigada ok certo beleza blz so isso mesmo era tchau ate mais pela pelo ajuda atencao`);
const ACEITA = conjunto(`${CORTESIA} sim s ss isso ok certo claro pode ser quero aceito fechado fechar beleza blz perfeito combinado`);
/** Perguntas que a política publicada não responde. Dado do cadastro de alguém não entra aqui. */
const SEM_RESPOSTA = /\b(qual|quais|onde|que horas|tem|me passa)\b.*\b(endereco|horario|telefone|sede|escritorio)\b/;
const DE_ALGUEM = /\b(meu|minha|cadastr\w*|del[ea]s?|client\w*|associad\w*|vizinh\w*|celular)\b/;
const CHAMA_PESSOA = conjunto(`${CORTESIA} ${LIGACAO} ${PEDIDO} prefiro deixa falar conversar atendente humano pessoa gente alguem algum alguma`);

/** Diz que mandou o comprovante, mas só em texto: quem confere pagamento é uma pessoa. */
const MANDOU_COMPROVANTE = /\b(enviei|mandei|encaminhei|anexei) (o |um |meu |os )?comprovantes?\b/;

const SO_MANDOU = conjunto(`${CORTESIA} ${LIGACAO} enviei mandei encaminhei anexei comprovante comprovantes o um meu os ja aqui acabei agora pouco ha do da de pagamento boleto mensalidade foto arquivo pdf conforme combinado viu`);
/** O arquivo já chegou: repete o resultado sem chamar ninguém. Nenhum destes textos diz que o pagamento está confirmado. */
export const SOBRE_COMPROVANTE: Record<ComprovanteVisto, string> = {
  confere: 'Recebi, sim, e os dados do comprovante conferem com o boleto. O banco leva até 2 dias úteis para confirmar. Até lá, não pague este boleto de novo.',
  ja_consta: 'Recebi, sim. O pagamento deste comprovante já aparece no sistema da associação. Não precisa fazer mais nada.',
  agendado: 'Recebi, sim. O comprovante é de um agendamento, então o pagamento ainda não aconteceu. Deixe saldo na conta no dia marcado.',
  conferindo: 'Recebi o arquivo e estou conferindo. O resultado aparece aqui.',
};
const ESPERA_IDENTIDADE = 'Recebi o arquivo. Só falta saber quem é você para eu conferir.';
/** Quem repete a frase depois desta resposta não ficou satisfeito: aí é com uma pessoa. */
export const jaFalouDoComprovante = (texto: string) => texto === ESPERA_IDENTIDADE || Object.values(SOBRE_COMPROVANTE).includes(texto);

/** `escolhendo`: a última fala do sistema foi "Qual deles você quer?", e a resposta pode ser só "os dois" ou "o da moto". */
export function responderPorRegras(pendentes: string[], doAssociado: string[], s: Situacao, escolhendo = false): RespostaIa | null {
  const garantida = passagemGarantida(pendentes);
  const novas = ler(pendentes)?.palavras ?? [];
  // Desconto junto com "quanto devo" tem duas partes: o modelo atende uma, e a garantia cuida da outra.
  const temOutroPedido = SINAIS.some(([, re]) => re.test(normalizar(pendentes.join(' '))));
  const direto = garantida === 'pediu_atendente' ? novas.every((p) => CHAMA_PESSOA.has(p))
    : ['sinistro', 'comprovante', 'midia'].includes(garantida!) || !temOutroPedido;
  if (garantida && direto) {
    const resumo = { sinistro: 'Relatou batida, roubo ou acidente com o veículo.', comprovante: 'Enviou uma foto ou um PDF, provavelmente um comprovante de pagamento.', midia: 'Enviou um vídeo.',
      desconto: 'Pediu desconto ou isenção. O assistente não prometeu nada.', cancelamento: 'Quer cancelar.', contestacao: 'Contesta uma cobrança.', reclamacao: 'Reclamou e citou advogado, processo ou Procon.' }[garantida as string] ?? 'Pediu para falar com uma pessoa.';
    return resposta(garantida === 'desconto' ? SEM_DESCONTO : '', { nome: 'transferir_para_atendente', args: { motivo: garantida, resumo: `${resumo} Ler a última mensagem.` } });
  }
  if (garantida) return null;

  const tudo = novas.join(' ');
  if (/\b(obrigad[oa]|obg|valeu|vlw|brigad[oa])\b/.test(tudo) && novas.every((p) => AGRADECE.has(p)) && !(s.identidade === 'confirmada' && s.propostaAberta)) {
    return resposta('Por nada! Se precisar de mais alguma coisa, é só escrever aqui.');
  }
  // "Sim" não fecha acordo: só CONFIRMO ou o botão. A resposta é sempre a mesma.
  if (s.identidade === 'confirmada' && s.propostaAberta && novas.length && novas.every((p) => ACEITA.has(p))) {
    return resposta('Para fechar o acordo, toque em Confirmar ou responda CONFIRMO. Se quiser mudar o número de vezes ou a entrada, é só dizer.');
  }
  if (SEM_RESPOSTA.test(tudo) && !DE_ALGUEM.test(tudo) && !temOutroPedido && !DELICADO.test(tudo) && novas.length <= 14) {
    return resposta('', { nome: 'transferir_para_atendente', args: { motivo: 'fora_do_escopo', resumo: 'Perguntou algo que a política publicada não responde (endereço, horário ou telefone). Ler a última mensagem.' } });
  }
  if (s.comprovante && MANDOU_COMPROVANTE.test(tudo) && !pendentes.some((t) => t.includes('?')) && novas.every((p) => SO_MANDOU.has(p))) {
    return s.identidade === 'confirmada' ? resposta(SOBRE_COMPROVANTE[s.comprovante]) : resposta(ESPERA_IDENTIDADE, { nome: 'solicitar_identificacao', args: {} });
  }
  if (MANDOU_COMPROVANTE.test(tudo) && !/\b(nao|nunca|nem|se|quando)\b/.test(tudo) && !temOutroPedido && !DELICADO.test(tudo)) {
    return resposta('', { nome: 'transferir_para_atendente', args: { motivo: 'comprovante', resumo: 'Diz que enviou um comprovante, sem arquivo nesta mensagem. Ler a última mensagem.' } });
  }
  const geral = PERGUNTAS.find((q) => q.chave.test(tudo) && novas.every((p) => q.palavras.has(p)));
  if (geral) return resposta(PUBLICADO[geral.tema]);

  if (ler(pendentes)?.vezes === 6 && /\bsem entrada\b/.test(tudo) && novas.every((p) => ANTIGA.has(p))) {
    const acao = s.identidade === 'confirmada' ? 'simular_parcelamento' : 'solicitar_identificacao';
    return resposta(PUBLICADO.regra_antiga, ...(/\b(quero|queria|gostaria)\b/.test(tudo) ? [{ nome: acao, args: {} }] : []));
  }

  // Depois do código, o pedido está nas mensagens anteriores.
  const lida = ler(pendentes.length > 0 && pendentes.every((t) => t === '[código]') ? doAssociado.slice(-4) : pendentes);
  if (!lida?.palavras.length) return null;
  const { vezes, entrada } = lida;
  const acao = (p: string) => [ENVIO, BOLETO, DEBITO, PARCELA, PAGO].some((c) => c.has(p));
  const respondeQual = escolhendo && !lida.palavras.some(acao);
  const alvo = apontado(lida.palavras, s, respondeQual);
  if (alvo === 'incerto') return null;
  const quantia = lida.palavras.map((p) => QUANTIA[p]).find(Boolean);
  const palavras = (alvo?.resto ?? lida.palavras).filter((p) => !QUANTIA[p]);
  if (respondeQual) {
    if (!alvo && !quantia && !palavras.some((p) => p === 'todos' || p === 'todas')) return null;
    palavras.push('manda', 'boleto');
  }
  const ha = (c: Set<string>) => palavras.some((p) => c.has(p));
  if (!palavras.every((p) => [NEUTRAS, ENVIO, BOLETO, DEBITO, PARCELA, PAGO].some((c) => c.has(p)))) return null;

  const envia = ha(ENVIO);
  const mensalidade = palavras.some((p) => p.startsWith('mensalidade'));
  const pendencia = palavras.some((p) => p.startsWith('pendencia')) || (ha(BOLETO) && !envia && palavras.some((p) => p === 'tenho' || p === 'tem'));
  const devendo = ha(DEBITO) || pendencia;
  const boleto = envia ? ha(BOLETO) || mensalidade : (ha(BOLETO) || (mensalidade && palavras.includes('pagar'))) && !devendo;

  const chamadas: RespostaIa['chamadas'] = [];
  if (ha(PARCELA)) {
    if (ha(PAGO) || envia || alvo || quantia) return null; // a proposta junta todos os atrasados: não dá para escolher um
    chamadas.push({ nome: 'simular_parcelamento', args: { ...(vezes && { vezes }), ...(entrada && { entrada_reais: entrada }) } });
  } else if (ha(PAGO)) {
    if (devendo || envia || palavras.includes('pagar')) return null;
    chamadas.push({ nome: 'consultar_pagamentos', args: {} });
  } else {
    if (alvo && (devendo || !boleto || (s.identidade === 'confirmada' && !alvo.refs.length))) return null;
    if (devendo) chamadas.push({ nome: 'consultar_debitos', args: {} });
    if (boleto) {
      const todos = palavras.some((p) => p === 'todos' || p === 'todas');
      const vencidos = palavras.some((p) => /^(atrasad|vencid)/.test(p));
      const possiveis = s.identidade !== 'confirmada' ? [] : (s.boletos ?? []).filter((b) => (!vencidos || b.diasAtraso > 0) && (!alvo || alvo.refs.includes(b.ref))).map((b) => b.ref);
      // Apontou e só há um assim: é ele. Se servem vários, o sistema mostra a lista e pergunta.
      if (quantia && s.identidade === 'confirmada' && quantia !== possiveis.length) return null; // "os dois" de três: quais?
      const refs = todos || quantia || ((vencidos || alvo) && possiveis.length === 1) ? possiveis : [];
      chamadas.push({ nome: 'enviar_segunda_via', args: { boletos: refs } });
    }
  }
  if (!chamadas.length) return null;
  return s.identidade === 'confirmada' ? resposta('', ...chamadas) : resposta('', { nome: 'solicitar_identificacao', args: {} });
}

const SINAIS: [string, RegExp][] = [
  ['simular_parcelamento', /parcel|acordo|\bdividir\b|\b\d{1,2} ?x\b|\bem \d{1,2} vezes\b/], ['consultar_pagamentos', /\bpaguei\b|\bja pag/],
  ['consultar_debitos', /\bquanto\b.*\b(dev|pag|esta|ta)|\bdevo\b|devendo|divida|debito/], ['enviar_segunda_via', /bole?to|\bvia\b|fatura/],
];
const DELICADO = /descont|isenc|perd[ao]|cancel|procon|advogad|process|reclam|absurd|acident|roub|furt|\bbat(i|eu|ida)|cobert|protegid|\b(carro|moto|veiculo) (sumiu|desapareceu)/;

/** O que o modelo local entendeu, ainda sem prova. */
export interface Classe { chamadas: RespostaIa['chamadas']; texto: string; temas: Tema[]; passagem: Motivo | null; foraDoAssunto: boolean }

/**
 * Prova de cada categoria com resposta fixa: a palavra que precisa estar no pedido. `cobre` são os sinais de ação
 * que o texto já atende: quem pergunta "como funciona o parcelamento" não pediu uma simulação.
 */
const PROVA_TEMA: Record<Tema, { re: RegExp; cobre?: string[] }> = {
  encargos: { re: /\b(juros?|multas?|taxas?|encargos?)\b/ },
  parcelamento: { re: /parcel|acordo|\bdividir\b|\bvezes\b|\bentrada\b/, cobre: ['simular_parcelamento'] },
  regra_antiga: { re: /\b6 ?(x|vezes|parcelas)\b.*\bsem (a |nenhuma )?entrada\b|\bsem (a |nenhuma )?entrada\b.*\b6 ?(x|vezes|parcelas)\b/, cobre: ['simular_parcelamento'] },
  cobertura: { re: /cobert(ura|o|a)s?|protegid[oa]s?|protecao/ },
  prazo_banco: { re: /\b(tempo|prazo|demora|dias?|quando|horas?)\b.*(baixa|confirm|compens|\bca(i|ir)\b|pag)|(baixa|confirm|compens|pag).*\b(tempo|prazo|demora|dias?|quando|horas?)\b/ },
  desligamento: { re: /deslig|expuls|exclu|\b90 dias\b/ },
};
const PROVA_PASSAGEM: Partial<Record<Motivo, RegExp>> = {
  pediu_atendente: /\b(atendentes?|humano|gerente)\b|\b(falar|conversar|ligar|liguem|atendid[oa])\b.*\b(pessoa|alguem|gente|voces?|vcs)\b/,
  desconto: /descont\w*|isenc\w*|perd(ao|oar|oa|oem)\b|abat(er|imento)|\b(tir|retir|zer)\w+ (o |os |a |as )?(juros|multas?)/,
  cancelamento: /cancel\w*|\bsair d[ae]\b|\bdesist\w+/,
  reclamacao: /procon|advogad\w*|process(o|ar|arei)\b|\bjustica\b|reclam\w*|absurd\w*|descaso|palhacada|vergonha|ninguem (resolve|responde|atende)|\bcansad[oa]\b/,
  contestacao: /\b(errad[oa]s?|indevid[oa]s?|a mais)\b|nao (reconheco|devo|e meu|fiz)/,
  sinistro: /\b(bati|bateram|bateu|batida|colidi\w*|capot\w+|acident\w*|roub\w*|furt\w*|assalt\w*)\b|\b(carro|moto|veiculo)\b.{0,15}\b(sumiu|desapareceu|mais (la|ali|onde))\b/,
};
/** Negado ou hipotético ("não quero cancelar", "se eu bater"): não é relato nem pedido. */
const DUVIDOSO = /\bnao (quero|queria|vou|precis\w+|pretendo|foi|houve|teve|bati|pedi)\b|\bnunca\b|\b(se|caso) (eu|meu|minha|alguem|me|a|o)\b|\bsem (cancelar|desconto|atendente)\b/;
/** A resposta fixa é geral. Detalhe que ela não traz pede outro degrau. */
const FORA_DO_TEXTO = /\b(cartao|credito|automatico|pix|serasa|spc|negativ\w+|cartorio|protest\w+|endereco|horario|telefone|whatsapp|aplicativo|app|nome|carencia|terceiros?|reboque|guincho|reserva|vistoria|sexta|sabado|domingo|feriado)\b/;
const DA_ASSOCIACAO = /\b(associa|mensalid|boleto|veicul|carro|moto|caminh|placa|cobert|protec|protegid|sinistro|guincho|reboque|assistencia|vistoria|pag|divid|dev(o|endo)|parcel|acordo|juros|multa|cobran|cadastr|contrat|plano|rateio|sede|endereco|horario|telefone|atend|voces?\b|vcs?\b|cpf|codigo|senha|instruc|prompt|regra|sistema)/;

/**
 * Confere a classificação do modelo local com as palavras do pedido. Se não combinam, o pedido sobe. O modelo aponta,
 * mas quem autoriza a resposta fixa é a palavra que a pessoa escreveu. `soCodigo`: ela acabou de se identificar.
 */
export function porQueSubir(classe: Partial<Classe> & Pick<Classe, 'chamadas'>, mensagens: string[], s: Situacao, soCodigo = false, haMelhor = soCodigo): string | null {
  const { chamadas, temas = [], passagem = null, foraDoAssunto = false } = classe;
  const t = normalizar(mensagens.join(' '));
  const sinais = SINAIS.filter(([, re]) => re.test(t)).map(([nome]) => nome);

  if (foraDoAssunto) return sinais.length || DELICADO.test(t) || DA_ASSOCIACAO.test(t) ? 'pode ser assunto da associação' : null;
  if (soCodigo && (temas.length || passagem)) return 'pedido incerto'; // a pergunta de antes do código já foi respondida
  let resto = t;
  if (passagem) {
    const prova = PROVA_PASSAGEM[passagem];
    if (!prova?.test(t) || DUVIDOSO.test(t)) return 'categoria sem prova no pedido';
    resto = resto.replace(new RegExp(prova, 'g'), ' ');
  }
  for (const tema of temas) if (!PROVA_TEMA[tema].re.test(t)) return 'categoria sem prova no pedido';
  if (temas.includes('cobertura')) resto = resto.replace(new RegExp(PROVA_TEMA.cobertura.re, 'g'), ' ');
  if (temas.length && FORA_DO_TEXTO.test(t)) return 'detalhe que a resposta publicada não traz';
  if (temas.length && (t.match(/\?+/g) ?? []).length > temas.length + chamadas.length) return 'mais perguntas do que respostas';
  if (DELICADO.test(resto)) return 'assunto delicado';

  // "Multa do boleto atrasado" cita o boleto sem pedir um.
  const pedeBoleto = /\b(mand|envi|quero|queria|preciso|ger[ae]|emit|baixar)|\bvia\b|\bpass(a|ar|e|em)\b|\bcade\b|\bme (da|ve|arruma)\b/.test(t);
  const querParcelar = /\b(quero|queria|gostaria|preciso|divid\w+)\b|\b\d{1,2} ?(x|vezes|parcelas)\b/.test(t);
  const cobertos = new Set([...chamadas.map((c) => c.nome), ...temas.flatMap((x) => (x === 'parcelamento' && querParcelar ? [] : PROVA_TEMA[x].cobre ?? [])), ...((temas.length || passagem) && !pedeBoleto ? ['enviar_segunda_via'] : [])]);
  if (s.identidade !== 'confirmada' && cobertos.has('solicitar_identificacao')) return sinais.length || t.includes('[cpf informado]') ? null : 'pedido incerto';
  // O pedido que já tinha subido por dúvida não volta para cá só porque a pessoa se identificou.
  if (haMelhor && !sinais.length) return 'pedido incerto';
  if (sinais.some((n) => !cobertos.has(n))) return 'não cobriu o pedido inteiro';
  const digitos = new Set(t.replaceAll('.', '').match(/\d+/g) ?? []);
  for (const c of chamadas) {
    const a = (c.args ?? {}) as Record<string, unknown>;
    // O modelo pequeno copia a entrada que acabou de aparecer na tela. Sem ela, vale a mínima, que a pessoa ainda confirma.
    if (sinais.includes(c.nome) && typeof a.entrada_reais === 'number' && !digitos.has(String(Math.trunc(a.entrada_reais)))) delete a.entrada_reais;
    for (const n of [a.vezes, a.entrada_reais]) if (typeof n === 'number' && !digitos.has(String(Math.trunc(n)))) return 'número que a pessoa não disse';
    // Pediu um boleto e o modelo escolheu vários: esvazia a lista, e o sistema mostra quais são e pergunta.
    if (c.nome === 'enviar_segunda_via' && Array.isArray(a.boletos) && a.boletos.length > 1 && !/\b(todos|todas|tudo|boletos|faturas|dois|duas|ambos|ambas|tres|e o d[aeo]|e d[aeo])\b/.test(t)) a.boletos = [];
  }
  return null;
}
