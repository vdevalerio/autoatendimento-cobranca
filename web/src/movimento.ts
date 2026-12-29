import { useSyncExternalStore } from 'react';

/** Uma escolha só para toda animação contínua: a cena da entrada e o fundo do painel. Quem pede menos movimento no sistema começa com tudo parado. */
const ler = () => { try { const s = localStorage.getItem('animacao'); if (s) return s === 'ligada'; } catch { /* sem armazenamento */ } return !matchMedia('(prefers-reduced-motion: reduce)').matches; };
let ligado = ler();
const ouvintes = new Set<() => void>();
const marcar = () => document.documentElement.toggleAttribute('data-parado', !ligado);
marcar();

export const emMovimento = () => ligado;
export const usarMovimento = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, emMovimento);
export function ligarMovimento(v: boolean): void {
  ligado = v;
  try { localStorage.setItem('animacao', v ? 'ligada' : 'parada'); } catch { /* sem armazenamento */ }
  marcar(); ouvintes.forEach((f) => f());
}
/** Movimento que só confirma uma ação segue a preferência do sistema, além do botão de pausa. */
export const podeAnimar = () => ligado && !matchMedia('(prefers-reduced-motion: reduce)').matches;
