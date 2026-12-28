import { useEffect, useRef, useState } from 'react';
import { Icone } from './pecas.tsx';

export type Humor = 'normal' | 'erro' | 'feliz';

/** Só a cabeça. É a mesma pessoa na entrada, no avatar do chat e nas telas vazias. */
function Cabeca() {
  return (
    <g className="cabeca">
      <path className="m-cabelo" d="M184 196c-8-62 20-94 58-94 40 0 64 32 54 96 0 16-4 30-10 40H194c-6-12-10-26-10-42z" />
      <circle className="m-pele-2" cx="191" cy="198" r="11" /><circle className="m-pele-2" cx="289" cy="198" r="11" />
      <path className="m-pele" d="M192 178c0-32 20-48 48-48s48 16 48 48v22c0 32-22 50-48 50s-48-18-48-50z" />
      <path className="m-cabelo" d="M190 184c0-40 20-62 52-62 30 0 48 22 48 60-14-6-24-18-28-32-14 20-40 32-72 34z" />
      <g className="sobrancelhas"><path d="M209 176q10-7 20-2" /><path d="M252 174q10-5 20 2" /></g>
      <g className="olhos"><g className="piscar">
        <ellipse className="m-branco" cx="219" cy="194" rx="9.5" ry="10.5" /><ellipse className="m-branco" cx="261" cy="194" rx="9.5" ry="10.5" />
        <g className="pupilas"><circle cx="219" cy="195" r="5.5" /><circle cx="261" cy="195" r="5.5" /><circle className="m-branco" cx="221" cy="193" r="1.8" /><circle className="m-branco" cx="263" cy="193" r="1.8" /></g>
      </g></g>
      <circle className="m-corado" cx="206" cy="213" r="7" /><circle className="m-corado" cx="274" cy="213" r="7" />
      <path className="m-nariz" d="M240 201q-4 9 2 10" />
      <path className="boca normal" d="M225 223q15 13 30 0" />
      <path className="boca feliz" d="M222 220q18 5 36 0-3 19-18 19t-18-19z" />
      <path className="boca erro" d="M228 229q12-9 24 0" />
      <path className="m-fone-arco" d="M187 190c-6-58 16-92 53-92s59 34 53 92" />
      <rect className="m-fone" x="172" y="178" width="24" height="42" rx="11" /><rect className="m-fone" x="284" y="178" width="24" height="42" rx="11" />
      <rect className="m-fone-2" x="178" y="186" width="7" height="26" rx="3.5" /><rect className="m-fone-2" x="295" y="186" width="7" height="26" rx="3.5" />
      <path className="m-haste" d="M184 219c2 20 14 28 32 27" /><rect className="m-mic" x="212" y="239" width="19" height="12" rx="6" />
    </g>
  );
}

export const Rosto = ({ className = '' }: { className?: string }) => <svg className={`mascote rosto ${className}`} viewBox="162 92 156 166" aria-hidden="true"><Cabeca /></svg>;

const FALAS = ['Oi! Precisa do boleto?', 'São 3 da manhã? Sem problema.', 'Quer parcelar? Eu calculo.', 'Madrugada, feriado, domingo: estou aqui.'];
const FALAS_EQUIPE = ['Bom te ver por aqui.', 'Guardei a fila para você.', 'Já resumi cada conversa.'];
const parado = () => { try { return localStorage.getItem('animacao') === 'parada'; } catch { return false; } };

/** Atendente 24 horas: digita, pisca, olha para onde a pessoa está e tapa os olhos na hora da senha, enquanto o dia passa na janela. */
export function Cena({ humor = 'normal', coberto = false, equipe = false }: { humor?: Humor; coberto?: boolean; equipe?: boolean }) {
  const [pausada, setPausada] = useState(() => parado() || matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [n, setN] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const falas = equipe ? FALAS_EQUIPE : FALAS;

  useEffect(() => {
    if (pausada) return;
    let quadro = 0;
    const olhar = (x: number, y: number) => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const r = svg.current?.getBoundingClientRect();
        if (!r?.width) return;
        const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height * 0.46), d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 160);
        svg.current!.style.setProperty('--ox', `${((dx / d) * 3.6 * f).toFixed(2)}px`);
        svg.current!.style.setProperty('--oy', `${((dy / d) * 3.6 * f).toFixed(2)}px`);
      });
    };
    const mouse = (e: PointerEvent) => olhar(e.clientX, e.clientY);
    const foco = (e: FocusEvent) => { const r = (e.target as Element).getBoundingClientRect(); olhar(r.left + 40, r.top + r.height / 2); };
    addEventListener('pointermove', mouse); addEventListener('focusin', foco);
    const t = setInterval(() => setN((x) => x + 1), 5500);
    return () => { cancelAnimationFrame(quadro); removeEventListener('pointermove', mouse); removeEventListener('focusin', foco); clearInterval(t); };
  }, [pausada]);

  const fala = coberto ? 'Pode digitar, não estou olhando.' : humor === 'erro' ? 'Ops, confere para mim?' : humor === 'feliz' ? 'Tudo certo!' : falas[n % falas.length]!;
  return (
    <div className={`cena humor-${humor} ${coberto ? 'coberto' : ''} ${pausada ? 'pausada' : ''}`}>
      <p className="balao" key={fala} aria-hidden="true">{fala}</p>
      <svg ref={svg} className="mascote" viewBox="0 0 480 420" role="img" aria-label="Atendente com fone de ouvido trabalhando no computador, dia e noite">
        <defs><clipPath id="vidro"><rect x="38" y="58" width="128" height="150" rx="12" /></clipPath></defs>
        <g clipPath="url(#vidro)">
          <rect className="m-dia" x="38" y="58" width="128" height="150" /><rect className="m-noite" x="38" y="58" width="128" height="150" />
          <g className="m-estrelas"><circle cx="58" cy="82" r="1.8" /><circle cx="92" cy="72" r="1.4" /><circle cx="146" cy="96" r="1.8" /><circle cx="74" cy="118" r="1.3" /><circle cx="128" cy="76" r="1.3" /></g>
          <g className="m-astros"><circle className="m-sol" cx="102" cy="104" r="17" /><path className="m-lua" d="M108 295a18 18 0 1010 30 15 15 0 01-10-30z" /></g>
          <path className="m-predios" d="M38 208v-34h18v-16h20v26h12v-40h24v30h14v-18h20v24h20v28z" />
          <g className="m-luzes"><rect x="62" y="166" width="4" height="5" /><rect x="68" y="176" width="4" height="5" /><rect x="94" y="152" width="4" height="5" /><rect x="102" y="164" width="4" height="5" /><rect x="94" y="178" width="4" height="5" /><rect x="132" y="166" width="4" height="5" /><rect x="138" y="180" width="4" height="5" /></g>
        </g>
        <path className="m-caixilho" d="M50 58h104a12 12 0 0112 12v126a12 12 0 01-12 12H50a12 12 0 01-12-12V70a12 12 0 0112-12z M102 58v150 M38 134h128" />
        <g className="m-relogio"><circle cx="396" cy="106" r="32" /><path d="M396 80v5 M396 127v5 M370 106h5 M417 106h5" /><path className="hora" d="M396 106v-13" /><path className="minuto" d="M396 106v-20" /></g>
        <g className="m-planta"><path d="M420 366c-4-40-24-50-34-52 2 24 12 40 32 46z M422 366c-6-50 8-72 22-82 6 30 0 60-18 80z" /><path className="m-vaso" d="M402 352h40l-5 34h-30z" /></g>

        <g className="corpo-m">
          <path className="m-camisa" d="M136 392c0-70 34-108 82-114h44c48 6 82 44 82 114z" />
          <path className="m-pele-2" d="M222 236h36v40q-18 22-36 0z" /><path className="m-gola" d="M214 280l26 26 26-26" />
          <Cabeca />
        </g>
        <g className="mao esq"><path className="m-manga" d="M172 352q-18 60-22 170" /><circle className="m-pele" cx="173" cy="346" r="17" /></g>
        <g className="mao dir"><path className="m-manga" d="M308 352q18 60 22 170" /><circle className="m-pele" cx="307" cy="346" r="17" /></g>
        <rect className="m-tela" x="182" y="288" width="116" height="80" rx="9" /><path className="m-marca" d="M240 310l15 5v11c0 10-6 17-15 21-9-4-15-11-15-21v-11z" /><path className="m-marca-2" d="M233 328l5 5 9-10" />
        <path className="m-mesa" d="M20 366h440a8 8 0 018 8v46H12v-46a8 8 0 018-8z" />
        <g className="m-vapor"><path d="M88 318q-6-8 0-16t0-16" /><path d="M102 318q-6-8 0-16t0-16" /></g>
        <path className="m-asa" d="M114 336h8a9 9 0 010 20h-9" /><path className="m-caneca" d="M74 328h42v30a8 8 0 01-8 8H82a8 8 0 01-8-8z" />
      </svg>
      <span className="vinte-quatro" aria-hidden="true"><i />Online 24 horas</span>
      <button type="button" className="icone pausar" aria-label={pausada ? 'Ligar animação' : 'Pausar animação'} onClick={() => { try { localStorage.setItem('animacao', pausada ? 'ligada' : 'parada'); } catch { /* sem armazenamento */ } setPausada(!pausada); }}><Icone nome={pausada ? 'tocar' : 'pausa'} /></button>
    </div>
  );
}
