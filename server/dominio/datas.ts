/** Datas de negócio são 'AAAA-MM-DD' no fuso de Brasília; nunca usamos o fuso do servidor. */
export function hojeBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
}

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);

export function diasEntre(de: string, ate: string): number {
  return Math.round((utc(ate) - utc(de)) / 86_400_000);
}

export function somarDias(d: string, n: number): string {
  return new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Soma meses mantendo o dia; se o mês for mais curto, usa o último dia dele. */
export function somarMeses(d: string, n: number): string {
  const [a, m, dia] = d.split('-').map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

export const dataBr = (d: string): string => d.slice(0, 10).split('-').reverse().join('/');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];
/** '2026-12' -> 'dezembro/2026' */
export function competenciaBr(c: string): string {
  const [a, m] = c.split('-');
  return `${MESES[Number(m) - 1] ?? m}/${a}`;
}
