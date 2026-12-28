/** Log estruturado, uma linha JSON por evento, com limpeza de segredos e CPF como última barreira. */
const SEGREDO = /\b(sk-[\w-]{6,}|gsk_[\w-]{6,}|AIza[\w-]{6,}|Bearer\s+\S+)/g;
const CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g;

export const limpar = (s: string): string => s.replace(SEGREDO, '[segredo]').replace(CPF, '[cpf]');

type Campos = Record<string, unknown>;
let silencioso = false;
export const silenciarLog = () => { silencioso = true; };

function escrever(nivel: string, evento: string, campos: Campos = {}) {
  if (silencioso) return;
  const linha = JSON.stringify({ em: new Date().toISOString(), nivel, evento, ...campos },
    (_k, v) => (v instanceof Error ? v.message : v));
  process.stdout.write(limpar(linha) + '\n');
}
export const log = {
  info: (e: string, c?: Campos) => escrever('info', e, c),
  aviso: (e: string, c?: Campos) => escrever('aviso', e, c),
  erro: (e: string, c?: Campos) => escrever('erro', e, c),
};
