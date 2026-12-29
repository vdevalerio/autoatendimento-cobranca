import type { Boleto } from '../erp/cliente.ts';
import type { ConsultaErp } from '../erp/consulta.ts';
import { competenciaBr, dataBr, diasEntre, hojeBrasilia } from '../dominio/datas.ts';

export interface BoletoVisto extends Boleto { ref: string; veiculo: string; diasAtraso: number }

/** O último comprovante da conversa, quando ainda dá para responder sobre ele sem uma pessoa. Os outros resultados já foram, ou devem ir, para o atendente. */
export type ComprovanteVisto = 'confere' | 'ja_consta' | 'agendado' | 'conferindo';

/** Tudo que o agente sabe do associado neste turno. Sem identidade confirmada não há de onde tirar dado pessoal. */
export type Situacao =
  | { identidade: 'nenhuma' | 'aguardando_codigo'; hoje: string; comprovante?: ComprovanteVisto }
  | { identidade: 'confirmada'; hoje: string; associadoId: string; nome: string; boletos: BoletoVisto[] | null; propostaAberta: boolean; acordoAtivo: boolean; comprovante?: ComprovanteVisto };

export function verBoletos(boletos: Boleto[], veiculos: { placa: string; modelo: string }[], hoje: string): BoletoVisto[] {
  return boletos.map((b, i) => {
    const v = veiculos.find((x) => x.placa === b.placa);
    return { ...b, ref: `B${i + 1}`, veiculo: `${v?.modelo ?? 'veículo'} final ${b.placa.slice(-3)}`, diasAtraso: Math.max(0, diasEntre(b.vencimento, hoje)) };
  });
}

export async function carregarSituacao(consulta: ConsultaErp, c: {
  associadoId: string | null; nome: string | null; veiculos: { placa: string; modelo: string }[]; aguardandoCodigo: boolean; propostaAberta: boolean; acordoAtivo: boolean; comprovante?: ComprovanteVisto;
}): Promise<Situacao> {
  const hoje = hojeBrasilia();
  if (!c.associadoId) return { identidade: c.aguardandoCodigo ? 'aguardando_codigo' : 'nenhuma', hoje, comprovante: c.comprovante };
  const boletos = await consulta.boletos(c.associadoId).then((bs) => verBoletos(bs, c.veiculos, hoje), () => null);
  return { identidade: 'confirmada', hoje, associadoId: c.associadoId, nome: (c.nome ?? '').split(' ')[0]!, boletos, propostaAberta: c.propostaAberta, acordoAtivo: c.acordoAtivo, comprovante: c.comprovante };
}

/** Vai no fim da conversa, fora do prompt fixo, para não quebrar o cache de prompt. Só o mínimo:
 * primeiro nome e quais boletos existem. Valor fica de fora: o modelo que vê um valor responde com ele, sem juros. */
export function descrever(s: Situacao): string {
  const l = [`Data de hoje: ${dataBr(s.hoje)}`];
  if (s.identidade !== 'confirmada') {
    l.push(s.identidade === 'nenhuma' ? 'Identidade: NÃO confirmada.'
      : 'Identidade: NÃO confirmada. O sistema já avisou sobre o código e está esperando a pessoa digitar.');
  } else {
    l.push(`Identidade: confirmada. Associado(a): ${s.nome}.`);
    if (!s.boletos) l.push('Boletos: sistema da associação fora do ar agora.');
    else if (!s.boletos.length) l.push('Boletos em aberto: nenhum.');
    else {
      l.push('Boletos em aberto:');
      for (const b of s.boletos) {
        l.push(`- ${b.ref}: ${competenciaBr(b.competencia)}, ${b.veiculo}, vencimento ${dataBr(b.vencimento)}, ` +
          `${b.diasAtraso > 0 ? `${b.diasAtraso} dias de atraso` : 'em dia'}`);
      }
    }
    if (s.acordoAtivo) l.push('Já existe um acordo em andamento registrado por este chat.');
    if (s.propostaAberta) l.push('Há uma proposta de parcelamento na tela esperando o associado confirmar.');
  }
  return l.join('\n');
}
