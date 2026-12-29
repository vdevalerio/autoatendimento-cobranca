import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { avisar } from './avisos.tsx';
import { abrirCamada } from './camada.ts';
import { podeAnimar } from './movimento.ts';

const TRACOS = {
  chamados: 'M4 5h16v11H9l-5 4z M8 9h8 M8 12.5h5', indicadores: 'M4 20h16 M7 20v-7 M12 20V5 M17 20v-10', ia: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16v4 M17 18h4',
  modelos: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4.2 7.6L12 12l7.8-4.4 M12 12v9',
  equipe: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7z M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6 M16 4.3a3.5 3.5 0 010 6.4 M18 14.4c2.2.9 3.5 2.9 3.5 5.6', perfis: 'M12 3l7 2.5v5.5c0 4.6-2.9 8-7 10-4.1-2-7-5.4-7-10V5.5z M9 12l2.2 2.2L15.2 10',
  canais: 'M12 14a2 2 0 100-4 2 2 0 000 4z M8.2 15.8a5.4 5.4 0 010-7.6 M15.8 8.2a5.4 5.4 0 010 7.6 M5.3 18.7a9.5 9.5 0 010-13.4 M18.7 5.3a9.5 9.5 0 010 13.4',
  recolher: 'M4 5h16v14H4z M9.5 5v14 M16 9.5L13.5 12l2.5 2.5', sair: 'M10 4H5v16h5 M14 8l4 4-4 4 M18 12H9', chave: 'M8 20a4 4 0 100-8 4 4 0 000 8z M10.8 13.2L20 4 M15.5 8.5l3 3 M18 6l2.5 2.5', mais: 'M12 5v14 M5 12h14', editar: 'M4 20h4L19 9l-4-4L4 16z',
  filtro: 'M4 6.5h16 M7 12h10 M10 17.5h4', copiar: 'M9 9h11v11H9z M5 15H4V4h11v1', lixo: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13', voltar: 'M15 5l-7 7 7 7', ir: 'M4 12h15 M13 6l6 6-6 6', clipe: 'M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7L9.8 17a1.7 1.7 0 01-2.4-2.4l7.4-7.4',
  alerta: 'M12 4l9 16H3z M12 10v4.5 M12 17.2v.1', fechar: 'M6 6l12 12 M18 6L6 18', notificacoes: 'M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15z M10 21h4', registros: 'M12 21a9 9 0 100-18 9 9 0 000 18z M12 7v5.2l3.4 2',
  documentacao: 'M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z M12 6.5V20',
  certo: 'M5 12.5l4.5 4.5L19 7.5', cadeado: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 017 0v3', busca: 'M11 18a7 7 0 100-14 7 7 0 000 14z M16 16l4.5 4.5', olho: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M12 14.8a2.8 2.8 0 100-5.6 2.8 2.8 0 000 5.6z',
  microfone: 'M12 14.5a3 3 0 003-3v-5a3 3 0 00-6 0v5a3 3 0 003 3z M5.5 11.5a6.5 6.5 0 0013 0 M12 18v3',
  pausa: 'M8 5v14 M16 5v14', tocar: 'M7 4.5l12 7.5-12 7.5z', pessoa: 'M12 12a4 4 0 100-8 4 4 0 000 8z M4.5 20.5c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5', boleto: 'M4 5v14 M8 5v14 M11 5v14 M15 5v14 M18 5v14 M20.5 5v14', dinheiro: 'M3 6.5h18v11H3z M12 14.8a2.8 2.8 0 100-5.6 2.8 2.8 0 000 5.6z', parcelas: 'M5 5h14v15H5z M5 9.5h14 M9 3v4 M15 3v4', fone: 'M4 15v-3a8 8 0 0116 0v3 M4 14h3.5v6H4z M16.5 14H20v6h-3.5z', celular: 'M7 3h10v18H7z M11 18h2',
} as const;
export type NomeIcone = keyof typeof TRACOS;
export const Icone = ({ nome }: { nome: NomeIcone }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={TRACOS[nome]} /></svg>;

export const iniciais = (n: string) => n.trim().split(/\s+/).filter((_, i, a) => i === 0 || i === a.length - 1).map((p) => p[0]!.toUpperCase()).join('');
export const Avatar = ({ nome, cor = 'cinza' }: { nome: string | null; cor?: string }) => <span className={`avatar cor-${cor}`} aria-hidden="true">{nome ? iniciais(nome) : '?'}</span>;
export const Selo = ({ cor, children }: { cor: string; children: ReactNode }) => <span className={`perfil cor-${cor}`}>{children}</span>;

/**
 * Janela com título fixo em cima; só o meio rola. Clicar fora fecha, com duas proteções: o que já foi digitado num
 * formulário pede um segundo clique, e `segurar` diz por que esta janela não fecha por um clique fora.
 */
export function Modal({ titulo, aoFechar, children, largo, segurar }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean; segurar?: string | false }) {
  const ref = useRef<HTMLDialogElement>(null);
  const comecouFora = useRef(false), digitou = useRef(false), avisou = useRef(false);
  const clicouFora = () => {
    if (segurar) return avisar(segurar);
    if (digitou.current && !avisou.current) { avisou.current = true; return avisar('O que você digitou será perdido. Clique fora de novo para fechar.'); }
    aoFechar();
  };
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const sairDaCamada = abrirCamada(d);
    d.querySelector<HTMLElement>('form :is(input:not([type="radio"], [type="checkbox"]), textarea)')?.focus();
    return () => {
      sairDaCamada();
      // quem fecha é a tela, que tira o elemento na hora: uma cópia sem função faz a saída
      if (podeAnimar()) { const c = d.cloneNode(true) as HTMLElement; c.inert = true; c.classList.add('saindo'); c.querySelector('.avisos')?.remove(); document.body.append(c); setTimeout(() => c.remove(), 180); }
      d.close();
    };
  }, []);
  return (
    <dialog ref={ref} className={`modal ${largo ? 'largo' : ''}`} aria-label={titulo} onCancel={(e) => { e.preventDefault(); aoFechar(); }}
      onInput={(e) => { if ((e.target as Element).closest('form')) { digitou.current = true; avisou.current = false; } }}
      onPointerDown={(e) => { comecouFora.current = e.target === e.currentTarget; }} onClick={(e) => { if (comecouFora.current && e.target === e.currentTarget) clicouFora(); }}>
      <header><h2>{titulo}</h2><button type="button" className="icone" aria-label="Fechar" onClick={aoFechar}><Icone nome="fechar" /></button></header>
      <div className="modal-corpo">{children}</div>
    </dialog>
  );
}

export function CampoSenha({ rotulo, nome, novo, aoFocar }: { rotulo: string; nome: string; novo?: boolean; aoFocar?: (dentro: boolean) => void }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="campo">{rotulo}
      <span className="com-botao">
        <input name={nome} type={ver ? 'text' : 'password'} required minLength={novo ? 10 : undefined} autoComplete={novo ? 'new-password' : 'current-password'} onFocus={() => aoFocar?.(!ver)} onBlur={() => aoFocar?.(false)} />
        <button type="button" className="icone" aria-label={ver ? 'Esconder senha' : 'Mostrar senha'} aria-pressed={ver} onClick={() => setVer(!ver)}><Icone nome="olho" /></button>
      </span>
    </label>
  );
}

/** Erro de carregamento, sempre com saída. */
export const Falha = ({ texto, tentar }: { texto: string; tentar: () => unknown }) => <div className="faixa alerta com-saida" role="alert"><p>{texto}</p><button type="button" className="botao pequeno fantasma" onClick={() => void tentar()}>Tentar de novo</button></div>;

const formato = new Intl.NumberFormat('pt-BR');
/** Conta até o valor quando ele aparece ou muda. */
export function Numero({ valor, formatar = (n) => formato.format(Math.round(n)) }: { valor: number; formatar?: (n: number) => string }) {
  const [n, setN] = useState(() => (podeAnimar() ? 0 : valor));
  const atual = useRef(n);
  useEffect(() => {
    const de = atual.current, inicio = performance.now();
    let quadro = 0;
    const passo = (t: number) => { const k = podeAnimar() ? Math.min(1, Math.max(0, t - inicio) / 700) : 1; atual.current = k === 1 ? valor : de + (valor - de) * (1 - (1 - k) ** 3); setN(atual.current); if (k < 1) quadro = requestAnimationFrame(passo); };
    if (de !== valor) quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor]);
  return <>{formatar(n)}</>;
}

/** Mantém o fim da conversa à vista quando a área encolhe, como ao abrir o teclado do celular, sem puxar quem rolou para ler. */
export function usarFimAVista(dentro: RefObject<HTMLElement | null>, chave: unknown) {
  useEffect(() => {
    const area = dentro.current?.parentElement;
    if (!area) return;
    let noFim = true;
    const olhar = () => { noFim = area.scrollHeight - area.scrollTop - area.clientHeight < 60; };
    const o = new ResizeObserver(() => { if (noFim) area.scrollTop = area.scrollHeight; });
    area.addEventListener('scroll', olhar, { passive: true }); o.observe(area);
    return () => { area.removeEventListener('scroll', olhar); o.disconnect(); };
  }, [dentro, chave]);
}
