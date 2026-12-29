export interface Ferramenta {
  nome: string;
  descricao: string;
  parametros: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
}
export interface MensagemIa { papel: 'user' | 'assistant'; texto: string;
  /** JPEG em base64. Só a leitura de comprovante usa, e só em mensagem de 'user'. */
  imagem?: string }
export interface Uso { entrada: number; saida: number; cacheLido: number; cacheEscrito: number }
export interface RespostaIa { texto: string; chamadas: { nome: string; args: unknown }[]; uso: Uso;
  /** Bateu no limite de tokens. O texto parou no meio e não pode ser mostrado. */
  cortada?: boolean }
export interface PedidoIa { sistema: string; ferramentas: Ferramenta[]; mensagens: MensagemIa[];
  /** Resposta em JSON neste formato, em vez de ferramentas. Só a etapa do modelo local usa. */
  esquema?: Record<string, unknown>;
  /** Teto de tokens da resposta, quando o saldo da conversa pede menos que MAX_TOKENS. */
  maxSaida?: number }

/** Tudo que o agente sabe sobre o LLM. Trocar de provedor é trocar quem implementa isto. */
export interface ModeloIa {
  id: string;
  precos: { entrada: number; saida: number }; // US$ por 1 milhão de tokens
  gerar(p: PedidoIa): Promise<RespostaIa>;
}

export const LIMITE_IA_MS = 15_000;
export const MAX_TOKENS = 1500; // folga para modelos que contam raciocínio na saída

/** Respostas que o provedor não cobra (limite de uso, serviço fora) ganham uma 2ª chance. Tempo esgotado, não: pode ter sido cobrado. */
export const semCobranca = (e: unknown): boolean => typeof (e as { status?: unknown } | null)?.status === 'number';
export async function comNovaChance<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) {
    const status = Number((e as { status?: unknown } | null)?.status);
    if (status !== 429 && !(status >= 500)) throw e;
    await new Promise((r) => setTimeout(r, 500));
    return f();
  }
}

export function custoUsd(m: ModeloIa, u: Uso): number {
  const { entrada, saida } = m.precos;
  return (u.entrada * entrada + u.cacheLido * entrada * 0.1 + u.cacheEscrito * entrada * 1.25 + u.saida * saida) / 1e6;
}
