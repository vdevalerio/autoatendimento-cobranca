/** DDD e número, sem o 55. O nono dígito é completado: o cadastro e o WhatsApp nem sempre o trazem. */
export function telefoneBr(t: string): string | null {
  const d = t.replace(/\D/g, '');
  if (d.length === 11) return d;
  if (d.length !== 10) return null;
  return /[6-9]/.test(d[2]!) ? `${d.slice(0, 2)}9${d.slice(2)}` : d;
}
export function mesmoTelefone(a: string, b: string): boolean {
  const x = telefoneBr(a);
  return !!x && x === telefoneBr(b);
}
