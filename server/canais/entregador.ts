import { armazem } from '../arquivos/armazem.ts';
import type { Banco } from '../banco.ts';
import { config } from '../config.ts';
import { nomeSeguro } from '../dominio/midia.ts';
import { log } from '../log.ts';
import { dadosDe } from './config.ts';
import { canalPorId } from './registro.ts';
import { FalhaCanal } from './tipos.ts';

const LACOS = 4, MAX_TENTATIVAS = 5;
interface Entrega { id: string; conversa_id: string; canal: string; destino: string; texto: string; anexo_id: string | null; arquivo: { chave: string; nome: string } | null; tentativas: number }

/**
 * Esvazia a caixa de saída. Em cada conversa, a mensagem seguinte só sai depois da anterior.
 * Se o processo morrer entre o envio e a gravação, a mensagem sai de novo: repetir é melhor que sumir.
 */
export class Entregador {
  private ligado = false;
  private lacos: Promise<void>[] = [];
  constructor(private readonly banco: Banco, private readonly esperaBaseMs = 5_000) {}

  iniciar(): void { this.ligado = true; this.lacos = Array.from({ length: LACOS }, () => this.laco()); }
  async parar(): Promise<void> { this.ligado = false; await Promise.all(this.lacos); }

  private async laco(): Promise<void> {
    while (this.ligado) {
      const fez = await this.proxima().catch((e) => { log.erro('entregas', { erro: e }); return false; });
      if (!fez) await new Promise((r) => setTimeout(r, 250));
    }
  }

  async proxima(): Promise<boolean> {
    // `proxima_em` à frente serve de trava: se este processo cair, outro pega depois. Um arquivo leva até 50 s só na rede.
    const e = (await this.banco.query(`UPDATE entregas SET tentativas=tentativas+1, proxima_em=now()+interval '3 minutes' WHERE id=(
      SELECT id FROM entregas e WHERE estado='pendente' AND proxima_em<=now()
        AND NOT EXISTS (SELECT 1 FROM entregas a WHERE a.conversa_id=e.conversa_id AND a.estado='pendente' AND a.id<e.id)
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) AND estado='pendente' RETURNING *`)).rows[0] as Entrega | undefined;
    if (!e) return false;
    // Só escreve quem ainda está com a vez: `tentativas` muda quando outro pega a entrega depois da trava vencida.
    const fim = (estado: string, erro: string | null = null) => this.banco.query(`UPDATE entregas SET estado=$3, erro=$4 WHERE id=$1 AND tentativas=$2 AND estado='pendente'`, [e.id, e.tentativas, estado, erro]);
    try {
      const canal = canalPorId(e.canal), dados = canal && (await dadosDe(this.banco, e.canal));
      if (!canal || !dados) { await (config.demo ? fim('simulada') : fim('falhou', 'O canal está desligado.')); return true; }
      if (e.arquivo) {
        if (!canal.enviarMidia) throw new FalhaCanal(`${canal.nome} não envia arquivos.`, true);
        const pdf = await armazem().ler(e.arquivo.chave);
        if (!pdf) throw new FalhaCanal('O PDF do boleto não está no armazém.', true);
        await canal.enviarMidia(dados, e.destino, { tipo: 'application/pdf', nome: e.arquivo.nome, dados: pdf });
      } else if (e.anexo_id) {
        if (!canal.enviarMidia) throw new FalhaCanal(`${canal.nome} não envia arquivos.`, true);
        const a = (await this.banco.query('SELECT tipo, nome, dados FROM anexos WHERE id=$1', [e.anexo_id])).rows[0];
        await canal.enviarMidia(dados, e.destino, { tipo: a.tipo, nome: nomeSeguro(a.nome, a.tipo), dados: a.dados });
      } else await canal.enviar(dados, e.destino, e.texto);
      await fim('enviada');
    } catch (erro) {
      const msg = erro instanceof FalhaCanal ? erro.message : 'Falha interna ao enviar.';
      log.aviso('entrega_falhou', { conversa: e.conversa_id, canal: e.canal, tentativa: e.tentativas, motivo: msg });
      if ((erro instanceof FalhaCanal && erro.definitiva) || e.tentativas >= MAX_TENTATIVAS) await fim('falhou', msg);
      else await this.banco.query(`UPDATE entregas SET erro=$3, proxima_em=now()+make_interval(secs=>$4) WHERE id=$1 AND tentativas=$2 AND estado='pendente'`, [e.id, e.tentativas, msg, (this.esperaBaseMs / 1000) * 3 ** (e.tentativas - 1)]);
    }
    return true;
  }
}
