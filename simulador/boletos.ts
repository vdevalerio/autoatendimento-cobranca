import { createHash } from 'node:crypto';
import type { Armazem } from '../server/arquivos/armazem.ts';
import { competenciaBr, dataBr, diasEntre, hojeBrasilia, somarDias } from '../server/dominio/datas.ts';
import { atualizar, type Boleto, boletosDe, clientesDaBase, porId } from './dados.ts';
import { Folha } from './pdf.ts';

const TIPO = 'application/pdf';
const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;

function modulo10(d: string): number {
  const soma = [...d].reverse().reduce((s, c, i) => { const x = Number(c) * (i % 2 ? 1 : 2); return s + (x > 9 ? x - 9 : x); }, 0);
  return (10 - (soma % 10)) % 10;
}
function modulo11(d: string): number {
  const r = 11 - ([...d].reverse().reduce((s, c, i) => s + Number(c) * (2 + (i % 8)), 0) % 11);
  return r === 0 || r > 9 ? 1 : r;
}

/** Formato Febraban, com os dígitos verificadores certos. O banco 999 não existe: ninguém paga por engano. */
export function codigoDe(b: Boleto, vencimento: string, valor: number): { barras: string; linha: string } {
  const livre = `9${(BigInt(`0x${createHash('sha256').update(`${b.id}|${b.vencimento}`).digest('hex')}`) % 10n ** 24n).toString().padStart(24, '0')}`;
  // o fator tem quatro dígitos e recomeçou em 1000 no dia 22/02/2025
  const fator = String(((diasEntre('1997-10-07', vencimento) - 1000) % 9000) + 1000);
  const fim = fator + String(Math.round(valor * 100)).padStart(10, '0'), dv = modulo11(`9999${fim}${livre}`);
  const campo = (d: string) => { const c = d + modulo10(d); return `${c.slice(0, 5)}.${c.slice(5)}`; };
  return { barras: `9999${dv}${fim}${livre}`, linha: `${campo(`9999${livre.slice(0, 5)}`)} ${campo(livre.slice(5, 15))} ${campo(livre.slice(15))} ${dv} ${fim}` };
}

const ITF = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];
function barras(f: Folha, x: number, y: number, digitos: string): void {
  let preta = true;
  const faixa = (larga: boolean) => { const l = larga ? 2.4 : 0.8; if (preta) f.ret(x, y, l, 37); x += l; preta = !preta; };
  for (let i = 0; i < 4; i++) faixa(false);
  for (let i = 0; i < digitos.length; i += 2) {
    const [a, b] = [ITF[Number(digitos[i])]!, ITF[Number(digitos[i + 1])]!];
    for (let k = 0; k < 5; k++) { faixa(a[k] === 'w'); faixa(b[k] === 'w'); }
  }
  faixa(true); faixa(false); faixa(false);
}

interface Emissao { boleto: Boleto; vencimento: string; multa: number; juros: number; total: number; segundaVia: boolean }

export function desenhar(e: Emissao): Buffer {
  const { boleto: b } = e, a = porId(b.associado_id)!, { linha, barras: digitos } = codigoDe(b, e.vencimento, e.total);
  const veiculo = a.veiculos.find((v) => v.placa === b.placa), f = new Folha(), E = 40, D = 555;
  const cpf = a.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'), numero = b.id.toUpperCase();
  f.texto(120, 610, 'FICTÍCIO', { tam: 110, negrito: true, cor: '0.93 0.93 0.93', giro: 0.75 });
  f.ret(E, 34, D - E, 20, '0.72 0.11 0.11').texto(E + 8, 47.5, 'DOCUMENTO FICTÍCIO, FEITO PARA DEMONSTRAÇÃO. NÃO PAGUE.', { negrito: true, cor: '1 1 1' });
  f.texto(E, 84, 'Associação de Proteção Veicular (fictícia)', { tam: 14, negrito: true });
  f.texto(E, 100, `Mensalidade de ${competenciaBr(b.competencia)}${e.segundaVia ? ' - 2ª via' : ''}`, { tam: 11 });

  const campo = (x: number, y: number, rotulo: string, valor: string, o: { direita?: boolean; negrito?: boolean } = {}) => {
    f.texto(x + 4, y + 10, rotulo, { tam: 6.5, cor: '0.35 0.35 0.35' });
    f.texto(o.direita ? D - 4 : x + 4, y + 23, valor, { tam: 10, ...o });
  };
  const ficha = (y: number, alturas: [string, string, string, string, string, string][], comBarras: boolean) => {
    f.texto(E, y - 8, '999-9', { tam: 14, negrito: true }).texto(E + 52, y - 8, 'Banco fictício', { tam: 9 });
    f.texto(218, y - 8, linha, { tam: 10.5, negrito: true });
    f.linha(E, y, D, y);
    alturas.forEach(([r1, v1, r2, v2, r3, v3], i) => {
      const t = y + i * 28;
      campo(E, t, r1, v1); if (r2) campo(290, t, r2, v2); campo(430, t, r3, v3, { direita: true, negrito: r3 === 'Valor a pagar' || r3 === 'Vencimento' });
      f.linha(E, t + 28, D, t + 28).linha(430, t, 430, t + 28); if (r2) f.linha(290, t, 290, t + 28);
    });
    const fim = y + alturas.length * 28;
    f.linha(E, y, E, fim).linha(D, y, D, fim);
    if (comBarras) barras(f, E, fim + 14, digitos);
  };
  const linhas: [string, string, string, string, string, string][] = [
    ['Beneficiário', 'Associação de Proteção Veicular (fictícia)', 'Número do boleto', numero, 'Vencimento', dataBr(e.vencimento)],
    ['Pagador', a.nome, 'CPF', cpf, 'Valor original', reais(b.valor_original)],
    ['Veículo', `${veiculo?.modelo ?? ''}, placa ${b.placa}`, 'Vencimento original', dataBr(b.vencimento), 'Multa e juros', reais(e.multa + e.juros)],
    ['Instruções', e.segundaVia ? 'Valor já atualizado, válido até o vencimento.' : 'Multa de 2% e juros de 1% ao mês após o vencimento.', '', '', 'Valor a pagar', reais(e.total)],
  ];
  f.texto(E, 134, 'Recibo do pagador', { tam: 8, negrito: true }); ficha(168, linhas, false);
  f.linha(E, 310, D, 310, true).texto(E, 330, 'Ficha de compensação', { tam: 8, negrito: true }); ficha(364, linhas, true);
  return f.pdf(`Boleto ${numero}, ${competenciaBr(b.competencia)}`);
}

/** Uma pasta por associado e por boleto. A data no nome separa emissões: um PDF já entregue nunca muda. */
const pasta = (b: Boleto) => `boletos/${b.associado_id}/${b.id}`;

async function guardarSeFalta(ar: Armazem, chave: string, fazer: () => Buffer): Promise<string> {
  if (!(await ar.existe(chave))) await ar.guardar(chave, fazer(), TIPO);
  return chave;
}
/** O boleto como foi emitido, antes de qualquer atraso. */
export const emitirOriginal = (ar: Armazem, b: Boleto): Promise<string> => guardarSeFalta(ar, `${pasta(b)}/original-${b.vencimento}.pdf`,
  () => desenhar({ boleto: b, vencimento: b.vencimento, multa: 0, juros: 0, total: b.valor_original, segundaVia: false }));

/** Ainda não venceu: a 2ª via é o próprio original. Venceu: sai outro, com encargos e vencimento novo. */
export async function emitirSegundaVia(ar: Armazem, b: Boleto): Promise<{ chave: string; linha: string; vencimento: string }> {
  const hoje = hojeBrasilia();
  if (b.vencimento >= hoje) return { chave: await emitirOriginal(ar, b), linha: codigoDe(b, b.vencimento, b.valor_original).linha, vencimento: b.vencimento };
  const { multa, juros, total } = atualizar(b), vencimento = somarDias(hoje, 3);
  const chave = await guardarSeFalta(ar, `${pasta(b)}/2via-${hoje}.pdf`, () => desenhar({ boleto: b, vencimento, multa, juros, total, segundaVia: true }));
  return { chave, linha: codigoDe(b, vencimento, total).linha, vencimento };
}

/** Deixa prontos os PDFs de todos os clientes da base, abertos e pagos. Repetir só cria o que falta. */
export async function semearBase(ar: Armazem): Promise<{ clientes: number; boletos: number }> {
  const clientes = clientesDaBase(), boletos = clientes.flatMap((c) => boletosDe(c, new Set()));
  for (const b of boletos) await emitirOriginal(ar, b);
  return { clientes: clientes.length, boletos: boletos.length };
}
