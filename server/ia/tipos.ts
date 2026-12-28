export interface Ferramenta {
  nome: string;
  descricao: string;
  parametros: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
}
export interface MensagemIa { papel: 'user' | 'assistant'; texto: string }
export interface Uso { entrada: number; saida: number; cacheLido: number; cacheEscrito: number }
export interface RespostaIa { texto: string; chamadas: { nome: string; args: unknown }[]; uso: Uso }
export interface PedidoIa { sistema: string; ferramentas: Ferramenta[]; mensagens: MensagemIa[];
  /** Resposta em JSON neste formato, em vez de ferramentas. Só a etapa do modelo local usa. */
  esquema?: Record<string, unknown> }

/** Tudo que o agente sabe sobre o LLM. Trocar de provedor é trocar quem implementa isto. */
export interface ModeloIa {
  id: string;
  precos: { entrada: number; saida: number }; // US$ por 1 milhão de tokens
  gerar(p: PedidoIa): Promise<RespostaIa>;
}

export const LIMITE_IA_MS = 15_000;
export const MAX_TOKENS = 1500; // folga para modelos que contam raciocínio na saída

export function custoUsd(m: ModeloIa, u: Uso): number {
  const { entrada, saida } = m.precos;
  return (u.entrada * entrada + u.cacheLido * entrada * 0.1 + u.cacheEscrito * entrada * 1.25 + u.saida * saida) / 1e6;
}
