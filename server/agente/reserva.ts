import type { RespostaIa } from '../ia/tipos.ts';
import type { Situacao } from './situacao.ts';

/**
 * Plano B quando o LLM está fora do ar ou sem configuração: palavras-chave para os pedidos comuns e
 * atendente para o resto. Funciona porque as ferramentas já escrevem a resposta sozinhas.
 */
const sem = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function respostaReserva(mensagens: string[], s: Situacao): RespostaIa {
  const t = sem(mensagens.join(' '));
  const chamar = (nome: string, args: unknown = {}): RespostaIa => ({ texto: '', chamadas: [{ nome, args }], uso: { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 } });
  const passar = (motivo: string) => chamar('transferir_para_atendente', { motivo, resumo: 'Atendimento no modo reserva (IA indisponível). Ler a conversa.' });

  if (/\bbati\b|bateram|batid|colis|acident|roub|furt|sinistro/.test(t)) return passar('sinistro');
  // arquivo já lido teve resposta própria: aqui só resta o que a legenda pediu além dele
  if (!/\[anexo[^\]]*ja lido/.test(t) && /comprovante|\[anexo/.test(t)) return passar('comprovante');
  if (/\[video enviado/.test(t)) return passar('midia');
  if (/desconto|isencao|perdao/.test(t)) return passar('desconto');
  if (/cancel|procon|advogad/.test(t)) return passar('cancelamento');
  // "não quero falar com atendente", "sou atendente" e "a pessoa é desligada" não são pedidos de atendente
  const semPedido = t.replace(/\b(nao (quero|preciso)( (de|falar|conversar|com|um|uma))*|sou( o| a)?) (atendente|humano|pessoa|gerente)\b/g, '');
  if (/atendente|humano|gerente|(falar|conversar) com (uma? )?(pessoa|alguem)/.test(semPedido)) return passar('pediu_atendente');
  const pedido = /parcel|acordo|\d ?x\b/.test(t) ? 'simular_parcelamento'
    : /\bpaguei|pago\b|pagamento/.test(t) ? 'consultar_pagamentos'
    : /quanto|devo|devendo|divida|debito/.test(t) ? 'consultar_debitos'
    : /bole?to|segunda via|\b2a? via|fatura|mensalidade/.test(t) ? 'enviar_segunda_via' : null;
  if (!pedido) return passar('fora_do_escopo');
  if (s.identidade !== 'confirmada') return chamar('solicitar_identificacao');
  const vezes = /(\d+) ?(x\b|vezes)/.exec(t)?.[1];
  if (pedido === 'enviar_segunda_via' && /\btod[oa]s\b/.test(t)) return chamar(pedido, { boletos: s.boletos?.map((b) => b.ref) ?? [] });
  const entrada = /(\d+) ?reais de entrada|entrada de (?:r\$ ?)?(\d+)/.exec(t.replace(/\.(?=\d{3})/g, ''));
  const valorEntrada = entrada?.[1] ?? entrada?.[2];
  return chamar(pedido, pedido === 'simular_parcelamento' ? { ...(vezes && { vezes: Number(vezes) }), ...(valorEntrada && { entrada_reais: Number(valorEntrada) }) } : {});
}
