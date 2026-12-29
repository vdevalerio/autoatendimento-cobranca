import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { usarCamada } from './camada.ts';
import { Icone } from './pecas.tsx';

interface Aviso { id: number; texto: string; erro: boolean; dura: number; saindo?: boolean }
let lista: Aviso[] = [], proximo = 0;
const ouvintes = new Set<() => void>();
const mudar = (l: Aviso[]) => { lista = l; ouvintes.forEach((f) => f()); };
const relogios = new Map<number, ReturnType<typeof setTimeout>>();

const parar = (id: number) => { clearTimeout(relogios.get(id)); relogios.delete(id); };
function fechar(id: number) {
  parar(id);
  mudar(lista.map((a) => (a.id === id ? { ...a, saindo: true } : a)));
  setTimeout(() => mudar(lista.filter((a) => a.id !== id)), 200);
}
const contar = (a: Aviso) => { parar(a.id); relogios.set(a.id, setTimeout(() => fechar(a.id), a.dura)); };

function mostrar(texto: string, erro: boolean) {
  // o mesmo aviso outra vez não empilha: só ganha mais tempo
  const igual = lista.find((a) => a.texto === texto && a.erro === erro && !a.saindo);
  if (igual) return contar(igual);
  const novo = { id: ++proximo, texto, erro, dura: Math.max(erro ? 8000 : 4000, texto.length * 60) };
  lista.slice(0, -2).forEach((a) => parar(a.id));
  mudar([...lista.slice(-2), novo]);
  contar(novo);
}
/** Confirma o que deu certo. */
export const avisar = (texto: string): void => mostrar(texto, false);
/** Conta o que falhou. Erro de um campo do formulário fica ao lado do campo, não aqui. */
export const avisarErro = (texto: string): void => mostrar(texto, true);
export const avisarResultado = (r: { ok: boolean; texto: string }): void => mostrar(r.texto, !r.ok);
/** Para a tela que se atualiza sozinha: avisa quando o erro aparece ou muda, não a cada tentativa. */
export const usarErroFlutuante = (erro: string | false | null | undefined) => useEffect(() => { if (erro) avisarErro(erro); }, [erro]);

export function Avisos() {
  const l = useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => lista);
  const camada = usarCamada();
  // parado sob o ponteiro ou com o foco dentro, o aviso espera a leitura terminar
  const item = (a: Aviso) => (
    <div key={a.id} className={`aviso ${a.erro ? 'erro-flutuante' : ''} ${a.saindo ? 'saindo' : ''}`} onPointerEnter={() => parar(a.id)} onPointerLeave={() => contar(a)} onFocus={() => parar(a.id)} onBlur={() => contar(a)}>
      <Icone nome={a.erro ? 'alerta' : 'certo'} /><p>{a.texto}</p>
      <button type="button" aria-label="Fechar aviso" onClick={() => fechar(a.id)}><Icone nome="fechar" /></button>
    </div>
  );
  return createPortal(<div className="avisos"><div role="status">{l.filter((a) => !a.erro).map(item)}</div><div role="alert">{l.filter((a) => a.erro).map(item)}</div></div>, camada ?? document.body);
}
