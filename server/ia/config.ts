import type { Executor } from '../banco.ts';
import { cifrar, decifrar } from '../segredos.ts';
import { modeloAnthropic } from './anthropic.ts';
import { modeloOpenAi } from './openai.ts';
import type { ModeloIa } from './tipos.ts';

/** US$ por 1 milhão de tokens, conferidos nas páginas oficiais em 28/12/2026. O admin pode corrigir na tela. */
export const PRECOS: Record<string, { entrada: number; saida: number }> = {
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5 },
  'claude-haiku-4-5': { entrada: 1, saida: 5 },
  'claude-sonnet-5-6': { entrada: 2, saida: 10 },
  'claude-opus-5-6': { entrada: 4, saida: 20 },
  'gpt-6-luna': { entrada: 0.1, saida: 0.5 },
  'gpt-6.1-terra': { entrada: 1, saida: 5 },
  'gpt-6.2-sol': { entrada: 2, saida: 10 },
  'gpt-5.4-mini': { entrada: 0.75, saida: 4.5 },
  'gpt-4o-mini': { entrada: 0.15, saida: 0.6 },
};

export type Provedor = 'anthropic' | 'openai';
export interface DadosConfig {
  provedor: Provedor; urlBase: string | null; modelo: string; chave?: string; precoEntrada: number; precoSaida: number;
}

export class ErroConfig extends Error {}

function validarUrl(u: string | null) {
  if (!u) return;
  let url: URL;
  try { url = new URL(u); } catch { throw new ErroConfig('URL base inválida.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new ErroConfig('A URL base precisa ser https (http só para localhost).');
}

/** O que a tela pode ver. A chave não tem caminho de volta: só os 4 últimos caracteres. */
export async function lerConfigPublica(b: Executor) {
  const r = (await b.query('SELECT * FROM config_ia')).rows[0];
  return r && { provedor: r.provedor as Provedor, urlBase: r.url_base as string | null, modelo: r.modelo as string, chaveFinal: r.chave_final as string,
    precoEntrada: Number(r.preco_entrada), precoSaida: Number(r.preco_saida), atualizadaEm: r.atualizada_em as Date };
}

async function chaveParaUsar(b: Executor, d: DadosConfig): Promise<string> {
  if (d.chave) return d.chave;
  const atual = (await b.query('SELECT * FROM config_ia')).rows[0];
  if (!atual) throw new ErroConfig('Informe a chave da API.');
  // Sem isto, quem invadisse o admin apontaria a URL para um servidor próprio e receberia a chave salva.
  if (atual.provedor !== d.provedor || (atual.url_base ?? '') !== (d.urlBase ?? '')) {
    throw new ErroConfig('Ao trocar o provedor ou a URL base, informe a chave de novo.');
  }
  return decifrar(atual.chave_cifrada);
}

export async function salvarConfig(b: Executor, d: DadosConfig): Promise<void> {
  validarUrl(d.urlBase);
  const chave = await chaveParaUsar(b, d);
  await b.query(`INSERT INTO config_ia (id, provedor, url_base, modelo, chave_cifrada, chave_final, preco_entrada, preco_saida)
    VALUES (1,$1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET provedor=$1, url_base=$2, modelo=$3, chave_cifrada=$4,
    chave_final=$5, preco_entrada=$6, preco_saida=$7, atualizada_em=now()`,
    [d.provedor, d.urlBase, d.modelo, cifrar(chave), chave.length >= 12 ? chave.slice(-4) : '****', d.precoEntrada, d.precoSaida]);
}

function montar(d: DadosConfig, chave: string): ModeloIa {
  const c = { chave, urlBase: d.urlBase, modelo: d.modelo, precos: { entrada: d.precoEntrada, saida: d.precoSaida } };
  return d.provedor === 'anthropic' ? modeloAnthropic(c) : modeloOpenAi(c);
}

export async function modeloParaTeste(b: Executor, d: DadosConfig): Promise<ModeloIa> {
  validarUrl(d.urlBase);
  return montar(d, await chaveParaUsar(b, d));
}

/** Lê do banco a cada turno (consulta barata) e reaproveita o cliente: trocar a config vale na hora, em todas as instâncias. */
export function fabricaDeModelo(b: Executor): () => Promise<ModeloIa | null> {
  let versao = '';
  let modelo: ModeloIa | null = null;
  return async () => {
    const r = (await b.query('SELECT * FROM config_ia')).rows[0];
    if (!r) return null;
    const v = String(r.chave_cifrada) + r.modelo + r.preco_entrada + r.preco_saida;
    if (v !== versao) {
      modelo = montar({ provedor: r.provedor, urlBase: r.url_base, modelo: r.modelo, precoEntrada: Number(r.preco_entrada), precoSaida: Number(r.preco_saida) }, decifrar(r.chave_cifrada));
      versao = v;
    }
    return modelo;
  };
}
