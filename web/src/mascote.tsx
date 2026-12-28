import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { Icone } from './pecas.tsx';
import { TRACO as T } from './traco.ts';

export type Humor = 'normal' | 'erro' | 'feliz';

const P = ({ d, em, fundo }: { d: string; em: string; fundo?: boolean }) => <path className={fundo ? 'a-papel' : 'a-tinta'} fillRule="evenodd" transform={`translate(${em})`} d={d} />;

/** Só a cabeça. É a mesma pessoa na entrada, no avatar do chat e nas telas vazias. */
function Cabeca() {
  return (
    <g className="a-cabeca"><g className="a-inclina">
      <P d={T.cabeloFundo} em="272.9 63.5" fundo /><P d={T.cabeloTraco} em="159 -34" />
      <g className="a-rosto">
        <g transform="translate(384 186)">
          <g className="a-sobrancelhas"><P d={T.sobrancelhaE} em="53 52" /><P d={T.sobrancelhaD} em="53 52" /></g>
          <g className="a-preocupadas"><P d={T.preocupadaE} em="61 70" /><P d={T.preocupadaD} em="61 70" /></g>
          <g className="a-olhos"><g className="a-abertos"><P d={T.olhoE} em="53 52" /><P d={T.olhoD} em="53 52" /></g></g>
          <g className="a-fechados"><path d="M68 108C78 124 104 125 116 110M74 121L66 129M94 127L93 137" /><path d="M188 107C199 122 222 122 232 105M226 117L235 124M209 124L211 134" /></g>
          <g className="a-riso"><P d={T.risoE} em="54 55" /><P d={T.risoD} em="54 55" /></g>
          <P d={T.nariz} em="53 52" />
          <g className="a-sorriso"><P d={T.sorriso} em="53 52" /></g>
          <g className="a-boca-reta"><P d={T.bocaReta} em="43 81" /></g>
          <g className="a-falando"><path className="a-tinta" d="M132 218C146 224 176 222 192 211C197 236 182 256 162 256C143 256 130 238 132 218Z" /><path className="a-cor" d="M147 244C153 236 170 234 177 242C171 252 154 253 147 244Z" /></g>
          <g className="a-gargalhada"><path className="a-tinta" d="M122 214C144 224 180 221 202 206C208 242 188 266 162 266C138 266 121 244 122 214Z" /><path className="a-papel" d="M136 224C152 229 176 227 192 219L190 230C176 237 152 238 138 234Z" /></g>
        </g>
      </g>
      <g className="a-fone">
        <path className="a-arco" d="M311 300C296 178 352 66 486 50" /><path className="a-arco cor" d="M311 300C296 178 352 66 486 50" />
        <path className="a-haste" d="M322 392C338 452 402 470 482 446" /><path className="a-tinta" d="M477 432C492 424 514 424 520 435C525 447 511 459 495 461C480 462 468 440 477 432Z" stroke="var(--tinta)" strokeWidth="6" />
        <path className="a-concha" d="M285 296C300 276 343 278 357 300C372 326 370 372 354 393C338 411 299 409 285 391C268 366 270 320 285 296Z" /><path className="a-haste fina" d="M304 318C313 308 330 310 337 322C344 338 342 360 334 370" />
      </g>
      <g className="a-ondas"><path d="M246 306C232 330 232 362 246 386" /><path d="M214 286C192 324 192 368 214 406" /><path d="M182 266C152 318 152 374 182 426" /></g>
    </g></g>
  );
}

export const Rosto = ({ className = '' }: { className?: string }) => (
  <svg className={`atendente rosto ${className}`} viewBox="75 -90 660 660" aria-hidden="true">
    <circle className="a-cor" cx="405" cy="240" r="330" /><Cabeca />
  </svg>
);

const FALAS = ['Precisa do boleto? Eu mando agora.', 'São 3 da manhã? Sem problema.', 'Quer parcelar? Eu calculo.', 'Madrugada, feriado, domingo: estou aqui.'];
const FALAS_EQUIPE = ['Bom te ver por aqui.', 'Guardei a fila para você.', 'Já resumi cada conversa.'];
const PAPEIS = [[-210, -330, -40], [-140, -410, 30], [-60, -450, -15], [30, -470, 50], [120, -420, -35], [200, -340, 20], [260, -250, 60], [-270, -230, 15], [-20, -370, 80], [90, -310, -60], [170, -180, 40], [-170, -160, -70]] as const;

const salva = () => { try { return localStorage.getItem('animacao'); } catch { return null; } };
const comecaParada = () => { const s = salva(); return s ? s === 'parada' : matchMedia('(prefers-reduced-motion: reduce)').matches; };
const cumprimento = (h: number) => (h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite');
const limite = (v: number, m = 1) => Math.max(-m, Math.min(m, v));

/** Escreve a fala aos poucos. O texto inteiro já ocupa o lugar, então o balão não muda de tamanho. */
function Balao({ texto, parado, aoFalar }: { texto: string; parado: boolean; aoFalar: (sim: boolean) => void }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (parado) { setN(texto.length); aoFalar(false); return; }
    setN(0); aoFalar(true);
    let i = 0;
    const t = setInterval(() => { setN(++i); if (i >= texto.length) { clearInterval(t); aoFalar(false); } }, 34);
    return () => clearInterval(t);
  }, [texto, parado]);
  return <p className="balao" aria-hidden="true"><span>{texto.slice(0, n)}</span><span className="falta">{texto.slice(n)}</span></p>;
}

/**
 * Atendente 24 horas, desenhada à mão. Olha para onde a pessoa está, acompanha cada tecla, fala com a boca em
 * sincronia, fecha os olhos na senha, comemora, se preocupa e faz uma pausa para o café quando ninguém mexe na tela.
 */
export function Cena({ humor = 'normal', coberto = false, equipe = false, dica = '' }: { humor?: Humor; coberto?: boolean; equipe?: boolean; dica?: string }) {
  const [pausada, setPausada] = useState(comecaParada);
  const [n, setN] = useState(-1);
  const [resposta, setResposta] = useState('');
  const [aceno, setAceno] = useState(0);
  const [cafe, setCafe] = useState(false);
  const [falando, setFalando] = useState(false);
  const [voltas, setVoltas] = useState(0);
  const [agora, setAgora] = useState(() => new Date());
  const cena = useRef<HTMLDivElement>(null), corpo = useRef<SVGGElement>(null), teclas = useRef<SVGGElement>(null);
  const cafePedido = useRef(false), fim = useRef<ReturnType<typeof setTimeout>>(undefined);
  const falas = equipe ? FALAS_EQUIPE : FALAS;

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 20_000); return () => { clearInterval(t); clearTimeout(fim.current); }; }, []);

  useEffect(() => {
    if (pausada) return;
    let quadro = 0, ocioso: ReturnType<typeof setTimeout>, descanso: ReturnType<typeof setTimeout>;
    const olhar = (x: number, y: number) => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const el = cena.current, r = el?.getBoundingClientRect();
        if (!r?.width) return;
        const dx = x - (r.left + r.width * 0.42), dy = y - (r.top + r.height * 0.36);
        el!.style.setProperty('--ox', limite(dx / 420).toFixed(3));
        el!.style.setProperty('--oy', limite(dy / 320).toFixed(3));
      });
    };
    /** Sem ninguém mexendo, volta a olhar o computador e, depois de um tempo, faz uma pausa. */
    const acordar = () => {
      clearTimeout(ocioso); clearTimeout(descanso);
      if (!cafePedido.current) setCafe(false);
      ocioso = setTimeout(() => { cena.current?.style.setProperty('--ox', '.45'); cena.current?.style.setProperty('--oy', '.9'); }, 5000);
      descanso = setTimeout(() => setCafe(true), 22_000);
    };
    const mouse = (e: PointerEvent) => { olhar(e.clientX, e.clientY); acordar(); };
    const foco = (e: FocusEvent) => { const r = (e.target as Element).getBoundingClientRect(); olhar(r.left + 40, r.top + r.height / 2); acordar(); };
    const digitou = (e: Event) => {
      const c = e.target as HTMLInputElement;
      acordar();
      corpo.current?.animate([{ transform: 'none' }, { transform: 'translateY(7px)' }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
      teclas.current?.animate([{ opacity: 1, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)', offset: 0.5 }, { opacity: 0, transform: 'scale(1.15)' }], { duration: 320 });
      if (c.type === 'password' || !c.getBoundingClientRect) return;
      const r = c.getBoundingClientRect();
      olhar(r.left + 16 + Math.min(1, (c.value?.length ?? 0) / (c.maxLength > 0 ? c.maxLength : 24)) * (r.width - 32), r.top + r.height / 2);
    };
    const aba = () => cena.current?.toggleAttribute('data-escondida', document.hidden);
    addEventListener('pointermove', mouse); addEventListener('focusin', foco); addEventListener('input', digitou); document.addEventListener('visibilitychange', aba);
    acordar();
    const t = setInterval(() => { if (!document.hidden) setN((x) => x + 1); }, 6500);
    return () => { cancelAnimationFrame(quadro); clearTimeout(ocioso); clearTimeout(descanso); clearInterval(t); removeEventListener('pointermove', mouse); removeEventListener('focusin', foco); removeEventListener('input', digitou); document.removeEventListener('visibilitychange', aba); };
  }, [pausada]);

  const responder = (texto: string, ms = 5200) => { clearTimeout(fim.current); setResposta(texto); cafePedido.current = false; setCafe(false); fim.current = setTimeout(() => { setResposta(''); cafePedido.current = false; setCafe(false); }, ms); };
  const hora = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const ola = cumprimento(agora.getHours());
  const cumprimentar = () => { setAceno((x) => x + 1); responder([`${ola}! Que bom te ver.`, 'Oi de novo! No que eu ajudo?', 'Fone no ouvido, café do lado. Pode falar.'][aceno % 3]!); };
  const verHora = () => { const d = new Date(); setAgora(d); setVoltas((x) => x + 1); responder(`Agora são ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Eu não fecho.`); };
  const oferecer = () => { responder('Opa, obrigada! Pode ir falando.', 8000); cafePedido.current = true; setCafe(true); };

  const fala = coberto ? 'Pode digitar, não estou olhando.' : humor === 'erro' ? 'Ops, confere para mim?' : humor === 'feliz' ? 'Tudo certo! Vamos lá.' : resposta || dica || (cafe ? 'Pausa para o café. Continuo aqui.' : n < 0 ? `${ola}! ${equipe ? 'Bom trabalho por aí.' : 'Eu atendo a qualquer hora.'}` : falas[n % falas.length]!);
  const tomando = cafe && !coberto && humor === 'normal';
  const h = agora.getHours() + agora.getMinutes() / 60, dia = h >= 6 && h < 18;
  const objeto = (classe: string, nome: string, acao: () => void, desenho: ReactNode) => <button type="button" className={`objeto ${classe}`} aria-label={nome} onClick={acao}><svg viewBox="0 0 100 100" aria-hidden="true">{desenho}</svg></button>;

  return (
    <div ref={cena} className={`cena humor-${humor} ${coberto ? 'coberto' : ''} ${pausada ? 'pausada' : ''} ${falando ? 'falando' : ''} ${tomando ? 'no-cafe' : ''}`}>
      <svg className="mancha" viewBox="0 0 600 500" preserveAspectRatio="none" aria-hidden="true"><path d="M70 500C10 380 30 210 130 130C230 50 330 90 420 60C530 30 600 150 585 280C575 380 560 440 540 500Z" /></svg>
      <svg className="atendente inteiro" viewBox="-20 -80 1130 1130" role="img" aria-label="Atendente com fone de ouvido trabalhando no notebook">
        {humor === 'feliz' && !pausada && <g transform="translate(540 480)">{PAPEIS.map(([x, y, r], i) => <path key={i} className={`papel p${i % 3}`} style={{ '--x': `${x * 1.5}px`, '--y': `${y}px`, '--r': `${r * 8}deg` } as CSSProperties} d={i % 2 ? 'M-14 -9L13 -12L15 9L-12 12Z' : 'M-16 0C-8 -16 8 16 16 0'} />)}</g>}
        <g className="a-pulo">
          <g ref={corpo}><g className="a-corpo">
            <g className="a-notebook"><P d={T.corpoFundo} em="25 435" fundo /><P d={T.corpoTraco} em="19 454" />
              <g transform="translate(842 838) rotate(-8)"><ellipse className="a-papel" rx="56" ry="54" /><g className="a-selo"><path className="a-concha" d="M0 -42C12 -32 24 -29 36 -28C37 6 26 30 0 42C-26 30 -37 6 -36 -28C-24 -29 -12 -32 0 -42Z" /><path className="a-haste fina" d="M-15 0L-3 13L17 -11" /></g></g>
            </g>
            <g className="a-cafe"><P d={T.cafeCorpo} em="29 443" fundo /><P d={T.cafeCaneca} em="461 738" fundo /><P d={T.cafeMao} em="29 504.9" fundo /><P d={T.cafeTraco} em="24 466" />
              <g className="a-vapor" transform="translate(14 74)"><path d="M572 700C556 676 588 660 572 632" /><path d="M622 706C606 682 638 664 622 630" /><path d="M672 700C656 676 688 660 672 634" /></g></g>
          </g></g>
          <g key={aceno} className={aceno ? 'a-oi' : ''}><Cabeca /></g>
        </g>
        <g ref={teclas} className="a-teclas"><path d="M590 742L566 712" /><path d="M628 722L622 684" /><path d="M668 728L684 694" /></g>
      </svg>
      <Balao texto={fala} parado={pausada} aoFalar={setFalando} />
      <button type="button" className="cabeca-alvo" aria-label="Cumprimentar a atendente" onClick={cumprimentar} />
      {objeto('o-relogio', `Ver a hora, agora são ${hora}`, verHora, <><circle className="d-papel" cx="50" cy="50" r="41" />{dia ? <path className="d-cor" d="M50 17a8 8 0 100 16 8 8 0 000-16z" /> : <path className="d-cor" d="M54 19a10 10 0 108 15 9 9 0 01-8-15z" />}<path className="d-traco" d="M50 84v2M15 50h2M83 50h2" /><path className="d-traco ponteiro" style={{ transform: `rotate(${h * 30 + voltas * 360}deg)` }} d="M50 50V33" /><path className="d-traco ponteiro" style={{ transform: `rotate(${agora.getMinutes() * 6 + voltas * 1440}deg)` }} d="M50 50V23" /></>)}
      {equipe
        ? objeto('o-papel', 'Falar da fila', () => responder('Quem espera há mais tempo fica em cima.'), <><path className="d-papel" d="M12 20C36 14 66 15 88 19C91 36 90 52 87 66C70 69 56 69 44 68L25 85L27 67L13 65C9 50 9 34 12 20Z" /><path className="d-traco" d="M28 35C42 32 58 33 72 35M28 50C38 48 48 49 57 50" /></>)
        : objeto('o-papel', 'Falar do boleto', () => responder('Boleto na mão: é só entrar com o CPF.'), <><path className="d-papel" d="M20 12C38 9 60 10 79 13C82 38 81 64 80 88L68 81L58 90L48 81L37 90L28 82L18 88C16 62 17 36 20 12Z" /><path className="d-traco" d="M32 28C42 26 54 27 66 28" /><path className="d-barras" d="M33 44v22M40 44v22M46 44v22M55 44v22M60 44v22M67 44v22" /></>)}
      {objeto('o-cafe', 'Oferecer um café', oferecer, <><path className="d-traco" d="M72 46C92 42 92 72 69 70" /><path className="d-papel" d="M20 38C38 41 56 41 74 38C74 58 71 74 66 86C52 90 40 90 29 86C23 72 20 56 20 38Z" /><path className="d-cor" d="M21 52C38 56 56 56 73 52L71 66C56 70 38 70 24 66Z" /><path className="d-traco vapor" d="M38 27C32 20 43 16 38 8M56 27C50 20 61 16 56 8" /></>)}
      <span className="oculto" role="status">{resposta}</span>
      <button type="button" className="icone pausar" aria-label={pausada ? 'Ligar animação' : 'Pausar animação'} onClick={() => { try { localStorage.setItem('animacao', pausada ? 'ligada' : 'parada'); } catch { /* sem armazenamento */ } setPausada(!pausada); }}><Icone nome={pausada ? 'tocar' : 'pausa'} /></button>
    </div>
  );
}
