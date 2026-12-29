import { createHash } from 'node:crypto';
import { dataBr, hojeBrasilia } from '../server/dominio/datas.ts';
import { codigoDe } from './boletos.ts';
import type { Boleto } from './dados.ts';
import { Folha } from './pdf.ts';

export interface Pago { linha: string; valor: number; dia: string; autenticacao: string; agendado?: boolean; extra?: string }
const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;

/** Comprovante de um banco que não existe, para testar a leitura. */
export function desenharComprovante(p: Pago): Buffer {
  const f = new Folha(), E = 60;
  f.ret(40, 34, 515, 20, '0.72 0.11 0.11').texto(48, 47.5, 'DOCUMENTO FICTÍCIO, FEITO PARA DEMONSTRAÇÃO.', { negrito: true, cor: '1 1 1' });
  f.texto(E, 100, p.agendado ? 'Comprovante de agendamento' : 'Comprovante de pagamento', { tam: 18, negrito: true }).texto(E, 122, 'Banco fictício', { tam: 11 });
  const campos: [string, string][] = [['Valor pago', reais(p.valor)], [p.agendado ? 'Pagamento previsto para' : 'Data do pagamento', dataBr(p.dia)], ['Favorecido', 'Associação de Proteção Veicular (fictícia)'],
    ['Linha digitável', p.linha], ['Autenticação', p.autenticacao], ...(p.extra ? [['Observação', p.extra] as [string, string]] : [])];
  campos.forEach(([r, v], i) => { const y = 170 + i * 52; f.texto(E, y, r, { tam: 10, cor: '0.35 0.35 0.35' }).texto(E, y + 18, v, { tam: 13, negrito: true }).linha(E, y + 28, 535, y + 28); });
  return f.pdf('Comprovante fictício');
}

/** O boleto original pago hoje, pelo valor impresso nele. */
export function pagoHoje(b: Boleto): Pago {
  return { linha: codigoDe(b, b.vencimento, b.valor_original).linha, valor: b.valor_original, dia: hojeBrasilia(), autenticacao: createHash('sha256').update(`pago|${b.id}|${b.vencimento}`).digest('hex').slice(0, 24).toUpperCase() };
}
