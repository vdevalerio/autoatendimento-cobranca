import { type Centavos, formatar } from './dinheiro.ts';
import { somarMeses } from './datas.ts';

/**
 * Regras como dado, com vigência. A política de 2025 fica registrada porque explica o "6x sem entrada"
 * que ainda aparece no FAQ, mas quem decide é sempre a versão vigente na data.
 */
export interface Politica {
  id: string;
  vigenteDesde: string;
  maxParcelas: number;
  entradaMinimaPct: number;
  parcelaMinima: Centavos;
  permiteAcordoSimultaneo: boolean;
}

export const POLITICAS: Politica[] = [
  { id: '2025', vigenteDesde: '2025-01-01', maxParcelas: 6, entradaMinimaPct: 0, parcelaMinima: 80_00, permiteAcordoSimultaneo: true },
  { id: '2026', vigenteDesde: '2026-03-01', maxParcelas: 4, entradaMinimaPct: 30, parcelaMinima: 100_00, permiteAcordoSimultaneo: false },
];

/** Art. 15: acima disso o associado é desligado; renegociar passa a ser decisão humana. */
export const DIAS_DESLIGAMENTO = 90;
/** Art. 12 */
export const DIAS_SUSPENSAO = 30;

export function politicaVigente(hoje: string): Politica {
  const vigentes = POLITICAS.filter((p) => p.vigenteDesde <= hoje);
  const p = vigentes.sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0];
  if (!p) throw new Error(`Sem política de parcelamento vigente em ${hoje}`);
  return p;
}

export interface Parcela { numero: number; valor: Centavos; vencimento: string; entrada: boolean }
export interface Plano { vezes: number; total: Centavos; entrada: Centavos; parcelas: Parcela[] }
export type Recusa = { recusa: string };

/**
 * "4x" = entrada + 3 parcelas, como o atendente faz na conversa D3 (R$ 183,71 + 3 de R$ 142,89).
 * A entrada também respeita a parcela mínima: ela é uma das vezes, e 30% é piso, não teto.
 */
export function montarPlano(
  total: Centavos, vezes: number, hoje: string, politica: Politica, entradaPedida?: Centavos,
): Plano | Recusa {
  if (!Number.isInteger(vezes) || vezes < 2) return { recusa: 'O parcelamento começa em 2 vezes (entrada + 1 parcela).' };
  if (vezes > politica.maxParcelas) return { recusa: `Hoje o parcelamento vai até ${politica.maxParcelas} vezes, contando a entrada.` };

  const minima = Math.max(Math.ceil((total * politica.entradaMinimaPct) / 100), politica.parcelaMinima);
  if (entradaPedida !== undefined && entradaPedida < minima) {
    return { recusa: `A entrada mínima para esse débito é de ${formatar(minima)}.` };
  }
  const entrada = entradaPedida ?? minima;
  const resto = total - entrada;
  const n = vezes - 1;
  const base = Math.floor(resto / n);
  if (base < politica.parcelaMinima) {
    return { recusa: `Em ${vezes} vezes a parcela ficaria abaixo do mínimo de ${formatar(politica.parcelaMinima)}.` };
  }
  const parcelas: Parcela[] = [{ numero: 1, valor: entrada, vencimento: hoje, entrada: true }];
  for (let i = 1; i <= n; i++) {
    // Os centavos que sobram da divisão vão na última, para a soma fechar exatamente no total.
    parcelas.push({ numero: i + 1, valor: i === n ? resto - base * (n - 1) : base, vencimento: somarMeses(hoje, i), entrada: false });
  }
  return { vezes, total, entrada, parcelas };
}

export function planosPossiveis(total: Centavos, hoje: string, politica: Politica): Plano[] {
  const planos: Plano[] = [];
  for (let v = 2; v <= politica.maxParcelas; v++) {
    const p = montarPlano(total, v, hoje, politica);
    if (!('recusa' in p)) planos.push(p);
  }
  return planos;
}
