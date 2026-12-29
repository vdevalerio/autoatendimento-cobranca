import { useId, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { podeAnimar } from './movimento.ts';

const raiz = document.documentElement;
const sistema = matchMedia('(prefers-color-scheme: dark)');
const ouvintes = new Set<() => void>();
const avisar = () => { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', escuro() ? '#1d1c2b' : '#ffe9a8'); ouvintes.forEach((f) => f()); };
const escuro = () => (raiz.dataset.theme ? raiz.dataset.theme === 'dark' : sistema.matches);
sistema.addEventListener('change', avisar);
avisar();

let atual: ViewTransition | null = null;
/** A luz da página muda por igual, sem borda correndo pela tela: quem conta o que mudou é o sol que vira lua no botão. */
function trocar(): void {
  const paraEscuro = !escuro();
  const mudar = () => {
    raiz.dataset.theme = paraEscuro ? 'dark' : 'light';
    try { localStorage.setItem('tema', paraEscuro ? 'escuro' : 'claro'); } catch { /* navegação privada */ }
    flushSync(avisar);
  };
  if (!document.startViewTransition || !podeAnimar()) return mudar();
  raiz.dataset.troca = '';
  const t = atual = document.startViewTransition(mudar);
  t.ready.catch(() => { /* outra troca começou por cima */ });
  void t.finished.finally(() => { if (atual === t) delete raiz.dataset.troca; });
}

export function BotaoTema() {
  const noite = useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, escuro);
  const corte = useId();
  const nome = noite ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <button type="button" className={`icone sol-lua ${noite ? 'noite' : ''}`} aria-label={nome} title={nome} onClick={trocar}>
      <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
        <mask id={corte}><rect width="24" height="24" fill="#fff" /><circle className="sombra-lua" cx="17" cy="7" r="7" fill="#000" /></mask>
        <circle className="astro" cx="12" cy="12" r="8.5" mask={`url(#${corte})`} />
        <path className="raios" d="M12 1.8v2.4 M12 19.8v2.4 M1.8 12h2.4 M19.8 12h2.4 M4.8 4.8l1.7 1.7 M17.5 17.5l1.7 1.7 M4.8 19.2l1.7-1.7 M17.5 6.5l1.7-1.7" />
      </svg>
    </button>
  );
}
