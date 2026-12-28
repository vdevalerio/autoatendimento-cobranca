import type { Canal } from './tipos.ts';
import { whatsapp } from './whatsapp.ts';

/** Único lugar que lista os serviços. SMS, e-mail, Telegram e outros entram aqui quando forem escritos. */
export const CANAIS: Canal[] = [whatsapp];
export const canalPorId = (id: string): Canal | undefined => CANAIS.find((c) => c.id === id);

/** Canais da própria casa: não têm serviço externo, a mensagem é lida direto do banco. */
const DA_CASA: Record<string, string> = { web: 'Site', painel: 'Painel' };
export const nomeDoCanal = (id: string): string => DA_CASA[id] ?? canalPorId(id)?.nome ?? id;
export const TODOS = [...Object.keys(DA_CASA), ...CANAIS.map((c) => c.id)].map((id) => ({ id, nome: nomeDoCanal(id) }));

/** Corta em pedaços que o canal aceita, de preferência no fim de uma linha ou palavra. */
export function dividir(texto: string, max: number): string[] {
  const partes: string[] = [];
  let resto = texto;
  while (resto.length > max) {
    const janela = resto.slice(0, max);
    const corte = Math.max(janela.lastIndexOf('\n'), janela.lastIndexOf(' '));
    const fim = corte > max / 2 ? corte : max;
    partes.push(resto.slice(0, fim).trimEnd());
    resto = resto.slice(fim).trimStart();
  }
  if (resto) partes.push(resto);
  return partes;
}
