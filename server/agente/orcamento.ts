import type { Executor } from '../banco.ts';
import { config } from '../config.ts';
import { MAX_TOKENS, type ModeloIa, type PedidoIa } from '../ia/tipos.ts';

/**
 * TETO DE CUSTO POR CONVERSA. Antes de cada chamada paga, o código soma o que a conversa já gastou com o pior
 * caso da próxima. Se passar do teto, a chamada não acontece e o pedido segue para os degraus gratuitos e o atendente.
 *
 * Exceção: a PRIMEIRA chamada pode ir até o limite do negócio (R$ 0,10), com a resposta encurtada para caber. Sem isso,
 * um modelo caro cadastrado no painel nunca seria chamado, e a chave pareceria quebrada.
 */
export const LIMITE_REAIS = 0.1;
export const tetoUsd = (): number => config.tetoIaReais / config.cambio;
export interface Saldo { usd: number; primeiraUsd: number }

/** Provedor que falha tanto assim está fora do ar: insistir só faz a pessoa esperar. */
const MAX_FALHAS = 3;
/** Menos que isto corta uma chamada de ferramenta no meio. */
const MIN_SAIDA = 300;

export async function saldoDa(b: Executor, conversaId: string): Promise<Saldo> {
  const r = (await b.query(`SELECT (SELECT COALESCE(sum(custo_usd),0) FROM turnos WHERE conversa_id=$1)
    + (SELECT COALESCE(sum(custo_usd),0) FROM anexos WHERE conversa_id=$1) AS usd,
    count(t)::int AS chamadas, count(t) FILTER (WHERE (t->>'falhou')::boolean)::int AS falhas
    FROM turnos, jsonb_array_elements(tentativas) t WHERE conversa_id=$1 AND t->>'etapa'='api' AND t ? 'tokens'`, [conversaId])).rows[0];
  const resta = (total: number) => Math.max(0, total - Number(r.usd));
  const usd = r.falhas >= MAX_FALHAS ? 0 : resta(tetoUsd());
  // Já passou do teto (foto de comprovante, por exemplo): a exceção foi usada, e não vale de novo.
  const usada = r.chamadas > 0 || Number(r.usd) > tetoUsd();
  return { usd, primeiraUsd: usada || !config.tetoIaReais ? usd : Math.max(usd, resta(LIMITE_REAIS / config.cambio)) };
}

/** Para mais: 3 letras por token (o português fica perto de 4) e nada em cache. */
const entradaUsd = (m: ModeloIa, p: PedidoIa): number =>
  ((p.sistema.length + JSON.stringify(p.ferramentas).length + p.mensagens.reduce((n, x) => n + x.texto.length + 20, 0)) / 3) * m.precos.entrada * 1.25 / 1e6;

export const piorCasoUsd = (m: ModeloIa, p: PedidoIa): number => entradaUsd(m, p) + (p.maxSaida ?? MAX_TOKENS) * m.precos.saida / 1e6;

/** O mesmo pedido, com a resposta limitada ao que o saldo paga. Null se nem uma resposta curta cabe. */
export function caber(m: ModeloIa, p: PedidoIa, saldo: number): PedidoIa | null {
  const sobra = saldo - entradaUsd(m, p);
  if (sobra < 0) return null;
  const maxSaida = m.precos.saida ? Math.min(MAX_TOKENS, Math.floor(sobra * 1e6 / m.precos.saida)) : MAX_TOKENS;
  return maxSaida < MIN_SAIDA ? null : { ...p, maxSaida };
}
