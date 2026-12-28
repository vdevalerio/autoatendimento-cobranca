import type { Associado } from '../erp/cliente.ts';

/** O que o administrador preenche. A tela de canais é desenhada a partir desta lista. */
export interface Campo { nome: string; rotulo: string; ajuda?: string; secreto?: boolean }
export type Dados = Record<string, string>;

/** Pedido HTTP cru do serviço: a assinatura é calculada sobre os bytes, não sobre o JSON já lido. */
export interface Pedido { metodo: string; cabecalhos: Record<string, string | undefined>; consulta: Record<string, string>; corpo: Buffer }

export interface Evento { contato: string; nome?: string; idExterno: string; texto: string; anexo?: 'audio' | 'arquivo' }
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
  exemploContato: string;
  /** Confere a origem e traduz. Lança `Recusado` se a origem não se provar. */
  receber(p: Pedido, d: Dados): Recebimento;
  enviar(d: Dados, contato: string, texto: string): Promise<void>;
  /** Confere as credenciais e devolve o nome da conta. */
  testar(d: Dados): Promise<string>;
}

export class Recusado extends Error { constructor(msg = 'Origem não confirmada.') { super(msg); } }

/** `definitiva`: tentar de novo não resolve (credencial errada, contato inexistente). */
export class FalhaCanal extends Error { constructor(msg: string, readonly definitiva = false) { super(msg); } }

/** Os erros citam só o serviço e o status: a resposta e a URL podem repetir segredos. */
export async function chamar<T = unknown>(servico: string, url: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }); }
  catch { throw new FalhaCanal(`${servico} não respondeu.`); }
  if (!r.ok) {
    await r.body?.cancel();
    const definitiva = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
    throw new FalhaCanal(`${servico} respondeu com erro ${r.status}${r.status === 401 || r.status === 403 ? ' (credencial recusada)' : ''}.`, definitiva);
  }
  return await r.json().catch(() => ({})) as T;
}
export const json = (corpo: unknown, cabecalhos: Record<string, string> = {}): RequestInit =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) });

export function lerJson(p: Pedido): any {
  try { return JSON.parse(p.corpo.toString('utf8')); } catch { throw new Recusado('Corpo inválido.'); }
}
