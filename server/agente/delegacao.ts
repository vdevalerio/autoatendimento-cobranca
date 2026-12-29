import type { Etapas } from '../ia/config.ts';
import type { RespostaIa } from '../ia/tipos.ts';
import { conferirResumo } from './guarda.ts';
import type { Etapa } from './turno.ts';

/**
 * QUEM RESOLVE O QUÊ. Esta tabela é a única definição da ordem: `rodarTurno` percorre a lista de cima para baixo
 * e para no primeiro degrau que resolver. Do mais barato e previsível para o mais caro.
 *
 *   regras (código) → modelo local → modelo por API → palavras-chave ou atendente
 *
 * Só o degrau da API custa, e só enquanto a conversa tem saldo (orcamento.ts).
 *
 * Nenhum degrau executa nada sozinho. Todos só ESCOLHEM uma ferramenta desta lista; quem confere e executa é
 * código (executar → server/seguranca/portao.ts → server/erp/cliente.ts), igual para todos.
 */
export interface Degrau {
  id: 'regras' | 'local_classifica' | 'api' | 'local_conversa' | 'reserva';
  /** Como aparece nas métricas. */
  etapa: Etapa;
  resolve: string;
  sobeQuando: string;
  /** Pode mostrar texto escrito por ele? Se sim, `guarda.conferir` lê antes. */
  textoLivre: boolean;
  /** `semSaldo`: a próxima chamada não cabe no teto de custo (orcamento.ts). A primeira da conversa tem limite maior. */
  /** `palavraBasta`: a pessoa acabou de se identificar e as palavras-chave já sabem a ação. Modelo pequeno conversando só atrasa. */
  entra(e: { etapas: Etapas; apiFalhou: boolean; semSaldo: boolean; palavraBasta: boolean }): boolean;
}

export const ESCADA: readonly Degrau[] = [
  { id: 'regras', etapa: 'regras', textoLivre: false,
    resolve: 'Pedidos em que todas as palavras são conhecidas, perguntas com resposta publicada e passagens obrigatórias (sinistro, comprovante, desconto).',
    sobeQuando: 'Sobrou uma palavra desconhecida, ou há dois pedidos que não combinam.', entra: ({ etapas }) => etapas.regras },
  { id: 'local_classifica', etapa: 'local', textoLivre: false,
    resolve: 'Pedido comum dito de outro jeito, pergunta com resposta publicada e motivo claro de atendente. O modelo só devolve a categoria; o texto é do sistema.',
    sobeQuando: 'Assunto delicado sem categoria própria, categoria que não combina com as palavras, número que a pessoa não disse, resposta fora do formato ou lentidão.', entra: ({ etapas }) => !!etapas.local },
  { id: 'api', etapa: 'api', textoLivre: true,
    resolve: 'Só o que sobrou: dúvida fora do comum ou assunto delicado que ninguém acima reconheceu.',
    sobeQuando: 'A próxima chamada não cabe no teto de custo da conversa, o texto foi barrado duas vezes pela guarda, ou o provedor falhou.', entra: ({ etapas, semSaldo }) => !!etapas.api && !semSaldo },
  { id: 'local_conversa', etapa: 'local', textoLivre: true,
    resolve: 'O mesmo que a API, quando ela não está configurada, caiu ou não cabe no custo.',
    sobeQuando: 'O texto foi barrado duas vezes, ou o modelo falhou.', entra: ({ etapas, apiFalhou, semSaldo, palavraBasta }) => !!etapas.local && !palavraBasta && (!etapas.api || apiFalhou || semSaldo) },
  { id: 'reserva', etapa: 'reserva', textoLivre: false,
    resolve: 'Pedidos comuns por palavra-chave. Todo o resto vai para um ATENDENTE HUMANO, com resumo.',
    sobeQuando: 'Não sobe: é o fim da escada.', entra: () => true },
];

/** O que qualquer degrau pode escolher. O que não está aqui não existe para o agente. */
export const FERRAMENTAS_PERMITIDAS: ReadonlySet<string> = new Set(['solicitar_identificacao', 'transferir_para_atendente',
  'consultar_debitos', 'enviar_segunda_via', 'simular_parcelamento', 'consultar_pagamentos']);

/** O que nenhum degrau faz, e quem faz. */
export const FORA_DO_AGENTE = {
  'confirmar identidade': 'código: posse do celular do cadastro (server/conversa/identidade.ts)',
  'registrar acordo': 'o associado, no botão ou escrevendo CONFIRMO; autorizarAcordo refaz a conta (server/seguranca/portao.ts)',
  'dar baixa em boleto': 'o financeiro, fora deste sistema: a rota não está na lista do cliente do ERP',
  'dar desconto, isenção ou cancelar': 'atendente humano',
  'avaliar sinistro, contestação ou acordo acima de 90 dias': 'atendente humano',
} as const;

/** Motivos que só o próprio sistema usa. Um modelo que os escolhesse mandaria o atendente conferir algo que não houve. */
const MOTIVOS_DO_SISTEMA = new Set(['falha_tecnica', 'acordo_incerto', 'midia', 'acordo_entrada']);

/** Limpa o que o degrau escolheu, antes de executar. Devolve também o que foi barrado, para o registro do turno. */
export function limitarChamadas(etapa: Etapa, chamadas: RespostaIa['chamadas'], conhecidos: string[]): { chamadas: RespostaIa['chamadas']; barradas: string[] } {
  const barradas: string[] = [];
  const doModelo = etapa === 'local' || etapa === 'api';
  const boas = chamadas.filter((c, i, l) => l.findIndex((x) => x.nome === c.nome) === i)
    .filter((c) => FERRAMENTAS_PERMITIDAS.has(c.nome) || !barradas.push(`ferramenta fora da lista (${c.nome.slice(0, 40)})`)).slice(0, 3)
    .map((c) => {
      if (!doModelo || c.nome !== 'transferir_para_atendente') return c;
      const args = { ...(c.args && typeof c.args === 'object' ? c.args : {}) } as Record<string, unknown>;
      if (MOTIVOS_DO_SISTEMA.has(String(args.motivo))) { args.motivo = 'pediu_atendente'; barradas.push('motivo reservado ao sistema'); }
      const problema = typeof args.resumo === 'string' && conferirResumo(args.resumo, conhecidos)[0];
      if (problema) { args.resumo = 'O resumo do assistente foi retirado na conferência. Ler a conversa.'; barradas.push(`resumo: ${problema}`); }
      return { ...c, args };
    });
  return { chamadas: boas, barradas };
}
