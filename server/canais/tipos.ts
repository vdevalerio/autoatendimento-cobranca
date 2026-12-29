import type { Classe } from '../dominio/midia.ts';
import type { Associado } from '../erp/cliente.ts';

/** O que o administrador preenche. A tela de canais é desenhada a partir desta lista. */
export interface Campo { nome: string; rotulo: string; ajuda?: string; secreto?: boolean }
export type Dados = Record<string, string>;

/** Pedido HTTP cru do serviço: a assinatura é calculada sobre os bytes, não sobre o JSON já lido. */
export interface Pedido { metodo: string; cabecalhos: Record<string, string | undefined>; consulta: Record<string, string>; corpo: Buffer }

/** Arquivo que chegou: `ref` é o que `baixarMidia` precisa para buscá-lo; `dados` só vem do simulador. */
export interface MidiaRecebida { classe: Classe; nome?: string; ref?: string; dados?: Buffer; tipo?: string }
export interface Evento { contato: string; nome?: string; idExterno: string; texto: string; midia?: MidiaRecebida; avulso?: 'figurinha' | 'outro' }
export interface MidiaEnviada { tipo: string; nome: string; dados: Buffer }
export interface Recebimento { eventos: Evento[]; resposta?: { tipo: string; corpo: string } }

/**
 * Um serviço de mensageria. Para aceitar mais um, escreva um objeto destes e inclua em `registro.ts`:
 * agente, fila, painel, tela de configuração e simulador não mudam.
 */
export interface Canal {
  id: string;
  nome: string;
  descricao: string;
  /** Passo que só dá para fazer no site do serviço. */
  preparo: string;
  campos: Campo[];
  maxTexto: number;
  /** Para onde vai o código de identidade: o contato que está no cadastro, nunca o que a pessoa informa. */
  contatoDoCadastro: (a: Associado) => string | null;
  /**
   * Telefone de quem escreve (DDD e número), só se o próprio serviço garante que é dele. Igual ao do cadastro, junto com
   * o CPF, dispensa o código. Sem este método, ou com nulo, a pessoa confirma pelo código. Nunca devolva o que ela digitou.
   */
  telefoneGarantido?(contato: string): string | null;
  exemploContato: string;
  /** Confere a origem e traduz. Lança `Recusado` se a origem não se provar. */
  receber(p: Pedido, d: Dados): Recebimento;
  enviar(d: Dados, contato: string, texto: string): Promise<void>;
  /** Busca o arquivo de um `Evento`. O chamador confere tamanho e tipo de novo. Sem este método, o canal só recebe texto. */
  baixarMidia?(d: Dados, ref: string): Promise<{ dados: Buffer; tipo: string }>;
  /** Tipos que o serviço entrega. Fora deles, o painel avisa o atendente antes de enviar. */
  tiposMidia?: string[];
  enviarMidia?(d: Dados, contato: string, m: MidiaEnviada): Promise<void>;
  /** Confere as credenciais e devolve o nome da conta. */
  testar(d: Dados): Promise<string>;
}

export class Recusado extends Error { constructor(msg = 'Origem não confirmada.') { super(msg); } }

/** `definitiva`: tentar de novo não resolve (credencial errada, contato inexistente). */
export class FalhaCanal extends Error { constructor(msg: string, readonly definitiva = false) { super(msg); } }

/** Os erros citam só o serviço e o status: a resposta e a URL podem repetir segredos. */
export async function chamar<T = unknown>(servico: string, url: string, init: RequestInit = {}, limiteMs = 10_000): Promise<T> {
  return await (await pedir(servico, url, init, limiteMs)).json().catch(() => ({})) as T;
}
async function pedir(servico: string, url: string, init: RequestInit, limiteMs: number): Promise<Response> {
  let r: Response;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(limiteMs) }); }
  catch { throw new FalhaCanal(`${servico} não respondeu.`); }
  if (!r.ok) {
    await r.body?.cancel();
    const definitiva = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
    throw new FalhaCanal(`${servico} respondeu com erro ${r.status}${r.status === 401 || r.status === 403 ? ' (credencial recusada)' : ''}.`, definitiva);
  }
  return r;
}
/** Para de ler no limite: o tamanho anunciado pelo serviço pode faltar ou estar errado. */
export async function baixar(servico: string, url: string, cabecalhos: Record<string, string>, maximo: number): Promise<Buffer> {
  const r = await pedir(servico, url, { headers: cabecalhos, redirect: 'error' }, 30_000);
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const p of r.body ?? []) {
      total += p.length;
      if (total > maximo) throw new FalhaCanal('O arquivo passa do tamanho aceito.', true);
      partes.push(p);
    }
  } catch (e) { if (e instanceof FalhaCanal) throw e; throw new FalhaCanal(`${servico} interrompeu o envio do arquivo.`); }
  return Buffer.concat(partes);
}
export const json = (corpo: unknown, cabecalhos: Record<string, string> = {}): RequestInit =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) });

export function lerJson(p: Pedido): any {
  try { return JSON.parse(p.corpo.toString('utf8')); } catch { throw new Recusado('Corpo inválido.'); }
}
