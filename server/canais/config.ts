import type { Banco, Executor } from '../banco.ts';
import { config } from '../config.ts';
import { ErroPedido } from '../conversa/conversa.ts';
import { cifrar, decifrar } from '../segredos.ts';
import { CANAIS, canalPorId } from './registro.ts';
import { type Canal, type Dados, FalhaCanal } from './tipos.ts';

interface Linha { id: string; ativo: boolean; dados: Dados; segredos_cifrados: string | null }
const lerLinha = async (b: Executor, id: string): Promise<Linha | undefined> => (await b.query('SELECT * FROM canais WHERE id=$1', [id])).rows[0];
const abrir = (l: Linha | undefined): Dados => ({ ...l?.dados, ...(l?.segredos_cifrados ? JSON.parse(decifrar(l.segredos_cifrados, 'chave-canal')) : {}) });

/** Dados completos de um canal ativo, com segredos. Nulo se está desligado. */
export async function dadosDe(b: Executor, id: string): Promise<Dados | null> {
  const l = await lerLinha(b, id);
  return l?.ativo ? abrir(l) : null;
}

/**
 * Por onde vai o código de identidade. `dados` nulo: simulado. Na demonstração é sempre simulado, mesmo com o canal
 * ligado: os telefones do ERP de teste são inventados e podem ser de alguém.
 */
export async function canalDoCodigo(b: Executor): Promise<{ canal: Canal; dados: Dados | null } | null> {
  if (config.demo) return { canal: CANAIS[0]!, dados: null };
  for (const canal of CANAIS) { const dados = await dadosDe(b, canal.id); if (dados) return { canal, dados }; }
  return null;
}

/** Para a tela. Segredo não volta: só o fim dele, para reconhecer qual está em uso. */
export async function listarCanais(b: Banco) {
  const linhas = new Map(((await b.query('SELECT * FROM canais')).rows as Linha[]).map((l) => [l.id, l]));
  const falhas = new Map((await b.query(`SELECT DISTINCT ON (canal) canal, erro, criada_em AS em FROM entregas
    WHERE estado='falhou' AND criada_em>now()-interval '24 hours' ORDER BY canal, id DESC`)).rows.map((f) => [f.canal, { erro: f.erro, em: f.em }]));
  return CANAIS.map((c) => {
    const l = linhas.get(c.id), d = abrir(l);
    return {
      id: c.id, nome: c.nome, descricao: c.descricao, preparo: c.preparo, ativo: !!l?.ativo,
      rota: `/api/canais/${c.id}`, falha: falhas.get(c.id) ?? null,
      campos: c.campos.map((f) => {
        const v = d[f.nome] ?? '';
        return { ...f, secreto: !!f.secreto, valor: f.secreto ? '' : v, guardado: !!v, fim: f.secreto && v.length >= 12 ? v.slice(-4) : null };
      }),
    };
  });
}

export interface Mudanca { ativo: boolean; valores: Dados }

/** Junta o que veio da tela com o que já está guardado. Segredo em branco mantém o atual. */
async function juntar(b: Executor, c: Canal, valores: Dados): Promise<Dados> {
  const atual = abrir(await lerLinha(b, c.id));
  return Object.fromEntries(c.campos.map((f) => [f.nome, (valores[f.nome] ?? '').trim() || (f.secreto ? atual[f.nome] ?? '' : '')]));
}
function completo(c: Canal, d: Dados): void {
  const falta = c.campos.filter((f) => !d[f.nome]);
  if (falta.length) throw new ErroPedido(400, `Preencha: ${falta.map((f) => f.rotulo).join(', ')}.`);
}
async function comErroVisivel<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) { throw e instanceof FalhaCanal ? new ErroPedido(400, e.message) : e; }
}
const exigirCanal = (id: string): Canal => { const c = canalPorId(id); if (!c) throw new ErroPedido(404, 'Canal não encontrado.'); return c; };

export async function testarCanal(b: Banco, id: string, valores: Dados): Promise<string> {
  const c = exigirCanal(id), d = await juntar(b, c, valores);
  completo(c, d);
  return comErroVisivel(() => c.testar(d));
}

export async function salvarCanal(b: Banco, id: string, m: Mudanca): Promise<void> {
  const c = exigirCanal(id);
  const d = await juntar(b, c, m.valores);
  if (m.ativo) {
    completo(c, d);
    await comErroVisivel(() => c.testar(d)); // credencial errada não chega a ser ligada
  }
  const secretos = new Set(c.campos.filter((f) => f.secreto).map((f) => f.nome));
  const parte = (s: boolean) => Object.fromEntries(Object.entries(d).filter(([k]) => secretos.has(k) === s));
  await b.query(`INSERT INTO canais (id, ativo, dados, segredos_cifrados) VALUES ($1,$2,$3,$4)
    ON CONFLICT (id) DO UPDATE SET ativo=$2, dados=$3, segredos_cifrados=$4, atualizado_em=now()`,
    [id, m.ativo, JSON.stringify(parte(false)), cifrar(JSON.stringify(parte(true)), 'chave-canal')]);
}
