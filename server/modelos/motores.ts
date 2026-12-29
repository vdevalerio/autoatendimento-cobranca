import { randomBytes } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Executor } from '../banco.ts';
import { config } from '../config.ts';
import type { TipoModelo } from './arquivo.ts';

export const TIPOS: TipoModelo[] = ['texto', 'audio'];
const ler = async (nome: string): Promise<string | null> => readFile(join(config.pastaModelos, nome), 'utf8').then((t) => t.trim(), () => null);
export const enderecoDoMotor = (tipo: TipoModelo) => (tipo === 'texto' ? config.motorTexto : config.motorAudio);

/** Escreve qual modelo o motor deve rodar. Trocar a versão faz o motor recarregar mesmo que o arquivo seja o mesmo. */
export async function apontar(tipo: TipoModelo, arquivo: string | null, renovar = false): Promise<void> {
  const nome = `.ativo-${tipo}`, atual = await ler(nome);
  const arquivoAtual = atual ? atual.slice(atual.indexOf(' ') + 1) : null;
  if (atual !== null && arquivoAtual === arquivo && !renovar) return;
  const destino = join(config.pastaModelos, nome);
  await writeFile(`${destino}.novo`, arquivo ? `${randomBytes(4).toString('hex')} ${arquivo}\n` : '');
  await rename(`${destino}.novo`, destino); // troca inteira: o motor nunca lê pela metade
}

export type EstadoMotor = 'parado' | 'carregando' | 'pronto' | 'falhou' | 'ausente';
const prontos = new Map<TipoModelo, string>();

/** Pronto = o motor confirmou que roda exatamente este arquivo e já terminou de carregar. */
export async function verMotor(tipo: TipoModelo, arquivo: string | null, conferir = false): Promise<{ estado: EstadoMotor; versao: string }> {
  const [quer, diz] = await Promise.all([ler(`.ativo-${tipo}`), ler(`.estado-${tipo}`)]);
  const versao = quer ?? '';
  if (diz === null) return { estado: 'ausente', versao };
  if (!arquivo) return { estado: 'parado', versao };
  if (!versao.endsWith(` ${arquivo}`)) return { estado: 'carregando', versao };
  if (diz === `falhou ${versao}`) return { estado: 'falhou', versao };
  if (diz === `ligado ${versao}` && !conferir && prontos.get(tipo) === versao) return { estado: 'pronto', versao };
  const saude = await fetch(new URL('/health', enderecoDoMotor(tipo)), { signal: AbortSignal.timeout(1_000) }).then((r) => (r.ok ? 'ok' : 'carregando'), () => 'mudo');
  if (saude === 'ok' && diz === `ligado ${versao}`) { prontos.set(tipo, versao); return { estado: 'pronto', versao }; }
  return { estado: 'carregando', versao };
}

/** Faz os motores rodarem o que o banco manda. Etapa desligada ou servidor externo = motor vazio, sem ocupar memória. */
export async function sincronizar(b: Executor, renovar?: TipoModelo): Promise<void> {
  const e = (await b.query('SELECT local_ativo AND local_url IS NULL AS texto, audio_local_ativo AND audio_local_url IS NULL AS audio FROM config_etapas')).rows[0];
  const ativos = (await b.query('SELECT tipo, arquivo FROM modelos WHERE ativo')).rows as { tipo: TipoModelo; arquivo: string }[];
  for (const tipo of TIPOS) await apontar(tipo, (e[tipo] && ativos.find((m) => m.tipo === tipo)?.arquivo) || null, renovar === tipo);
}

/** Nome do modelo em uso de cada tipo, para mostrar nas telas. */
export async function modelosAtivos(b: Executor): Promise<Record<TipoModelo, string | null>> {
  const r = (await b.query('SELECT tipo, nome FROM modelos WHERE ativo')).rows as { tipo: TipoModelo; nome: string }[];
  return { texto: r.find((m) => m.tipo === 'texto')?.nome ?? null, audio: r.find((m) => m.tipo === 'audio')?.nome ?? null };
}
