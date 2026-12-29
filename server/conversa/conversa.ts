import { randomBytes, randomUUID } from 'node:crypto';
import { transacao, type Banco, type Executor } from '../banco.ts';
import { arquivoDoCartao, type Cartao, paraCanal } from '../agente/cartoes.ts';
import type { ConsultaErp } from '../erp/consulta.ts';
import type { Etapas } from '../ia/config.ts';
import type { Buscar } from '../modelos/buscar.ts';
import type { Deposito } from '../modelos/deposito.ts';
import { canalPorId, dividir } from '../canais/registro.ts';
import { hmac, iguais } from '../segredos.ts';

export interface Servicos { banco: Banco; consulta: ConsultaErp; etapas: () => Promise<Etapas>; deposito: Deposito;
  /** Baixa de endereço público. Só os testes informam, para não usar a internet. */
  buscar?: Buscar }

export type Status = 'bot' | 'fila' | 'humano' | 'encerrada';
export interface Conversa {
  id: string; canal: string; contato: string | null; contato_nome: string | null; status: Status; associado_id: string | null; associado_nome: string | null; veiculos: { placa: string; modelo: string }[];
  identificado_em: Date | null; identificado_por: 'codigo' | 'telefone' | null;
  motivo: string | null; resumo: string | null; passada_em: Date | null; atendente: string | null; atendente_id: string | null; criada_em: Date; atividade_em: Date;
  processar_em: Date | null; trava: string | null; descartes: number; abusos: number; encerrada_em: Date | null; encerrada_por: string | null;
}
export type Autor = 'associado' | 'assistente' | 'atendente' | 'sistema';

/** Erro que o cliente pode ver. */
export class ErroPedido extends Error { constructor(readonly codigo: number, msg: string) { super(msg); } }

/** Conversa do site: quem tem o token é o dono. As dos serviços de mensageria nascem em canais/entrada.ts. */
export async function criarConversa(b: Executor): Promise<{ id: string; token: string }> {
  const id = randomUUID();
  const token = randomBytes(24).toString('base64url');
  await b.query('INSERT INTO conversas (id, token_hash, canal) VALUES ($1,$2,$3)', [id, hmac('conversa', token), 'web']);
  return { id, token };
}

export async function tokenConfere(b: Executor, id: string, token: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const r = (await b.query('SELECT token_hash FROM conversas WHERE id=$1', [id])).rows[0];
  return !!r?.token_hash && iguais(r.token_hash, hmac('conversa', token));
}

export async function lerConversa(b: Executor, id: string, travar = false): Promise<Conversa> {
  const r = (await b.query(`SELECT * FROM conversas WHERE id=$1 ${travar ? 'FOR UPDATE' : ''}`, [id])).rows[0];
  if (!r) throw new ErroPedido(404, 'Conversa não encontrada.');
  return r as Conversa;
}

/** O que as telas precisam saber do arquivo de uma mensagem `m`. `aberto`: há arquivo para ver ou ouvir. */
export const ANEXO_DA_MENSAGEM = `(SELECT json_build_object('id', a.id, 'tipo', a.tipo, 'nome', a.nome, 'estado', a.estado, 'aberto', a.dados IS NOT NULL) FROM anexos a WHERE a.id=m.anexo_id) AS anexo`;

/**
 * Toda mensagem para a pessoa passa por aqui. Quem está no site ou no painel lê do banco; quem está num serviço
 * de mensageria recebe pela caixa de saída, gravada na mesma transação.
 */
export async function dizer(b: Executor, conversaId: string, autor: Autor, texto: string, cartao?: Cartao, anexo?: { id: string; marca: string }): Promise<string> {
  const r = (await b.query(`WITH m AS (INSERT INTO mensagens (conversa_id, autor, texto, cartao, anexo_id) VALUES ($1,$2,$3,$4,$5) RETURNING id)
    SELECT m.id, c.canal, c.contato FROM m, conversas c WHERE c.id=$1`, [conversaId, autor, `${anexo?.marca ?? ''} ${texto}`.trim(), cartao ? JSON.stringify(cartao) : null, anexo?.id ?? null])).rows[0];
  const canal = r?.contato && canalPorId(r.canal);
  if (!canal) return r.id;
  if (anexo) await b.query('INSERT INTO entregas (conversa_id, mensagem_id, canal, destino, texto, anexo_id) VALUES ($1,$2,$3,$4,$5,$6)', [conversaId, r.id, r.canal, r.contato, '', anexo.id]);
  for (const parte of dividir([texto, cartao && paraCanal(cartao)].filter(Boolean).join('\n\n'), canal.maxTexto)) {
    await b.query('INSERT INTO entregas (conversa_id, mensagem_id, canal, destino, texto) VALUES ($1,$2,$3,$4,$5)', [conversaId, r.id, r.canal, r.contato, parte]);
  }
  const pdf = canal.enviarMidia && arquivoDoCartao(cartao);
  if (pdf) await b.query('INSERT INTO entregas (conversa_id, mensagem_id, canal, destino, texto, arquivo) VALUES ($1,$2,$3,$4,$5,$6)', [conversaId, r.id, r.canal, r.contato, '', JSON.stringify(pdf)]);
  return r.id;
}

/**
 * Para quem fala fora de uma transação que já travou a conversa. A trava faz os ids confirmarem em ordem;
 * sem ela, o cliente que busca "depois do id N" poderia pular uma mensagem que confirmou atrasada.
 */
export const dizerTravando = (b: Banco, id: string, autor: Autor, texto: string) => transacao(b, async (t): Promise<void> => {
  if ((await lerConversa(t, id, true)).status !== 'encerrada') await dizer(t, id, autor, texto);
});

export async function encerrar(b: Executor, id: string, por: string, texto: string): Promise<boolean> {
  const r = await b.query(`UPDATE conversas SET status='encerrada', encerrada_em=now(), encerrada_por=$2, processar_em=NULL, trava=NULL
    WHERE id=$1 AND status<>'encerrada'`, [id, por]);
  if (r.rowCount) await dizer(b, id, 'sistema', texto);
  return !!r.rowCount;
}
