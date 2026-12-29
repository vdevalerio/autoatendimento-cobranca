import { log } from '../log.ts';

/** Uma trava em código disse não. Nunca é falha de rede: nada foi enviado ao ERP. */
export class AcaoBloqueada extends Error {
  constructor(readonly acao: string, readonly motivo: string) { super(`ação bloqueada: ${acao} (${motivo})`); }
}

/** Autorização para UMA escrita no ERP, com estes dados exatos. Vale segundos e só uma vez. */
export type Passe = { readonly passe: true };
export interface Escrita { caminho: string; corpo?: unknown }

const VALIDADE_MS = 10_000;
const validos = new WeakMap<Passe, { escrita: string; ate: number }>();
const chave = (e: Escrita) => `${e.caminho} ${JSON.stringify(e.corpo ?? null)}`;

/** Só server/seguranca/portao.ts chama isto; testes/seguranca.test.ts confere que ninguém mais importa. */
export function emitirPasse(e: Escrita): Passe {
  const p: Passe = Object.freeze({ passe: true as const });
  validos.set(p, { escrita: chave(e), ate: Date.now() + VALIDADE_MS });
  return p;
}

/** Gasta o passe antes de enviar. Objeto inventado, repetido, vencido ou com outros dados não passa. */
export function gastarPasse(p: Passe | undefined, e: Escrita): void {
  const v = p && validos.get(p);
  if (p) validos.delete(p);
  const motivo = !v ? 'sem passe válido' : v.ate < Date.now() ? 'passe vencido' : v.escrita !== chave(e) ? 'dados diferentes dos autorizados' : null;
  if (!motivo) return;
  log.erro('acao_bloqueada', { acao: 'escrita no ERP', motivo });
  throw new AcaoBloqueada('escrita no ERP', motivo);
}
