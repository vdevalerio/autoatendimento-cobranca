import type { Boleto, ClienteErp, ValorAtualizado } from './cliente.ts';
import { hojeBrasilia } from '../dominio/datas.ts';
import { limitador } from './limitador.ts';

const VALIDADE_MS = 5 * 60_000;
type Item = { em: number; dia: string; valor: Promise<unknown> };

/**
 * Leituras do ERP com cache curto em memória e pedidos iguais agrupados. A chave inclui o dia porque
 * juros mudam por dia. O cache começa a ser aquecido assim que o CPF é achado: o tempo que a pessoa
 * leva para digitar o código esconde a lentidão do ERP. Nada dele é mostrado antes do código.
 */
export class ConsultaErp {
  private cache = new Map<string, Item>();
  private limite = limitador(20);
  constructor(readonly erp: ClienteErp) {}

  private lembrar<T>(chave: string, buscar: () => Promise<T>, novo = false): Promise<T> {
    const dia = hojeBrasilia();
    const atual = this.cache.get(chave);
    if (!novo && atual && atual.dia === dia && Date.now() - atual.em < VALIDADE_MS) return atual.valor as Promise<T>;
    const valor = this.limite(buscar);
    const item = { em: Date.now(), dia, valor };
    this.cache.set(chave, item);
    valor.catch(() => { if (this.cache.get(chave) === item) this.cache.delete(chave); });
    if (this.cache.size > 20_000) {
      for (const [k, i] of this.cache) if (Date.now() - i.em > VALIDADE_MS) this.cache.delete(k);
    }
    return valor;
  }

  boletos(associadoId: string, novo = false): Promise<Boleto[]> {
    return this.lembrar(`b:${associadoId}`, () => this.erp.boletosAbertos(associadoId), novo);
  }
  valor(boletoId: string, novo = false): Promise<ValorAtualizado> {
    return this.lembrar(`v:${boletoId}`, () => this.erp.valorAtualizado(boletoId), novo);
  }
  aquecer(associadoId: string): void {
    this.boletos(associadoId).then((bs) => Promise.allSettled(bs.map((b) => this.valor(b.id)))).catch(() => {});
  }
}
