export function soDigitos(s: string): string {
  return s.replace(/\D/g, '');
}

export function digitosVerificadores(base: string): string {
  const dv = (s: string) => {
    let soma = 0;
    for (let i = 0; i < s.length; i++) soma += Number(s[i]) * (s.length + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? '0' : String(r);
  };
  const d1 = dv(base);
  return d1 + dv(base + d1);
}

export function cpfValido(cpf: string): boolean {
  const d = soDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  return digitosVerificadores(d.slice(0, 9)) === d.slice(9);
}

// Aceita 123.456.789-09, 123 456 789 09 e 12345678909, mas não um trecho de um número maior.
const PADRAO_CPF = /(?<![\d])(\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2})(?![\d])/g;

export interface LeituraCpf {
  textoSemCpf: string;
  /** Texto que pode ser gravado e enviado ao modelo: o CPF vira um marcador. */
  textoSeguro: string;
  cpfs: string[];
}

export function lerCpf(texto: string): LeituraCpf {
  const cpfs: string[] = [];
  for (const m of texto.matchAll(PADRAO_CPF)) cpfs.push(soDigitos(m[1]!));
  return {
    cpfs,
    textoSeguro: texto.replace(PADRAO_CPF, '[CPF informado]').trim(),
    textoSemCpf: texto.replace(PADRAO_CPF, ' ').replace(/\s+/g, ' ').trim(),
  };
}
