import type { CSSProperties } from 'react';
import { ligarMovimento, usarMovimento } from './movimento.ts';
import { Icone } from './pecas.tsx';

/** Rabiscos do mesmo traço da atendente: [desenho, esquerda %, topo %, tamanho px, duração s]. */
const RABISCOS: [string, number, number, number, number][] = [
  ['M20 12C38 9 60 10 79 13C82 38 81 64 80 88L68 81L58 90L48 81L37 90L28 82L18 88C16 62 17 36 20 12Z M33 34v30 M41 34v30 M49 34v30 M60 34v30 M67 34v30', 88, 12, 76, 19],
  ['M12 20C36 14 66 15 88 19C91 36 90 52 87 66C70 69 56 69 44 68L25 85L27 67L13 65C9 50 9 34 12 20Z M30 42h2 M49 42h2 M68 42h2', 62, 74, 84, 23],
  ['M50 9C76 8 92 27 91 51C90 76 73 92 49 91C24 90 8 73 9 49C10 25 26 10 50 9Z M61 36C52 28 37 32 40 42C43 53 62 46 62 59C61 70 45 72 37 63 M50 24v53', 93, 62, 60, 17],
  ['M9 24C36 20 65 21 91 25C93 42 92 61 90 77C62 80 36 80 11 76C8 58 7 41 9 24Z M10 27L50 56L90 28', 38, 88, 66, 21],
  ['M20 38C38 41 56 41 74 38C74 58 71 74 66 86C52 90 40 90 29 86C23 72 20 56 20 38Z M73 46C92 42 92 72 69 70 M38 27C32 20 43 16 38 8 M56 27C50 20 61 16 56 8', 78, 90, 62, 25],
];
const ESTRELAS = [[8, 12], [21, 44], [34, 8], [47, 27], [58, 11], [69, 38], [77, 7], [84, 47], [92, 30], [15, 78], [53, 62], [96, 84]] as const;

/** Fundo do painel e do chat. O sol (ou a lua) fica na altura da hora do dia. Só `transform` e `opacity`, sem canvas nem filtro. */
export function Ceu() {
  const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
  return (
    <div className="ceu" aria-hidden="true" style={{ '--dia': h / 24 } as CSSProperties}>
      <i className="halo" /><i className="halo dois" />
      <svg className="estrelas" width="100%" height="100%">{ESTRELAS.map(([x, y], i) => <circle key={x} cx={`${x}%`} cy={`${y}%`} r={i % 3 ? 1.2 : 1.9} style={{ animationDelay: `${-i * 0.7}s` }} />)}</svg>
      {RABISCOS.map(([t, x, y, w, s], i) => <svg key={x} className="rabisco" viewBox="0 0 100 100" style={{ left: `${x}%`, top: `${y}%`, width: w, animationDuration: `${s}s`, animationDelay: `${-i * 5}s` }}><path d={t} /></svg>)}
    </div>
  );
}

/** Movimento contínuo ao lado do trabalho precisa de um jeito de parar. */
export function BotaoFundo() {
  const ligado = usarMovimento(), nome = ligado ? 'Pausar as animações' : 'Ligar as animações';
  return <button type="button" className="icone pausar-fundo" aria-label={nome} title={nome} onClick={() => ligarMovimento(!ligado)}><Icone nome={ligado ? 'pausa' : 'tocar'} /></button>;
}
