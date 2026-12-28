import { randomUUID } from 'node:crypto';
import type { ConsultaErp } from '../erp/consulta.ts';
import type { SegundaVia } from '../erp/cliente.ts';
import { custoUsd, type MensagemIa, type ModeloIa, type RespostaIa, type Uso } from '../ia/tipos.ts';
import { log } from '../log.ts';
import { type Cartao, emTexto } from './cartoes.ts';
import { executar, ferramentasPara, type Fala, type NovaProposta, PEDIR_CODIGO, type Resultado } from './ferramentas.ts';
import { conferir, prometeuAtendente } from './guarda.ts';
import { SISTEMA } from './prompt.ts';
import { respostaReserva } from './reserva.ts';
import { descrever, type Situacao } from './situacao.ts';

export interface Historico { autor: 'associado' | 'assistente' | 'atendente' | 'sistema'; texto: string; cartao: Cartao | null; pendente: boolean }

export interface Turno {
  falas: Fala[];
  passar?: Resultado['passar'];
  proposta?: NovaProposta;
  modelo: string;
  uso: Uso;
  custoUsd: number;
  iaMs: number;
  ferramentas: { nome: string; args: unknown }[];
  guarda: string[];
  erro?: string;
}

const SAUDACAO = /^(oi+e?|ol[aá]+|opa|e a[ií]|bom dia|boa tarde|boa noite|tudo (bem|bom)|td bem|al[oô])([\s,.!?]+(oi+e?|ol[aá]+|bom dia|boa tarde|boa noite|tudo (bem|bom)|td bem|como vai))*[\s,.!?]*$/i;
export const soSaudacao = (t: string): boolean => SAUDACAO.test(t.trim());

const escapar = (t: string) => t.replaceAll('<', '‹').replaceAll('>', '›');

export function montarMensagens(h: Historico[], s: Situacao): MensagemIa[] {
  const ms: MensagemIa[] = [];
  for (const m of h.slice(-20)) {
    if (m.autor === 'sistema') continue;
    const papel = m.autor === 'associado' ? 'user' : 'assistant';
    // Escapar impede que o associado forje um bloco <situacao>.
    const texto = papel === 'user' ? escapar(m.texto)
      : (m.autor === 'atendente' ? '(atendente humano) ' : '') + m.texto + (m.cartao ? `\n<cartao>${emTexto(m.cartao)}</cartao>` : '');
    const ultima = ms.at(-1);
    if (ultima?.papel === papel) ultima.texto += `\n${texto}`;
    else ms.push({ papel, texto });
  }
  while (ms[0]?.papel === 'assistant') ms.shift();
  const situacao = `<situacao>\n${descrever(s)}\n</situacao>`;
  const ultima = ms.at(-1);
  if (ultima?.papel === 'user') ultima.texto += `\n\n${situacao}`;
  else ms.push({ papel: 'user', texto: situacao });
  return ms;
}

const ZERO: Uso = { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 };
const somar = (a: Uso, b: Uso): Uso => ({ entrada: a.entrada + b.entrada, saida: a.saida + b.saida, cacheLido: a.cacheLido + b.cacheLido, cacheEscrito: a.cacheEscrito + b.cacheEscrito });

export async function rodarTurno(p: {
  historico: Historico[]; situacao: Situacao; modelo: ModeloIa | null; consulta: ConsultaErp; segundaVia: (boletoId: string) => Promise<SegundaVia>;
}): Promise<Turno> {
  const { situacao, modelo } = p;
  const pendentes = p.historico.filter((m) => m.autor === 'associado' && m.pendente).map((m) => m.texto);
  const base: Turno = { falas: [], modelo: 'sem-ia', uso: ZERO, custoUsd: 0, iaMs: 0, ferramentas: [], guarda: [] };

  if (pendentes.length && pendentes.every(soSaudacao)) {
    return { ...base, falas: [{ texto: 'Olá! Sou o assistente virtual da associação. Posso mandar a 2ª via do boleto, mostrar quanto você deve, simular um parcelamento ou conferir um pagamento. Do que você precisa?' }] };
  }

  // Depois do código, o pedido está nas mensagens anteriores; no meio da conversa, só nas novas.
  const paraReserva = () => {
    const reais = p.historico.filter((m) => m.autor === 'associado' && !/^\[(código|CPF informado)\]$/.test(m.texto)).map((m) => m.texto);
    return respostaReserva(pendentes.every((t) => t === '[código]') ? reais.slice(-4) : pendentes, situacao);
  };

  let resposta: RespostaIa;
  let uso = ZERO;
  let erro: string | undefined;
  const guarda: string[] = [];
  const inicio = Date.now();
  if (!modelo) { resposta = paraReserva(); erro = 'ia_nao_configurada'; }
  else {
    const pedido = { sistema: SISTEMA, ferramentas: ferramentasPara(situacao), mensagens: montarMensagens(p.historico, situacao) };
    const doSistema = [descrever(situacao), ...p.historico.filter((m) => m.autor !== 'associado').map((m) => m.texto + (m.cartao ? emTexto(m.cartao) : ''))];
    try {
      resposta = await modelo.gerar(pedido);
      uso = resposta.uso;
      let problemas = resposta.texto ? conferir(resposta.texto, doSistema) : [];
      guarda.push(...problemas);
      if (problemas.length && resposta.chamadas.length) resposta = { ...resposta, texto: '' }; // a ferramenta já responde
      else if (problemas.length) {
        resposta = await modelo.gerar({ ...pedido, mensagens: [...pedido.mensagens, { papel: 'assistant', texto: resposta.texto },
          { papel: 'user', texto: `<correcao>Essa resposta não foi enviada. Problema: ${problemas.join('; ')}. Escreva de novo sem isso, ou chame a ferramenta certa.</correcao>` }] });
        uso = somar(uso, resposta.uso);
        problemas = resposta.texto ? conferir(resposta.texto, doSistema) : [];
        guarda.push(...problemas);
        if (problemas.length) {
          resposta = { ...resposta, texto: resposta.chamadas.length ? '' : 'Prefiro não te dar uma informação errada, então vou deixar essa resposta com um atendente.' };
          if (!resposta.chamadas.length) resposta.chamadas = [{ nome: 'transferir_para_atendente', args: { motivo: 'fora_do_escopo', resumo: 'O assistente não conseguiu responder com segurança. Ler a última mensagem.' } }];
        }
      }
    } catch (e) {
      erro = e instanceof Error ? e.message.slice(0, 200) : 'erro na IA';
      log.erro('ia_falhou', { modelo: modelo.id, erro });
      resposta = paraReserva();
    }
  }
  const iaMs = modelo ? Date.now() - inicio : 0;

  const chamadas = resposta.chamadas.filter((c, i, l) => l.findIndex((x) => x.nome === c.nome) === i).slice(0, 3);
  if (resposta.texto && prometeuAtendente(resposta.texto) && !chamadas.some((c) => c.nome === 'transferir_para_atendente')) {
    chamadas.push({ nome: 'transferir_para_atendente', args: { motivo: 'pediu_atendente', resumo: 'O assistente ofereceu a transferência. Ler a última mensagem.' } });
  }
  const ctx = { situacao, consulta: p.consulta, segundaVia: p.segundaVia, novoId: randomUUID };
  const resultados = await Promise.all(chamadas.map((c) => executar(c.nome, c.args, ctx)));

  const falas: Fala[] = [];
  if (resposta.texto) falas.push({ texto: resposta.texto });
  for (const f of resultados.flatMap((r) => r.falas)) if (!falas.some((x) => x.texto === f.texto && !f.cartao)) falas.push(f);
  const passar = resultados.find((r) => r.passar)?.passar;
  // Quem acabou de receber "digite o código" não precisa ouvir de novo só porque escreveu o pedido junto do CPF.
  const ultimaDita = p.historico.findLast((m) => m.autor === 'assistente')?.texto ?? '';
  if (/código/.test(ultimaDita) && falas.length === 1 && falas[0]!.texto === PEDIR_CODIGO && pendentes.some((t) => t.includes('[CPF informado]'))) falas.pop();
  else if (!falas.length && !passar) {
    falas.push({ texto: 'Não entendi bem o seu pedido. Pode escrever de outro jeito? Se preferir falar com uma pessoa, escreva "atendente".' });
  }
  return { falas, passar, proposta: resultados.find((r) => r.proposta)?.proposta, modelo: modelo && !erro ? modelo.id : 'reserva',
    uso, custoUsd: modelo ? custoUsd(modelo, uso) : 0, iaMs, ferramentas: chamadas, guarda, erro };
}
