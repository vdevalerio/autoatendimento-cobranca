import { digitosVerificadores } from '../server/dominio/cpf.ts';
import { diasEntre, hojeBrasilia, somarDias } from '../server/dominio/datas.ts';

/**
 * Base fictícia de 120 mil associados gerada sob demanda: cada associado é função do seu índice, então
 * o CPF leva ao índice e vice-versa sem tabela em memória. Só o que muda (pagamento, acordo) é guardado.
 */
export const TOTAL_ASSOCIADOS = 120_000;
const PASSO = 7331;

export interface Veiculo { placa: string; modelo: string }
export interface Associado {
  id: string; nome: string; cpf: string; data_nascimento: string; telefone: string; email: string; veiculos: Veiculo[];
}
export interface Boleto {
  id: string; associado_id: string; competencia: string; vencimento: string; valor_original: number;
  status: 'aberto' | 'pago' | 'cancelado'; placa: string;
}
export interface Pagamento { boleto_id: string; valor: number; pago_em: string }

interface Persona extends Associado { atrasos: { dias: number; valor: number; placa: string }[]; pagos?: number[] }

const v = (placa: string, modelo: string): Veiculo => ({ placa, modelo });
const persona = (id: string, nome: string, cpf: string, nasc: string, fone: string, veiculos: Veiculo[],
  atrasos: [number, number, number?][], pagos: number[] = [35, 65]): Persona => ({
  id, nome, cpf, data_nascimento: nasc, telefone: fone, email: `${id}@exemplo.test`, veiculos,
  atrasos: atrasos.map(([dias, valor, i = 0]) => ({ dias, valor, placa: veiculos[i]!.placa })), pagos,
});

/** Personas das conversas do anexo D e dos casos de borda. `dias` negativo = ainda vai vencer. */
export const PERSONAS: Persona[] = [
  persona('marcos', 'Marcos Almeida', '12345678909', '1985-03-14', '62991110001', [v('ABC1D23', 'Volkswagen Gol')], [[3, 189.9]]),
  persona('joana', 'Joana Ferreira', '98765432100', '1990-09-02', '62991110002', [v('DEF2E34', 'Chevrolet Onix')], [[80, 189.9], [50, 189.9], [20, 189.9]], [110]),
  persona('roberto', 'Roberto Lima', '11122233396', '1978-01-20', '62991110003', [v('GHI3F45', 'Toyota Corolla')], [[45, 249.9], [15, 249.9]]),
  persona('carla', 'Carla Souza', '22233344405', '1988-07-07', '62991110004', [v('JKL4G56', 'Fiat Argo'), v('MNO5H67', 'Honda CG 160')], [[2, 179.9, 0], [2, 79.9, 1]]),
  persona('patricia', 'Patrícia Gomes', '33344455508', '1992-11-30', '62991110005', [v('PQR6I78', 'Hyundai HB20')], [[40, 199.9], [10, 199.9]], [70]),
  persona('sergio', 'Sérgio Ramos', '44455566619', '1970-05-05', '62991110006', [v('STU7J89', 'Ford Ka')], [[130, 159.9], [100, 159.9], [70, 159.9], [40, 159.9], [10, 159.9]], []),
  persona('lucia', 'Lúcia Prado', '66677788830', '1995-02-18', '62991110007', [v('VWX8K90', 'Honda Biz')], [[12, 89.9]]),
  persona('antonio', 'Antônio Dias', '77788899941', '1960-12-01', '62991110008', [v('YZA9L01', 'Renault Kwid')], [], [1, 31, 61]),
];

const NOMES = ['Ana', 'Bruno', 'Célia', 'Diego', 'Elaine', 'Fábio', 'Gisele', 'Hugo', 'Iara', 'João', 'Karen', 'Luiz'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Pereira', 'Costa', 'Rocha', 'Martins', 'Barros', 'Teixeira', 'Nunes'];
const MODELOS = ['Fiat Mobi', 'Honda CG 160', 'Hyundai HB20', 'Jeep Renegade', 'Yamaha Fazer 250', 'Chevrolet Onix'];

function gerado(i: number): Persona {
  const base = String(100_000_000 + i * PASSO);
  const n = (k: number, mod: number) => (Math.imul(i + 1, 2654435761 + k * 97) >>> 8) % mod;
  const veiculos = [v(`SIM${n(1, 10)}A${String(i % 100).padStart(2, '0')}`, MODELOS[n(2, MODELOS.length)]!)];
  if (n(3, 6) === 0) veiculos.push(v(`SIM${n(4, 10)}B${String(i % 100).padStart(2, '0')}`, MODELOS[n(5, MODELOS.length)]!));
  const valor = 90 + n(6, 200) + 0.9;
  const emAberto = n(7, 10) < 6 ? 1 : n(7, 10) < 8 ? 2 : 4;
  const atrasos: [number, number, number?][] = [];
  veiculos.forEach((_, iv) => { for (let k = 0; k < emAberto; k++) atrasos.push([k * 30 + n(8, 15) - 7, valor, iv]); });
  return persona(`A${i}`, `${NOMES[n(9, NOMES.length)]} ${SOBRENOMES[n(10, SOBRENOMES.length)]}`,
    base + digitosVerificadores(base), `19${60 + n(11, 40)}-0${1 + n(12, 9)}-1${n(13, 10)}`,
    `6299${String(i).padStart(7, '0')}`, veiculos, atrasos, [emAberto * 30 + 5]);
}

/** Os clientes que já nascem com os PDFs prontos e aparecem no simulador. Os demais ganham o PDF no primeiro pedido. */
export const clientesDaBase = (): Persona[] => [...PERSONAS, ...Array.from({ length: 52 }, (_, i) => gerado(i))];

export function porCpf(cpf: string): Persona | undefined {
  const p = PERSONAS.find((x) => x.cpf === cpf);
  if (p) return p;
  const i = (Number(cpf.slice(0, 9)) - 100_000_000) / PASSO;
  if (!Number.isInteger(i) || i < 0 || i >= TOTAL_ASSOCIADOS) return undefined;
  const a = gerado(i);
  return a.cpf === cpf ? a : undefined;
}

export function porId(id: string): Persona | undefined {
  const p = PERSONAS.find((x) => x.id === id);
  if (p) return p;
  const i = /^A\d+$/.test(id) ? Number(id.slice(1)) : -1;
  return i >= 0 && i < TOTAL_ASSOCIADOS ? gerado(i) : undefined;
}

export const publico = ({ atrasos: _a, pagos: _p, ...a }: Persona): Associado => a;

export function boletosDe(a: Persona, baixados: Set<string>): Boleto[] {
  const hoje = hojeBrasilia();
  const abertos = a.atrasos.map((t, i): Boleto => {
    const vencimento = somarDias(hoje, -t.dias);
    const id = `${a.id}-b${i + 1}`;
    return { id, associado_id: a.id, competencia: vencimento.slice(0, 7), vencimento, valor_original: t.valor,
      status: baixados.has(id) ? 'pago' : 'aberto', placa: t.placa };
  });
  const pagos = (a.pagos ?? []).map((dias, i): Boleto => {
    const vencimento = somarDias(hoje, -dias);
    return { id: `${a.id}-p${i + 1}`, associado_id: a.id, competencia: vencimento.slice(0, 7), vencimento,
      valor_original: a.atrasos[0]?.valor ?? 149.9, status: 'pago', placa: a.veiculos[0]!.placa };
  });
  return [...abertos, ...pagos];
}

export function acharBoleto(id: string, baixados: Set<string>): Boleto | undefined {
  const dono = porId(id.replace(/-[bp]\d+$/, ''));
  return dono && boletosDe(dono, baixados).find((b) => b.id === id);
}

/** Tabela de encargos (C4): multa de 2% e juros de 1% ao mês, pro rata die (mês comercial de 30 dias). */
export function atualizar(b: Boleto) {
  const dias = Math.max(0, diasEntre(b.vencimento, hojeBrasilia()));
  const r = (x: number) => Math.round(x * 100) / 100;
  const multa = dias > 0 ? r(b.valor_original * 0.02) : 0;
  const juros = r(b.valor_original * 0.01 * (dias / 30));
  return { valor_original: b.valor_original, multa, juros, total: r(b.valor_original + multa + juros), calculado_em: new Date().toISOString() };
}
