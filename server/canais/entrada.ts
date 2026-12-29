import { randomUUID } from 'node:crypto';
import { transacao } from '../banco.ts';
import { dizer, ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { type Arquivo, receber } from '../conversa/entrada.ts';
import { log } from '../log.ts';
import { hmac } from '../segredos.ts';
import type { Evento, MidiaRecebida } from './tipos.ts';

/** Mesmo id do serviço, mesmo uuid: a reentrega de um webhook cai na mesma checagem de duplicada do site. */
function uuidDe(valor: string): string {
  const h = hmac('mensagem-externa', valor);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Enquanto não chega, o tipo exato é desconhecido: vale a classe que o serviço informou. */
function paraArquivo(m: MidiaRecebida): Arquivo {
  if (m.dados) return { tipo: m.tipo!, nome: m.nome, dados: m.dados };
  return { tipo: { imagem: 'image/*', audio: 'audio/*', video: 'video/*', documento: 'application/pdf' }[m.classe], nome: m.nome, ref: m.ref! };
}

/** Leva uma mensagem de qualquer serviço para a porta única. Abre uma conversa se o contato não tem uma aberta. */
export async function receberDoCanal(s: Servicos, canal: string, e: Evento): Promise<void> {
  const idCliente = uuidDe(`${canal}:${e.idExterno}`);
  if (!e.texto.trim() && !e.midia && !e.avulso) return;
  const arquivo = e.midia && paraArquivo(e.midia);
  for (let tentativa = 1; ; tentativa++) {
    const id = await transacao(s.banco, async (b): Promise<string | null> => {
      await b.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${canal}:${e.contato}`]); // duas mensagens juntas não abrem duas conversas
      if ((await b.query('SELECT 1 FROM mensagens WHERE id_cliente=$1', [idCliente])).rowCount) return null;
      const aberta = (await b.query(`SELECT id FROM conversas WHERE canal=$1 AND contato=$2 AND status<>'encerrada'`, [canal, e.contato])).rows[0];
      if (aberta) return aberta.id;
      const nova = randomUUID();
      await b.query('INSERT INTO conversas (id, canal, contato, contato_nome) VALUES ($1,$2,$3,$4)', [nova, canal, e.contato, e.nome?.slice(0, 120) ?? null]);
      return nova;
    });
    if (!id) return;
    try {
      await receber(s, id, { idCliente, texto: e.texto, arquivo, avulso: e.avulso });
      return;
    } catch (erro) {
      if (!(erro instanceof ErroPedido)) throw erro; // vira 500 e o serviço reenvia
      if (erro.codigo === 409 && tentativa === 1) continue; // encerrou no meio do caminho: abre outra
      log.aviso('canal_recusou_mensagem', { conversa: id, canal, codigo: erro.codigo });
      if (erro.codigo === 400 || erro.codigo === 413) await transacao(s.banco, (b) => dizer(b, id, 'assistente', erro.message));
      return;
    }
  }
}
