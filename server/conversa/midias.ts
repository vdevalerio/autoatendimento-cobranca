import { saldoDa } from '../agente/orcamento.ts';
import { transacao } from '../banco.ts';
import { dadosDe } from '../canais/config.ts';
import { canalPorId } from '../canais/registro.ts';
import { FalhaCanal } from '../canais/tipos.ts';
import { classeDe, lerFala, LIMITES, tipoReal } from '../dominio/midia.ts';
import type { Ouvido } from '../ia/audio.ts';
import { semCobranca } from '../ia/tipos.ts';
import { log } from '../log.ts';
import { type Conversa, dizer, lerConversa, type Servicos } from './conversa.ts';
import { lerMensagem, reagir } from './entrada.ts';

const LACOS = 3, MAX_DOWNLOADS = 4, MAX_TRANSCRICOES = 2;
const PERDIDO = 'O arquivo que você mandou não chegou até aqui. Pode enviar de novo ou escrever o que precisa?';
const NAO_OUVI = 'Não consegui ouvir seu áudio. Pode escrever o que você precisa? Se preferir, escreva "atendente" para falar com uma pessoa.';
const SEM_FALA = 'Não entendi o que foi dito no áudio. Pode gravar de novo, mais perto do microfone, ou escrever?';
const NUMERO_INCERTO = 'Ouvi um número no áudio, mas não com os 11 dígitos de um CPF. Escreva o CPF aqui, por favor.';

interface Anexo { id: string; conversa_id: string; tipo: string; ref: string | null; estado: 'baixar' | 'transcrever'; tentativas: number }

/** Baixa o que veio por serviço de mensageria e transforma áudio em texto. O resto da conversa não espera por isto. */
export class Midias {
  private ligado = false;
  private lacos: Promise<void>[] = [];
  constructor(private readonly s: Servicos, private readonly esperaBaseMs = 2_000) {}

  iniciar(): void { this.ligado = true; this.lacos = Array.from({ length: LACOS }, () => this.laco()); }
  async parar(): Promise<void> { this.ligado = false; await Promise.all(this.lacos); }

  private async laco(): Promise<void> {
    while (this.ligado) {
      const fez = await this.proxima().catch((e) => { log.erro('midias', { erro: e }); return false; });
      if (!fez) await new Promise((r) => setTimeout(r, 200));
    }
  }

  async proxima(): Promise<boolean> {
    // `proxima_em` à frente serve de trava, como em canais/entregador.ts
    const a = (await this.s.banco.query(`UPDATE anexos SET tentativas=tentativas+1, proxima_em=now()+interval '3 minutes' WHERE id=(
      SELECT id FROM anexos WHERE estado IN ('baixar','transcrever') AND proxima_em<=now() ORDER BY proxima_em LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, conversa_id, tipo, ref, estado, tentativas`)).rows[0] as Anexo | undefined;
    if (!a) return false;
    await (a.estado === 'baixar' ? this.baixar(a) : this.transcrever(a));
    return true;
  }

  private async baixar(a: Anexo): Promise<void> {
    try {
      const { canal: id } = await lerConversa(this.s.banco, a.conversa_id);
      const canal = canalPorId(id), acesso = canal && (await dadosDe(this.s.banco, id));
      if (!canal?.baixarMidia || !acesso) throw new FalhaCanal('O canal está desligado.', true);
      const { dados, tipo: declarado } = await canal.baixarMidia(acesso, a.ref!);
      const som = classeDe(a.tipo) === 'audio';
      const tipo = tipoReal(dados, som ? 'audio/' : declarado);
      if (!tipo || (classeDe(tipo) === 'audio') !== som) throw new FalhaCanal('Formato não aceito.', true);
      if (dados.length > LIMITES[classeDe(tipo)]) throw new FalhaCanal('O arquivo passa do tamanho aceito.', true);
      // a trava pode ter vencido no meio: quem chega depois não desfaz o que o outro já guardou
      await this.s.banco.query(`UPDATE anexos SET dados=$2, tipo=$3, estado=$4, ref=NULL, tentativas=0, proxima_em=now() WHERE id=$1 AND estado='baixar'`, [a.id, dados, tipo, som ? 'transcrever' : 'pronto']);
    } catch (e) {
      log.aviso('midia_nao_baixou', { conversa: a.conversa_id, tentativa: a.tentativas, motivo: e instanceof FalhaCanal ? e.message : 'Falha interna.' });
      if (!(e instanceof FalhaCanal && e.definitiva) && a.tentativas < MAX_DOWNLOADS) return this.repetir(a);
      await this.desistir(a, (c) => (c.status === 'encerrada' ? null : PERDIDO));
    }
  }

  private async transcrever(a: Anexo): Promise<void> {
    const { banco } = this.s;
    const { dados } = (await banco.query('SELECT dados FROM anexos WHERE id=$1', [a.id])).rows[0] as { dados: Buffer };
    let ouvido: Ouvido | null = null, por: string | null = null, falhou = false, reservado = 0;
    for (const o of (await this.s.etapas()).ouvintes) {
      if (!o.aceita(a.tipo, dados.length)) continue;
      const previsto = o.id === 'api' ? o.previsaoUsd?.(dados) ?? 0 : 0;
      if (o.id === 'api' && !(await this.reservar(a, previsto))) continue;
      try { ouvido = await o.transcrever(dados, a.tipo); por = o.id; reservado = previsto; break; }
      catch (e) {
        falhou = true;
        if (previsto && semCobranca(e)) await banco.query('UPDATE anexos SET custo_usd=custo_usd-$2 WHERE id=$1', [a.id, previsto]);
        log.aviso('transcricao_falhou', { conversa: a.conversa_id, etapa: o.id, erro: e });
      }
    }
    if (!ouvido) {
      if (falhou && a.tentativas < MAX_TRANSCRICOES) return this.repetir(a);
      return this.desistir(a, (c) => (c.status === 'bot' ? NAO_OUVI : null)); // com uma pessoa atendendo, ela escuta no painel
    }

    const { texto: fala, numeroIncerto } = lerFala(ouvido.texto);
    const texto = fala.slice(0, 2000), custo = ouvido.custoUsd - reservado;
    const depois: (() => Promise<void>)[] = [];
    await transacao(banco, async (b) => {
      const c = await lerConversa(b, a.conversa_id, true);
      const lida = await lerMensagem(b, c, texto);
      // CPF e código falados não podem ficar guardados na gravação
      const sigilo = !!lida.cpfs.length || !!lida.codigo || numeroIncerto;
      const r = await b.query(`UPDATE anexos SET estado=$2, transcrito_por=$3, custo_usd=custo_usd+$4, dados=CASE WHEN $5 THEN NULL ELSE dados END WHERE id=$1 AND estado='transcrever'`,
        [a.id, sigilo ? 'apagado' : 'pronto', por, custo, sigilo]);
      if (!r.rowCount) return;
      const m = (await b.query('SELECT id, texto FROM mensagens WHERE anexo_id=$1', [a.id])).rows[0] as { id: string; texto: string };
      if (texto) await b.query('UPDATE mensagens SET texto=$2 WHERE id=$1', [m.id, m.texto.replace('[Áudio enviado]', () => lida.gravar)]);
      if (c.status === 'encerrada') return;
      if (!texto) { if (c.status === 'bot') await dizer(b, c.id, 'assistente', SEM_FALA); return; }
      if (numeroIncerto && !lida.cpfs.length && !c.associado_id) return void await dizer(b, c.id, 'assistente', NUMERO_INCERTO);
      depois.push(...await reagir(b, this.s, c, m.id, texto, lida, { voz: true }));
    });
    for (const f of depois) void f().catch((e) => log.erro('tarefa_falhou', { conversa: a.conversa_id, erro: e }));
  }

  /** Desconta o previsto do saldo ANTES de chamar a API, com a conversa travada: dois áudios juntos não gastam o mesmo saldo. */
  private async reservar(a: Anexo, usd: number): Promise<boolean> {
    return transacao(this.s.banco, async (b) => {
      await lerConversa(b, a.conversa_id, true);
      const { usd: saldo } = await saldoDa(b, a.conversa_id);
      if (saldo <= 0 || usd > saldo) return false;
      await b.query('UPDATE anexos SET custo_usd=custo_usd+$2 WHERE id=$1', [a.id, usd]);
      return true;
    });
  }
  private async repetir(a: Anexo): Promise<void> {
    await this.s.banco.query('UPDATE anexos SET proxima_em=now()+make_interval(secs=>$2) WHERE id=$1 AND estado=$3', [a.id, (this.esperaBaseMs / 1000) * 3 ** (a.tentativas - 1), a.estado]);
  }
  private async desistir(a: Anexo, aviso: (c: Conversa) => string | null): Promise<void> {
    await transacao(this.s.banco, async (b) => {
      const c = await lerConversa(b, a.conversa_id, true);
      const r = await b.query(`UPDATE anexos SET estado='falhou' WHERE id=$1 AND estado=$2`, [a.id, a.estado]);
      const texto = r.rowCount && aviso(c);
      if (texto) await dizer(b, c.id, 'assistente', texto);
    });
  }
}
