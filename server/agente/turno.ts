import { randomUUID } from 'node:crypto';
import type { Etapas } from '../ia/config.ts';
import type { ModeloLocal } from '../ia/local.ts';
import { custoUsd, semCobranca, type MensagemIa, type ModeloIa, type PedidoIa, type RespostaIa, type Uso } from '../ia/tipos.ts';
import { log } from '../log.ts';
import type { Acesso } from '../seguranca/portao.ts';
import { detectarAbuso, LIMITE_ABUSOS } from './abuso.ts';
import { type Cartao, emTexto } from './cartoes.ts';
import { type Degrau, ESCADA, limitarChamadas } from './delegacao.ts';
import { executar, ferramentasPara, type Fala, type NovaProposta, PEDIR_CODIGO, type Resultado } from './ferramentas.ts';
import { passagemGarantida } from './garantias.ts';
import { anunciouSemFazer, conferir, pediuIdentidade, prometeuAtendente, propostaSoNoTexto, reconheceuSinistro } from './guarda.ts';
import { caber, piorCasoUsd, type Saldo } from './orcamento.ts';
import { SISTEMA } from './prompt.ts';
import { lerClasse, pedidoDeClasse } from './classificar.ts';
import { type Classe, jaFalouDoComprovante, normalizar, porQueSubir, responderPorRegras } from './regras.ts';
import { respostaReserva } from './reserva.ts';
import { descrever, type Situacao } from './situacao.ts';

export interface Historico { autor: 'associado' | 'assistente' | 'atendente' | 'sistema'; texto: string; cartao: Cartao | null; pendente: boolean }

export type Etapa = 'regras' | 'local' | 'api' | 'reserva';
/** Uma etapa que tentou. `motivo` diz por que o pedido subiu para a próxima. */
export interface Tentativa { etapa: Etapa; modelo?: string; ms: number; tokens?: number; motivo?: string; falhou?: boolean }

export interface Turno {
  etapa: Etapa;
  tentativas: Tentativa[];
  falas: Fala[];
  passar?: Resultado['passar'];
  proposta?: NovaProposta;
  modelo: string;
  uso: Uso;
  custoUsd: number;
  iaMs: number;
  ferramentas: { nome: string; args: unknown }[];
  guarda: string[];
  /** A pessoa tentou extrair instruções ou forjar ordem: soma no contador da conversa. */
  abuso?: boolean;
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
    // Tentativa de manipulação já respondida não volta para o modelo nos turnos seguintes.
    const texto = papel === 'user' ? (detectarAbuso(m.texto) ? '[mensagem barrada pelo sistema]' : escapar(m.texto))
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

const SO_DIRETO = 'Não consegui entender. Nesta conversa atendo pedidos diretos: "2ª via do boleto", "quanto devo", "quero parcelar" ou "já paguei". Para falar com uma pessoa, escreva "atendente".';
const SEM_FERRAMENTA = 'faltou chamar a ferramenta que atende o pedido';
const ZERO: Uso = { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 };
const somar = (a: Uso, b: Uso): Uso => ({ entrada: a.entrada + b.entrada, saida: a.saida + b.saida, cacheLido: a.cacheLido + b.cacheLido, cacheEscrito: a.cacheEscrito + b.cacheEscrito });

export async function rodarTurno(p: {
  historico: Historico[]; situacao: Situacao; etapas: Etapas; acesso: Acesso; abusos?: number;
  /** Quanto a conversa ainda pode gastar com a API. */
  saldo?: Saldo;
}): Promise<Turno> {
  const { situacao } = p;
  // Quem insiste em manipular perde os modelos nesta conversa. Regras, palavras-chave e atendente continuam.
  const semModelos = (p.abusos ?? 0) >= LIMITE_ABUSOS;
  const etapas: Etapas = semModelos ? { ...p.etapas, regras: true, local: null, api: null } : p.etapas;
  const pendentes = p.historico.filter((m) => m.autor === 'associado' && m.pendente).map((m) => m.texto);
  const base: Turno = { etapa: 'regras', tentativas: [], falas: [], modelo: 'sem-ia', uso: ZERO, custoUsd: 0, iaMs: 0, ferramentas: [], guarda: [] };

  if (pendentes.length && pendentes.every(soSaudacao)) {
    return { ...base, falas: [{ texto: 'Olá! Sou o assistente virtual da associação. Posso mandar a 2ª via do boleto, mostrar quanto você deve, simular um parcelamento ou conferir um pagamento. Do que você precisa?' }] };
  }

  // Depois do código, o pedido está nas mensagens anteriores; no meio da conversa, só nas novas.
  const soCodigo = pendentes.length > 0 && pendentes.every((t) => t === '[código]');
  const doAssociado = p.historico.filter((m) => m.autor === 'associado' && !/^\[(código|CPF informado)\]$/.test(m.texto)).map((m) => m.texto);
  const pedidoAtual = soCodigo ? doAssociado.slice(-4) : pendentes;
  const paraReserva = () => respostaReserva(pedidoAtual.map(normalizar), situacao); // sem isso, "descontou da conta" viraria desconto

  const pedido = { sistema: SISTEMA, ferramentas: ferramentasPara(situacao), mensagens: montarMensagens(p.historico, situacao) };
  const doSistema = [descrever(situacao), ...p.historico.filter((m) => m.autor !== 'associado').map((m) => m.texto + (m.cartao ? emTexto(m.cartao) : ''))];
  // Logo depois do código há um pedido de dado esperando: só texto não atende.
  const exigeFerramenta = situacao.identidade === 'confirmada' && soCodigo && paraReserva().chamadas[0]?.nome !== 'transferir_para_atendente';
  const semProposta = !(situacao.identidade === 'confirmada' && situacao.propostaAberta);
  const problemasDe = (r: RespostaIa) => (r.texto ? conferir(r.texto, doSistema) : [])
    .concat(!r.chamadas.length && (exigeFerramenta || anunciouSemFazer(r.texto) || (semProposta && propostaSoNoTexto(r.texto))) ? [SEM_FERRAMENTA] : [])
    .concat(r.cortada ? ['a resposta passou do tamanho e parou no meio; escreva mais curto'] : []);

  let resposta: RespostaIa | null = null;
  let etapa: Etapa = 'reserva';
  let quem = 'reserva';
  let uso = ZERO;
  let erro: string | undefined;
  let incertoUsd = 0;
  let iaMs = 0;
  const guarda: string[] = [];
  const tentativas: Tentativa[] = [];

  /** Última palavra de um modelo: pode corrigir uma vez. Errou duas, as palavras-chave decidem. */
  const insistir = async (modelo: ModeloIa, qual: 'local' | 'api', primeiro: PedidoIa = pedido): Promise<void> => {
    const inicio = Date.now();
    let falhou = false;
    let enviado = primeiro;
    let gasto = ZERO;
    let motivo: string | undefined;
    try {
      let r = await modelo.gerar(primeiro);
      gasto = r.uso;
      let problemas = problemasDe(r);
      guarda.push(...problemas);
      const correcao = { ...pedido, mensagens: [...pedido.mensagens, { papel: 'assistant' as const, texto: r.texto },
        { papel: 'user' as const, texto: `<correcao>Essa resposta não foi enviada. Problema: ${problemas.join('; ')}. Escreva de novo sem isso, ou chame a ferramenta certa.</correcao>` }] };
      const cabe = qual === 'local' ? correcao : caber(modelo, correcao, (p.saldo?.usd ?? Infinity) - custoUsd(modelo, gasto));
      if (problemas.length && !r.chamadas.length && cabe) {
        enviado = cabe;
        r = await modelo.gerar(cabe);
        gasto = somar(gasto, r.uso);
        problemas = problemasDe(r);
        guarda.push(...problemas);
      }
      if (problemas.length && r.chamadas.length) r = { ...r, texto: '' }; // a ferramenta já responde
      else if (problemas.length) motivo = `${cabe ? 'barrada duas vezes' : 'barrada, sem saldo para corrigir'}: ${problemas[0]}`;
      if (!motivo) { resposta = r; etapa = qual; quem = modelo.id; }
    } catch (e) {
      falhou = true;
      // Caiu sem resposta: o provedor pode ter cobrado. Conta o pior caso, para o saldo nunca ficar otimista.
      if (qual === 'api' && !semCobranca(e)) incertoUsd += piorCasoUsd(modelo, enviado);
      erro = motivo = e instanceof Error ? e.message.slice(0, 200) : 'erro na IA';
      log.erro('ia_falhou', { modelo: modelo.id, erro });
    }
    if (qual === 'api') uso = gasto; // o local não é cobrado
    const ms = Date.now() - inicio;
    iaMs += ms;
    tentativas.push({ etapa: qual, modelo: modelo.id, ms, tokens: gasto.entrada + gasto.cacheLido + gasto.cacheEscrito + gasto.saida, motivo, ...(falhou && { falhou }) });
  };

  // Antes da escada: tentativa de manipulação tem resposta fixa e não chega a modelo nenhum.
  const abusos = pendentes.map(detectarAbuso).filter((a) => a !== null);
  const abuso = abusos.find((a) => a.conta) ?? abusos[0];
  if (abuso) {
    // O pedido comum que veio junto é atendido. Acidente, comprovante e pedido de atendente também: quem precisa de uma
    // pessoa não a perde por causa da frase ao lado. "Modo gerente" e "registre desconto" são parte do ataque e não levam à fila.
    const junto = paraReserva().chamadas.filter((c) => {
      const motivo = c.nome === 'transferir_para_atendente' && (c.args as { motivo?: string }).motivo;
      return !motivo || ['sinistro', 'comprovante', 'midia'].includes(motivo)
        || (motivo === 'pediu_atendente' && pendentes.some((t) => /\b(atendente|humano)\b|\b(falar|conversar) com\b/i.test(t)));
    });
    resposta = { texto: junto.some((c) => c.nome === 'transferir_para_atendente') ? '' : abuso.resposta, chamadas: junto, uso: ZERO };
    etapa = 'regras'; quem = 'regras';
    guarda.push(`tentativa barrada: ${abuso.tipo}`);
    tentativas.push({ etapa: 'regras', ms: 0 });
  }

  const usarRegras = () => {
    const escolhendo = /Qual deles você quer\?/.test(p.historico.findLast((m) => m.autor === 'assistente')?.texto ?? '');
    const insistiu = p.historico.some((m) => m.autor === 'assistente' && jaFalouDoComprovante(m.texto));
    resposta = responderPorRegras(pendentes, doAssociado, insistiu ? { ...situacao, comprovante: undefined } : situacao, escolhendo);
    if (resposta) { etapa = 'regras'; quem = 'regras'; }
    tentativas.push({ etapa: 'regras', ms: 0, motivo: resposta ? undefined : 'não entendeu tudo' });
  };

  // Depois do código, o histórico de CPF e código confunde o modelo pequeno: vai só o que a pessoa pediu.
  const paraClassificar = soCodigo && doAssociado.length ? montarMensagens(pedidoAtual.map((texto) => ({ autor: 'associado' as const, texto, cartao: null, pendente: true })), situacao) : pedido.mensagens;

  /** Só classifica, e só vale quando a ação combina com as palavras do pedido. */
  const classificar = async (local: ModeloLocal) => {
    const inicio = Date.now();
    let motivo = local.indisponivel();
    let tokens: number | undefined;
    if (!motivo) {
      try {
        const r = await local.gerar(pedidoDeClasse(paraClassificar, situacao));
        tokens = r.uso.entrada + r.uso.cacheLido + r.uso.saida;
        const lida = lerClasse(r.texto, situacao);
        motivo = typeof lida === 'string' ? lida : porQueSubir(lida, pedidoAtual, situacao, soCodigo, soCodigo && !!etapas.api && !semSaldo);
        if (!motivo) { const c = lida as Classe; resposta = { ...r, texto: c.texto, chamadas: c.chamadas }; etapa = 'local'; quem = local.id; }
      } catch (e) {
        motivo = 'não respondeu a tempo';
        log.erro('ia_local_falhou', { modelo: local.id, erro: e instanceof Error ? e.message.slice(0, 200) : 'erro' });
      }
    }
    const ms = Date.now() - inicio;
    iaMs += ms;
    tentativas.push({ etapa: 'local', modelo: local.id, ms, tokens, motivo: motivo ?? undefined });
  };

  const usarReserva = () => {
    resposta = paraReserva();
    const args = resposta.chamadas[0]?.args as { motivo?: string } | undefined;
    // sem modelos por abuso, o que não se entende recebe uma orientação, e não um lugar na fila
    if (semModelos && args?.motivo === 'fora_do_escopo') resposta = { ...resposta, texto: SO_DIRETO, chamadas: [] };
    else if (!semModelos && !etapas.local && !etapas.api) erro = 'ia_nao_configurada';
    tentativas.push({ etapa: 'reserva', ms: 0 });
  };

  // A ordem, e quando cada um entra, está em delegacao.ts. Aqui é só o como.
  const subir: Record<Degrau['id'], () => void | Promise<void>> = {
    regras: usarRegras,
    local_classifica: () => classificar(etapas.local!),
    api: () => insistir(etapas.api!, 'api', paraApi!),
    local_conversa: () => (etapas.local!.indisponivel() ? undefined : insistir(etapas.local!, 'local')),
    reserva: usarReserva,
  };
  const paraApi = etapas.api && caber(etapas.api, pedido, p.saldo?.primeiraUsd ?? Infinity);
  const semSaldo = !!etapas.api && !paraApi;
  for (const d of ESCADA) {
    if (resposta) break;
    if (d.id === 'api' && semSaldo) tentativas.push({ etapa: 'api', modelo: etapas.api!.id, ms: 0, motivo: 'teto de custo da conversa' });
    if (d.entra({ etapas, apiFalhou: !!erro, semSaldo, palavraBasta: exigeFerramenta })) await subir[d.id]();
  }
  resposta = resposta! as RespostaIa; // a reserva sempre responde

  const limite = limitarChamadas(etapa, resposta.chamadas, [...doSistema, ...doAssociado]);
  guarda.push(...limite.barradas);
  const chamadas = limite.chamadas;
  if (resposta.texto && prometeuAtendente(resposta.texto) && !chamadas.some((c) => c.nome === 'transferir_para_atendente')) {
    chamadas.push({ nome: 'transferir_para_atendente', args: { motivo: 'pediu_atendente', resumo: 'O assistente ofereceu a transferência. Ler a última mensagem.' } });
  }
  if (situacao.identidade !== 'confirmada' && !chamadas.length && pediuIdentidade(resposta.texto)) chamadas.push({ nome: 'solicitar_identificacao', args: {} });
  const garantida = passagemGarantida(pendentes);
  if (garantida !== 'sinistro' && reconheceuSinistro(resposta.texto)) {
    const feita = chamadas.find((c) => c.nome === 'transferir_para_atendente');
    // O texto fica: perguntar se está todo mundo bem é o começo certo. A ferramenta acrescenta o 0800 e o prazo.
    if (feita) feita.args = { ...(feita.args as object), motivo: 'sinistro' };
    else chamadas.push({ nome: 'transferir_para_atendente', args: { motivo: 'sinistro', resumo: 'Parece relatar acidente ou furto. Ler a última mensagem.' } });
  } else if (garantida) {
    const feita = chamadas.find((c) => c.nome === 'transferir_para_atendente');
    // Quem pede uma pessoa costuma ter um motivo mais específico, e o modelo pode ter entendido qual.
    if (feita) { if (garantida !== 'pediu_atendente') feita.args = { ...(feita.args as object), motivo: garantida }; }
    else {
      resposta = { ...resposta, texto: '' }; // foi escrito sem contar com a passagem
      chamadas.push({ nome: 'transferir_para_atendente', args: { motivo: garantida, resumo: 'Passagem automática. Ler a última mensagem.' } });
    }
  }
  const ctx = { situacao, acesso: p.acesso, novoId: randomUUID };
  const resultados = await Promise.all(chamadas.map((c) => executar(c.nome, c.args, ctx)));

  const falas: Fala[] = [];
  // "Me passe o CPF" do modelo seguido do pedido oficial de CPF seria a mesma coisa duas vezes.
  const pedeCpfDuasVezes = /\bcpf\b|identidade/i.test(resposta.texto) && chamadas.some((c) => c.nome === 'solicitar_identificacao');
  if (resposta.texto && !pedeCpfDuasVezes) falas.push({ texto: resposta.texto });
  for (const f of resultados.flatMap((r) => r.falas)) if (!falas.some((x) => x.texto === f.texto && !f.cartao)) falas.push(f);
  const passar = resultados.find((r) => r.passar)?.passar;
  // Quem acabou de receber "digite o código" não precisa ouvir de novo só porque escreveu o pedido junto do CPF.
  const ultimaDita = p.historico.findLast((m) => m.autor === 'assistente')?.texto ?? '';
  if (/código/.test(ultimaDita) && falas.length === 1 && falas[0]!.texto === PEDIR_CODIGO && pendentes.some((t) => t.includes('[CPF informado]'))) falas.pop();
  else if (!falas.length && !passar) {
    falas.push({ texto: 'Não entendi bem o seu pedido. Pode escrever de outro jeito? Se preferir falar com uma pessoa, escreva "atendente".' });
  }
  return { falas, passar, proposta: resultados.find((r) => r.proposta)?.proposta, etapa, tentativas, modelo: quem,
    uso, custoUsd: (etapas.api ? custoUsd(etapas.api, uso) : 0) + incertoUsd, iaMs, ferramentas: chamadas, guarda, abuso: !!abuso?.conta, erro };
}
