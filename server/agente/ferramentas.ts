import { z } from 'zod';
import type { ValorAtualizado } from '../erp/cliente.ts';
import type { Ferramenta } from '../ia/tipos.ts';
import { competenciaBr, dataBr } from '../dominio/datas.ts';
import { formatar, paraCentavos } from '../dominio/dinheiro.ts';
import { DIAS_DESLIGAMENTO, montarPlano, planosPossiveis, politicaVigente, type Plano } from '../dominio/parcelamento.ts';
import type { Acesso } from '../seguranca/portao.ts';
import type { Cartao } from './cartoes.ts';
import type { BoletoVisto, Situacao } from './situacao.ts';

export const MOTIVOS = ['pediu_atendente', 'comprovante', 'sinistro', 'desconto', 'cancelamento', 'reclamacao',
  'contestacao', 'fora_do_escopo', 'falha_tecnica', 'acordo_incerto', 'midia', 'acordo_entrada'] as const;
export type Motivo = (typeof MOTIVOS)[number];

export interface Fala { texto: string; cartao?: Cartao }
export interface NovaProposta { id: string; associadoId: string; boletos: string[]; plano: Plano; expiraEm: Date }

/** Ferramentas não gravam nada: devolvem o que mostrar e o que gravar. O processador decide se publica. */
export interface Resultado { falas: Fala[]; passar?: { motivo: Motivo; resumo: string }; proposta?: NovaProposta; falhou?: boolean }

export interface Contexto {
  situacao: Situacao;
  /** Único caminho até o ERP, preso ao titular desta conversa. */
  acesso: Acesso;
  novoId(): string;
}

const objeto = (properties: Record<string, unknown>, required: string[] = []): Ferramenta['parametros'] =>
  ({ type: 'object', properties, required, additionalProperties: false });
const refs = { type: 'array', items: { type: 'string' }, description: 'Referências dos boletos em <situacao>, ex.: ["B1"]. Vazio se não deu para saber quais.' };

const TRANSFERIR: Ferramenta = {
  nome: 'transferir_para_atendente',
  descricao: 'Passa a conversa para um atendente humano. O sistema avisa o associado; escreva só o que ajuda além disso.',
  parametros: objeto({
    motivo: { type: 'string', enum: MOTIVOS.slice(0, 8) },
    resumo: { type: 'string', description: 'Uma ou duas frases para o atendente: o que a pessoa quer e o que já foi feito.' },
  }, ['motivo', 'resumo']),
};
const SEM_IDENTIDADE: Ferramenta[] = [
  { nome: 'solicitar_identificacao', descricao: 'Pede o CPF para confirmar a identidade. Necessária antes de qualquer dado de boleto, dívida ou pagamento.', parametros: objeto({}) },
  TRANSFERIR,
];
const COM_IDENTIDADE: Ferramenta[] = [
  { nome: 'consultar_debitos', descricao: 'Mostra os boletos em aberto com multa, juros e total de hoje.', parametros: objeto({}) },
  { nome: 'enviar_segunda_via', descricao: 'Gera e mostra a 2ª via (linha digitável e PDF).', parametros: objeto({ boletos: refs }, ['boletos']) },
  { nome: 'simular_parcelamento', descricao: 'Calcula o parcelamento e mostra uma proposta para o associado confirmar na tela. Não fecha acordo.',
    parametros: objeto({
      vezes: { type: 'integer', description: 'Número de vezes pedido, contando a entrada. Omita se a pessoa não disse.' },
      entrada_reais: { type: 'number', description: 'Só se a pessoa disse quanto quer dar de entrada.' },
    }) },
  { nome: 'consultar_pagamentos', descricao: 'Mostra os últimos pagamentos confirmados pelo banco e o que segue em aberto.', parametros: objeto({}) },
  TRANSFERIR,
];

/** O modelo nem fica sabendo das ferramentas de dado pessoal antes da identidade. `executar` confere de novo. */
export const ferramentasPara = (s: Situacao): Ferramenta[] => (s.identidade === 'confirmada' ? COM_IDENTIDADE : SEM_IDENTIDADE);

const FORA_DO_AR: Resultado = { falhou: true, falas: [{ texto: 'O sistema da associação não está respondendo agora, então não consigo consultar seus boletos. Tente de novo em alguns minutos ou, se preferir, escreva "atendente" que eu passo para uma pessoa.' }] };
export const PEDIR_CPF = 'Para sua segurança, preciso confirmar que é você. Me diga o CPF do titular. Se precisar, mando um código para o celular do cadastro. Não precisa de senha.';
export const PEDIR_CODIGO = 'Para continuar, digite aqui o código de 6 números enviado ao celular do cadastro. Se não chegou, mande o CPF de novo que eu reenvio.';

const nomeDe = (b: BoletoVisto) => `${competenciaBr(b.competencia)} (${b.veiculo})`;

async function valores(ctx: Contexto, bs: BoletoVisto[]): Promise<(ValorAtualizado | null)[]> {
  return Promise.all(bs.map((b) => ctx.acesso.valor(b.id).catch(() => null)));
}

async function consultarDebitos(ctx: Contexto, boletos: BoletoVisto[]): Promise<Resultado> {
  if (!boletos.length) return { falas: [{ texto: 'Você não tem nenhum boleto em aberto.' }] };
  const vs = await valores(ctx, boletos);
  const completo = vs.every((v) => v !== null);
  const total = completo ? vs.reduce((s, v) => s + v!.total, 0) : null;
  const atrasados = boletos.filter((b) => b.diasAtraso > 0).length;
  const texto = completo
    ? `Você tem ${boletos.length} ${boletos.length === 1 ? 'boleto' : 'boletos'} em aberto${atrasados ? `, ${atrasados} em atraso` : ''}. O total hoje é ${formatar(total!)}, já com multa e juros.`
    : 'Estes são seus boletos em aberto. O sistema não conseguiu atualizar os juros de todos agora, então alguns aparecem só com o valor original.';
  return { falhou: !completo, falas: [{ texto, cartao: { tipo: 'debitos', total, itens: boletos.map((b, i) => ({
    competencia: b.competencia, veiculo: b.veiculo, vencimento: b.vencimento, diasAtraso: b.diasAtraso, original: b.valorOriginal,
    multa: vs[i]?.multa ?? null, juros: vs[i]?.juros ?? null, total: vs[i]?.total ?? null })) } }] };
}

/** O valor fica nos 10 últimos dígitos da linha digitável: mostramos o que será cobrado de verdade. */
export function valorDaLinha(linha: string): number | null {
  const d = linha.replace(/\D/g, '');
  const v = d.length === 47 ? Number(d.slice(-10)) : 0;
  return v > 0 ? v : null;
}

async function enviarSegundaVia(ctx: Contexto, boletos: BoletoVisto[], pedidos: string[]): Promise<Resultado> {
  if (!boletos.length) return { falas: [{ texto: 'Você não tem nenhum boleto em aberto, então não há 2ª via para gerar.' }] };
  let escolhidos = boletos.filter((b) => pedidos.includes(b.ref));
  if (!escolhidos.length && boletos.length === 1) escolhidos = boletos;
  if (!escolhidos.length) {
    return { falas: [{ texto: `Você tem ${boletos.length} boletos em aberto: ${boletos.map(nomeDe).join('; ')}. Qual deles você quer? Se quiser, mando todos.` }] };
  }
  const vias = await Promise.all(escolhidos.map((b) => ctx.acesso.segundaVia(b.id).catch(() => null)));
  const falas: Fala[] = [];
  escolhidos.forEach((b, i) => {
    const s = vias[i];
    if (!s) return;
    falas.push({ texto: `Aqui está a 2ª via de ${nomeDe(b)}, com vencimento em ${dataBr(s.novoVencimento)}.`,
      cartao: { tipo: 'boleto', competencia: b.competencia, veiculo: b.veiculo, vencimento: s.novoVencimento, valor: valorDaLinha(s.linhaDigitavel), linhaDigitavel: s.linhaDigitavel, urlPdf: s.urlPdf, arquivo: s.arquivo } });
  });
  if (falas.length < escolhidos.length) {
    falas.push({ texto: `Não consegui gerar ${falas.length ? 'uma das 2ª vias' : 'a 2ª via'} agora porque o sistema da associação falhou. Tente de novo em alguns minutos ou escreva "atendente".` });
  }
  return { falas, falhou: vias.some((v) => !v) };
}

async function simular(ctx: Contexto, s: Extract<Situacao, { identidade: 'confirmada' }>, boletos: BoletoVisto[], args: { vezes?: number; entrada_reais?: number }): Promise<Resultado> {
  const atrasados = boletos.filter((b) => b.diasAtraso > 0);
  if (!atrasados.length) return { falas: [{ texto: 'O parcelamento vale só para mensalidades em atraso, e você não tem nenhuma. Se quiser, mando a 2ª via do boleto atual.' }] };
  if (atrasados.some((b) => b.diasAtraso > DIAS_DESLIGAMENTO)) {
    return { falas: [{ texto: `Você tem mensalidade com mais de ${DIAS_DESLIGAMENTO} dias de atraso. Nesse caso o acordo precisa ser feito com um atendente, porque envolve a situação do seu cadastro.` }],
      passar: { motivo: 'pediu_atendente', resumo: `Quer parcelar, mas tem débito com mais de ${DIAS_DESLIGAMENTO} dias (art. 15). Avaliar situação cadastral antes do acordo.` } };
  }
  if (s.acordoAtivo) {
    return { falas: [{ texto: 'Você já tem um acordo em andamento, e a política permite só um por vez. Se precisar rever esse acordo, escreva "atendente".' }] };
  }
  const vs = await valores(ctx, atrasados);
  if (vs.some((v) => !v)) return { falhou: true, falas: [{ texto: 'O sistema da associação não conseguiu calcular o valor atualizado agora, e eu não faço proposta com valor estimado. Tente de novo em alguns minutos ou escreva "atendente".' }] };
  const total = vs.reduce((t, v) => t + v!.total, 0);
  const politica = politicaVigente(s.hoje);
  const opcoes = planosPossiveis(total, s.hoje, politica);
  if (!opcoes.length) {
    return { falas: [{ texto: `Seu débito atualizado é de ${formatar(total)}. Com a parcela mínima de ${formatar(politica.parcelaMinima)}, ele não pode ser parcelado. Posso mandar a 2ª via para pagar à vista.` }] };
  }
  const mostrarOpcoes = (motivo: string): Resultado => ({ falas: [{ texto: `${motivo} ${opcoes.length > 1 ? 'Estas são as opções. Qual você prefere?' : 'Esta é a opção disponível. Quer seguir com ela?'}`,
    cartao: { tipo: 'opcoes_parcelamento', total, opcoes: opcoes.map((o) => ({ vezes: o.vezes, entrada: o.entrada, parcela: o.parcelas[1]!.valor })) } }] });

  if (args.vezes === undefined) return mostrarOpcoes(`Dá para parcelar em até ${opcoes.at(-1)!.vezes} vezes, contando a entrada.`);
  const plano = montarPlano(total, args.vezes, s.hoje, politica, args.entrada_reais === undefined ? undefined : paraCentavos(args.entrada_reais));
  if ('recusa' in plano) return mostrarOpcoes(plano.recusa);

  // 30 min, e nunca vira o dia: os juros mudam à meia-noite.
  const meiaNoite = new Date(`${s.hoje}T23:59:59-03:00`);
  const expiraEm = new Date(Math.min(Date.now() + 30 * 60_000, meiaNoite.getTime()));
  const id = ctx.novoId();
  return {
    proposta: { id, associadoId: s.associadoId, boletos: atrasados.map((b) => b.id), plano, expiraEm },
    falas: [{ texto: `Esta é a proposta para ${atrasados.length === 1 ? 'a mensalidade em atraso' : `as ${atrasados.length} mensalidades em atraso`}. Ela só vale depois que você tocar em Confirmar ou responder CONFIRMO. Ao confirmar, você declara que não tem outro acordo em andamento. A entrada vence hoje mesmo, então confirme só se puder pagar hoje. Atrasar uma parcela cancela o acordo.`,
      cartao: { tipo: 'proposta', propostaId: id, total, parcelas: plano.parcelas, meses: atrasados.map(nomeDe), expiraEm: expiraEm.toISOString() } }],
  };
}

async function consultarPagamentos(ctx: Contexto, boletos: BoletoVisto[]): Promise<Resultado> {
  const ps = (await ctx.acesso.pagamentos()).slice(0, 3);
  const texto = boletos.length
    ? 'Estes são os pagamentos que o banco já confirmou. O que você pagou há pouco pode levar até 2 dias úteis para aparecer, e o boleto sai sozinho quando o banco confirma. Se já passou de 3 dias úteis, escreva "atendente" e tenha o comprovante em mãos.'
    : 'Está tudo certo: não há boleto em aberto no seu cadastro.';
  return { falas: [{ texto, cartao: { tipo: 'pagamentos', itens: ps.map((p) => ({ data: p.pagoEm, valor: p.valor })), emAberto: boletos.map(nomeDe) } }] };
}

/** Orientação que não pode depender de o modelo lembrar. */
const AO_TRANSFERIR: Partial<Record<Motivo, string>> = {
  sinistro: 'Sinto muito pelo ocorrido. Comunique o ocorrido agora pelo 0800 da associação, que atende 24 horas. O prazo é de 48 horas, e o número está nos canais oficiais. Quem analisa a cobertura é a equipe de eventos.',
  comprovante: 'O comprovante não dá baixa no boleto: quem confirma o pagamento é o banco, em até 2 dias úteis. O boleto sai sozinho quando isso acontece.',
};
const Transferir = z.object({ motivo: z.enum(MOTIVOS).catch('pediu_atendente'), resumo: z.string().max(600).catch('') });
const SegundaViaArgs = z.object({ boletos: z.array(z.string()).catch([]) });
const SimularArgs = z.object({ vezes: z.number().int().positive().optional().catch(undefined), entrada_reais: z.number().positive().optional().catch(undefined) });

export async function executar(nome: string, args: unknown, ctx: Contexto): Promise<Resultado> {
  const s = ctx.situacao;
  const entrada = args && typeof args === 'object' ? args : {};
  if (nome === 'transferir_para_atendente') {
    const passar = Transferir.parse(entrada);
    const aviso = AO_TRANSFERIR[passar.motivo];
    return { falas: aviso ? [{ texto: aviso }] : [], passar };
  }
  // Barreira que não depende do modelo: qualquer outra ferramenta sem identidade vira pedido de identificação.
  if (s.identidade !== 'confirmada') return { falas: [{ texto: s.identidade === 'nenhuma' ? PEDIR_CPF : PEDIR_CODIGO }] };
  if (!s.boletos) return FORA_DO_AR;
  try {
    switch (nome) {
      case 'consultar_debitos': return await consultarDebitos(ctx, s.boletos);
      case 'enviar_segunda_via': return await enviarSegundaVia(ctx, s.boletos, SegundaViaArgs.parse(entrada).boletos);
      case 'simular_parcelamento': return await simular(ctx, s, s.boletos, SimularArgs.parse(entrada));
      case 'consultar_pagamentos': return await consultarPagamentos(ctx, s.boletos);
      default: return { falas: [] };
    }
  } catch { return FORA_DO_AR; }
}
