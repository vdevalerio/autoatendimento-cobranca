import { useSyncExternalStore } from 'react';
import { Icone } from './pecas.tsx';

interface Aviso { id: number; texto: string; saindo?: boolean }
let lista: Aviso[] = [], proximo = 0;
const ouvintes = new Set<() => void>();
const mudar = (l: Aviso[]) => { lista = l; ouvintes.forEach((f) => f()); };

/** Confirma o que deu certo, sem pedir clique. Erro não vem aqui: ele fica na tela, ao lado do que falhou. */
export function avisar(texto: string): void {
  const id = ++proximo;
  mudar([...lista.slice(-2), { id, texto }]);
  setTimeout(() => mudar(lista.map((a) => (a.id === id ? { ...a, saindo: true } : a))), 3800);
  setTimeout(() => mudar(lista.filter((a) => a.id !== id)), 4000);
}
export function Avisos() {
  const l = useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => lista);
  return <div className="avisos" role="status">{l.map((a) => <p key={a.id} className={a.saindo ? 'saindo' : ''}><Icone nome="certo" />{a.texto}</p>)}</div>;
}
