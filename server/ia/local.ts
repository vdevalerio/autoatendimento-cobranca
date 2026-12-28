import { pedidoDeClasse } from '../agente/classificar.ts';
import { hojeBrasilia } from '../dominio/datas.ts';
import { log } from '../log.ts';
import { modeloOpenAi } from './openai.ts';
import { LIMITE_IA_MS, type ModeloIa, type PedidoIa } from './tipos.ts';

export interface ModeloLocal extends ModeloIa {
  /** Motivo para pular a etapa agora, sem gastar o tempo do associado. */
  indisponivel(): string | null;
  /** Carrega o modelo na memória e mede uma resposta. Devolve o tempo, ou null se não respondeu. */
  aquecer(): Promise<number | null>;
}

export const LIMITE_LOCAL_MS = 4_000;
const SIMULTANEOS = 2;
const NOVA_SONDA_MS = 60_000;

/** O mesmo pedido dos atendimentos: além de testar, deixa a parte fixa em cache no servidor local. */
export const pedidoDeSonda = (): PedidoIa => pedidoDeClasse([{ papel: 'user', texto: 'quero a segunda via do boleto' }], { identidade: 'nenhuma', hoje: hojeBrasilia() });

/**
 * `unico`: não há modelo por API depois dele, então vale esperar mais. Com API atrás, a etapa local
 * precisa ser rápida: se demorar ou cair, sai de cena e volta sozinha quando uma sonda responder no prazo.
 */
export function modeloLocal(c: { url: string; modelo: string; unico: boolean; limiteMs?: number }): ModeloLocal {
  const limiteMs = c.limiteMs ?? (c.unico ? LIMITE_IA_MS : LIMITE_LOCAL_MS);
  const base = { chave: 'local', urlBase: c.url, modelo: c.modelo, precos: { entrada: 0, saida: 0 }, tentativas: 0 };
  const cliente = modeloOpenAi({ ...base, limiteMs });
  const paciente = modeloOpenAi({ ...base, limiteMs: 60_000 }); // a primeira carga lê gigabytes do disco
  let pronto = false;
  let emUso = 0;
  let sonda: Promise<number | null> | null = null;
  let proximaSonda = 0;

  const sondar = async (): Promise<number | null> => {
    try {
      await paciente.gerar(pedidoDeSonda());
      const t = Date.now();
      await paciente.gerar(pedidoDeSonda());
      const ms = Date.now() - t;
      pronto = ms <= limiteMs;
      log.info('modelo_local', { modelo: c.modelo, pronto, ms });
      return ms;
    } catch (e) {
      pronto = false;
      log.erro('modelo_local_fora', { modelo: c.modelo, erro: e instanceof Error ? e.message.slice(0, 200) : 'erro' });
      return null;
    }
  };
  const aquecer = () => sonda ??= sondar().finally(() => { sonda = null; proximaSonda = Date.now() + NOVA_SONDA_MS; });

  return {
    id: c.modelo, precos: base.precos, aquecer,
    indisponivel() {
      if (c.unico) return null;
      if (!pronto) {
        if (!sonda && Date.now() >= proximaSonda) void aquecer();
        return 'fora do ar ou carregando';
      }
      return emUso >= SIMULTANEOS ? 'ocupado' : null;
    },
    async gerar(p) {
      emUso++;
      try { return await cliente.gerar(p); } catch (e) { pronto = false; proximaSonda = 0; throw e; } finally { emUso--; }
    },
  };
}
