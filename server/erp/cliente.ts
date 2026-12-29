import { log } from '../log.ts';
import { type Centavos, paraCentavos, paraReais } from '../dominio/dinheiro.ts';
import { AcaoBloqueada, type Escrita, gastarPasse, type Passe } from '../seguranca/passe.ts';

export interface Associado { id: string; nome: string; telefone: string; veiculos: { placa: string; modelo: string }[] }
export interface Boleto { id: string; competencia: string; vencimento: string; valorOriginal: Centavos; placa: string }
export interface ValorAtualizado { original: Centavos; multa: Centavos; juros: Centavos; total: Centavos; calculadoEm: string }
export interface SegundaVia { linhaDigitavel: string; urlPdf: string; novoVencimento: string;
  /** Chave no nosso armazém. Sem ela, o PDF está só no endereço do ERP. */
  arquivo?: string }
export interface Pagamento { boletoId: string; valor: Centavos; pagoEm: string }
export interface Acordo { associadoId: string; boletos: string[]; parcelas: number; entrada: Centavos }

/** `naoEnviado`: temos certeza de que o ERP não executou nada. Só nesse caso repetir um POST /acordos é seguro. */
export class ErroErp extends Error {
  constructor(msg: string, readonly status?: number, readonly naoEnviado = false) { super(msg); }
}

// O fornecedor informa picos de até 10 s; cortar antes disso trocaria uma resposta lenta por uma falha.
const LIMITE_MS = 10_500;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tudo que este sistema pode pedir ao ERP. O que não está nesta lista não sai daqui, nem por engano de quem
 * programa. POST /boletos/{id}/baixa fica de fora de propósito: dar baixa é do financeiro.
 */
const ID = '(?!\\.{1,2}/)[\\w.%~-]+';
const ROTAS: Record<'GET' | 'POST', RegExp[]> = {
  GET: [/^\/associados\?cpf=\d{11}$/, new RegExp(`^/associados/${ID}/boletos\\?status=aberto$`), new RegExp(`^/boletos/${ID}/valor-atualizado$`), /^\/pagamentos\?associado_id=[\w.%~-]+$/],
  POST: [new RegExp(`^/boletos/${ID}/segunda-via$`), /^\/acordos$/],
};
/** O endereço e o corpo exatos de cada escrita. O passe é emitido para eles e conferido na hora do envio. */
export const escritaDeSegundaVia = (boletoId: string): Escrita => ({ caminho: `/boletos/${encodeURIComponent(boletoId)}/segunda-via` });
export const escritaDeAcordo = (a: Acordo): Escrita => ({ caminho: '/acordos',
  corpo: { associado_id: a.associadoId, boletos: a.boletos, parcelas: a.parcelas, valor_entrada: paraReais(a.entrada) } });

export class ClienteErp {
  private falhasSeguidas = 0;
  private abertoAte = 0;
  constructor(private readonly url: string) {}

  private async chamar<T>(metodo: 'GET' | 'POST', caminho: string, op: { corpo?: unknown; tentativas: number; passe?: Passe }): Promise<T> {
    if (!ROTAS[metodo]?.some((re) => re.test(caminho))) {
      log.erro('acao_bloqueada', { acao: 'rota do ERP', motivo: 'fora da lista', metodo });
      throw new AcaoBloqueada('rota do ERP', 'fora da lista');
    }
    if (metodo !== 'GET') gastarPasse(op.passe, { caminho, corpo: op.corpo });
    let ultimo: ErroErp = new ErroErp('ERP indisponível');
    for (let t = 1; t <= op.tentativas; t++) {
      // Disjuntor: com o ERP caído, falha na hora em vez de prender cada conversa por 10 s.
      if (Date.now() < this.abertoAte) throw new ErroErp('ERP indisponível (disjuntor aberto)', undefined, true);
      const inicio = Date.now();
      try {
        const r = await fetch(this.url + caminho, {
          method: metodo, signal: AbortSignal.timeout(LIMITE_MS),
          ...(op.corpo !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(op.corpo) }),
        });
        if (r.status >= 500) throw new ErroErp(`ERP respondeu ${r.status}`, r.status);
        this.falhasSeguidas = 0;
        if (!r.ok) throw new ErroErp(`ERP respondeu ${r.status}`, r.status);
        return (await r.json()) as T;
      } catch (e) {
        const recusada = (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED';
        ultimo = e instanceof ErroErp ? e : new ErroErp(e instanceof Error ? e.message : 'falha de rede', undefined, recusada);
        if (ultimo.status && ultimo.status < 500) throw ultimo;
        if (++this.falhasSeguidas >= 6) { this.abertoAte = Date.now() + 10_000; this.falhasSeguidas = 0; }
        // A query leva o CPF: nunca entra no log.
        log.aviso('erp_falha', { metodo, rota: caminho.split('?')[0], tentativa: t, ms: Date.now() - inicio, erro: ultimo.message });
        if (t < op.tentativas) await espera(200 * t + Math.random() * 200);
      }
    }
    throw ultimo;
  }

  async associadoPorCpf(cpf: string): Promise<Associado | null> {
    try {
      const a = await this.chamar<{ id: string; nome: string; telefone: string; veiculos: Associado['veiculos'] }>(
        'GET', `/associados?cpf=${cpf}`, { tentativas: 3 });
      // Data de nascimento e e-mail são descartados aqui: não precisamos deles.
      return { id: a.id, nome: a.nome, telefone: a.telefone, veiculos: a.veiculos };
    } catch (e) {
      if (e instanceof ErroErp && e.status === 404) return null;
      throw e;
    }
  }
  async boletosAbertos(associadoId: string): Promise<Boleto[]> {
    const bs = await this.chamar<{ id: string; competencia: string; vencimento: string; valor_original: number; placa: string; status: string }[]>(
      'GET', `/associados/${encodeURIComponent(associadoId)}/boletos?status=aberto`, { tentativas: 3 });
    return bs.filter((b) => b.status === 'aberto')
      .map((b) => ({ id: b.id, competencia: b.competencia, vencimento: b.vencimento, valorOriginal: paraCentavos(b.valor_original), placa: b.placa }))
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  }
  async valorAtualizado(boletoId: string): Promise<ValorAtualizado> {
    const v = await this.chamar<{ valor_original: number; multa: number; juros: number; total: number; calculado_em: string }>(
      'GET', `/boletos/${encodeURIComponent(boletoId)}/valor-atualizado`, { tentativas: 3 });
    return { original: paraCentavos(v.valor_original), multa: paraCentavos(v.multa), juros: paraCentavos(v.juros),
      total: paraCentavos(v.total), calculadoEm: v.calculado_em };
  }
  async pagamentos(associadoId: string): Promise<Pagamento[]> {
    const ps = await this.chamar<{ boleto_id: string; valor: number; pago_em: string }[]>(
      'GET', `/pagamentos?associado_id=${encodeURIComponent(associadoId)}`, { tentativas: 3 });
    return ps.map((p) => ({ boletoId: p.boleto_id, valor: paraCentavos(p.valor), pagoEm: p.pago_em }))
      .sort((a, b) => b.pagoEm.localeCompare(a.pagoEm));
  }
  /** Repetir é aceitável: no pior caso gera outra 2ª via do mesmo boleto, sem cobrar duas vezes. */
  async segundaVia(boletoId: string, passe: Passe): Promise<SegundaVia> {
    const s = await this.chamar<{ linha_digitavel: string; url_pdf: string; novo_vencimento: string }>(
      'POST', escritaDeSegundaVia(boletoId).caminho, { tentativas: 2, passe });
    return { linhaDigitavel: s.linha_digitavel, urlPdf: s.url_pdf, novoVencimento: s.novo_vencimento };
  }
  /** UMA tentativa, sempre: cada chamada registra um acordo novo e a API não tem consulta para conferir. */
  async registrarAcordo(a: Acordo, passe: Passe): Promise<{ acordoId: string }> {
    const r = await this.chamar<{ acordo_id: string }>('POST', '/acordos', { tentativas: 1, passe, corpo: escritaDeAcordo(a).corpo });
    return { acordoId: r.acordo_id };
  }
}
