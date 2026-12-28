import { type AnchorHTMLAttributes, useSyncExternalStore } from 'react';

const assinar = (f: () => void) => { addEventListener('popstate', f); return () => removeEventListener('popstate', f); };
export const useCaminho = () => useSyncExternalStore(assinar, () => location.pathname.replace(/(.)\/$/, '$1'));

export function ir(para: string, trocar = false): void {
  history[trocar ? 'replaceState' : 'pushState'](null, '', para);
  dispatchEvent(new PopStateEvent('popstate'));
}
/** Link de verdade: abre em outra aba com Ctrl e funciona com o botão do meio. */
export function Link({ href, onClick, ...resto }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a href={href} {...resto} onClick={(e) => { onClick?.(e); if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); ir(href); }} />;
}
