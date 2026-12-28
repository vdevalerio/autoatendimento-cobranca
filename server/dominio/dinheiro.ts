/** Todo valor interno é inteiro em centavos. Reais com ponto flutuante só existem na borda do ERP. */
export type Centavos = number;

export const paraCentavos = (reais: number): Centavos => Math.round(reais * 100);
export const paraReais = (c: Centavos): number => c / 100;

export function formatar(c: Centavos): string {
  const [inteiro, dec] = (Math.abs(c) / 100).toFixed(2).split('.');
  return `${c < 0 ? '-' : ''}R$ ${inteiro!.replace(/\B(?=(\d{3})+$)/g, '.')},${dec}`;
}
