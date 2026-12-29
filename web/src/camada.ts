import { useSyncExternalStore } from 'react';

/**
 * Janelas abertas, da primeira à última. Com uma janela aberta o navegador trava o resto da página, então o que
 * precisa aparecer por cima (os avisos) tem de ser desenhado dentro da última.
 */
let pilha: HTMLElement[] = [];
const ouvintes = new Set<() => void>();
const mudar = (p: HTMLElement[]) => { pilha = p; ouvintes.forEach((f) => f()); };

export function abrirCamada(e: HTMLElement): () => void {
  mudar([...pilha, e]);
  return () => mudar(pilha.filter((x) => x !== e));
}
export const usarCamada = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => pilha.at(-1) ?? null);
