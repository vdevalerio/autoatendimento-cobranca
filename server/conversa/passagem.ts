import type { Executor } from '../banco.ts';
import type { Motivo } from '../agente/ferramentas.ts';
import { dizer } from './conversa.ts';

/** Daqui em diante o assistente não fala mais nesta conversa, até o atendente devolver. */
export async function passarParaHumano(b: Executor, id: string, motivo: Motivo, resumo: string): Promise<boolean> {
  const r = await b.query(`UPDATE conversas SET status='fila', motivo=$2, resumo=$3, passada_em=now(), atendente=NULL, atendente_id=NULL, processar_em=NULL
    WHERE id=$1 AND status='bot' RETURNING associado_id`, [id, motivo, resumo]);
  if (!r.rowCount) return false;
  await b.query('UPDATE mensagens SET pendente=false WHERE conversa_id=$1 AND pendente', [id]);
  await dizer(b, id, 'sistema', 'Passei sua conversa para um atendente, com o resumo do que já falamos. Você não precisa repetir nada e pode continuar escrevendo aqui enquanto espera.' +
    (r.rows[0].associado_id ? '' : ' Se quiser adiantar, mande o CPF do titular para confirmar sua identidade.'));
  return true;
}
