import type { Executor } from '../banco.ts';
import type { TipoModelo } from '../modelos/arquivo.ts';
import { enderecoDoMotor, sincronizar, verMotor } from '../modelos/motores.ts';
import { cifrar, decifrar } from '../segredos.ts';
import { modeloAnthropic } from './anthropic.ts';
import { type Ouvinte, ouvinteOpenAi } from './audio.ts';
import { modeloLocal, type ModeloLocal } from './local.ts';
import { type Imagem, type Leitura, lerArquivo, prepararImagem } from './ocr.ts';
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

export function validarUrl(u: string | null) {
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

export async function chaveParaUsar(b: Executor, d: Pick<DadosConfig, 'provedor' | 'urlBase' | 'chave'>): Promise<string> {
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
function fabricaDeModelo(b: Executor): () => Promise<ModeloIa | null> {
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

/** Endereço nulo = o motor da plataforma, com o modelo em uso. Preenchido = servidor externo. */
export interface DadosEtapas { regras: boolean; localAtivo: boolean; localUrl: string | null; localModelo: string | null;
  audioLocalAtivo: boolean; audioLocalUrl: string | null; audioLocalModelo: string | null; audioApiAtivo: boolean; audioApiModelo: string; audioApiPreco: number;
  comprovanteLocalAtivo: boolean; comprovanteApiAtivo: boolean }
/** Por onde um pedido passa antes do atendente. Etapa desligada ou sem configuração é pulada. */
export interface Etapas { regras: boolean; local: ModeloLocal | null; api: ModeloIa | null; ouvintes: Ouvinte[];
  /** Leitura do comprovante que a pessoa manda. Sem isto, o arquivo vai direto para um atendente. `api`: o modelo pago pode ajudar no que o OCR não resolveu. */
  comprovante?: { ler: (dados: Buffer, tipo: string) => Promise<Leitura>; preparar?: (dados: Buffer, tipo: string) => Promise<Imagem>; api: boolean } }

/** http sem criptografia só dentro da própria rede: é onde um servidor de modelo costuma rodar. */
const REDE_INTERNA = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9_-]+|[a-z0-9-]+\.(local|internal))$/;
export function validarUrlLocal(u: string): void {
  let url: URL;
  try { url = new URL(u); } catch { throw new ErroConfig('Endereço do modelo local inválido.'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && REDE_INTERNA.test(url.hostname))) {
    throw new ErroConfig('O endereço do modelo local precisa ser da sua rede (http) ou usar https.');
  }
}

export async function lerEtapas(b: Executor): Promise<DadosEtapas> {
  const r = (await b.query('SELECT * FROM config_etapas')).rows[0];
  return { regras: r.regras, localAtivo: r.local_ativo, localUrl: r.local_url, localModelo: r.local_modelo,
    audioLocalAtivo: r.audio_local_ativo, audioLocalUrl: r.audio_local_url, audioLocalModelo: r.audio_local_modelo,
    audioApiAtivo: r.audio_api_ativo, audioApiModelo: r.audio_api_modelo, audioApiPreco: Number(r.audio_api_preco),
    comprovanteLocalAtivo: r.comprovante_local_ativo, comprovanteApiAtivo: r.comprovante_api_ativo };
}

/** O servidor que atende a etapa: externo, se configurado, ou o motor da plataforma. Nulo = nenhum modelo pronto para usar agora. */
export interface Servidor { url: string; modelo: string; versao: string }
export async function servidorLocal(b: Executor, tipo: TipoModelo, d: DadosEtapas): Promise<Servidor | null> {
  const [ativo, url, modelo] = tipo === 'texto' ? [d.localAtivo, d.localUrl, d.localModelo] : [d.audioLocalAtivo, d.audioLocalUrl, d.audioLocalModelo];
  if (!ativo) return null;
  if (url) return { url, modelo: modelo!, versao: '' };
  const m = (await b.query('SELECT nome, arquivo FROM modelos WHERE tipo=$1 AND ativo', [tipo])).rows[0];
  if (!m) return null;
  const { estado, versao } = await verMotor(tipo, m.arquivo);
  return estado === 'pronto' ? { url: new URL('/v1', enderecoDoMotor(tipo)).href, modelo: m.nome, versao } : null;
}

export async function salvarEtapas(b: Executor, d: DadosEtapas): Promise<void> {
  for (const [tipo, ativo, url, modelo] of [['texto', d.localAtivo, d.localUrl, d.localModelo], ['audio', d.audioLocalAtivo, d.audioLocalUrl, d.audioLocalModelo]] as const) {
    if (url) { if (!modelo) throw new ErroConfig('Informe o nome do modelo no servidor externo.'); if (ativo) validarUrlLocal(url); }
    else if (ativo && !(await b.query('SELECT 1 FROM modelos WHERE tipo=$1 AND ativo', [tipo])).rowCount) {
      throw new ErroConfig(`Nenhum modelo de ${tipo === 'texto' ? 'texto' : 'áudio'} em uso. Escolha um na tela Modelos.`);
    }
  }
  if (d.audioApiAtivo && (await lerConfigPublica(b))?.provedor !== 'openai') throw new ErroConfig('A transcrição por API usa a chave do modelo por API, que precisa ser do tipo OpenAI. A Anthropic não transcreve áudio.');
  await b.query(`UPDATE config_etapas SET regras=$1, local_ativo=$2, local_url=$3, local_modelo=$4, audio_local_ativo=$5, audio_local_url=$6, audio_local_modelo=$7,
    audio_api_ativo=$8, audio_api_modelo=$9, audio_api_preco=$10, comprovante_local_ativo=$11, comprovante_api_ativo=$12, atualizada_em=now()`, [d.regras, d.localAtivo, d.localUrl, d.localModelo,
    d.audioLocalAtivo, d.audioLocalUrl, d.audioLocalModelo, d.audioApiAtivo, d.audioApiModelo, d.audioApiPreco,
    d.comprovanteLocalAtivo, d.comprovanteApiAtivo]);
  await sincronizar(b);
}

export const ouvinteLocal = (s: Pick<Servidor, 'url' | 'modelo'>, unico: boolean): Ouvinte =>
  ouvinteOpenAi({ id: 'local', url: s.url, chave: 'local', modelo: s.modelo, precoPorMinuto: 0, limiteMs: unico ? 40_000 : 12_000 });
/** Usa a chave já cadastrada para o modelo por API. */
export async function ouvinteApi(b: Executor, d: DadosEtapas): Promise<Ouvinte | null> {
  const r = (await b.query(`SELECT url_base, chave_cifrada FROM config_ia WHERE provedor='openai'`)).rows[0];
  return r ? ouvinteOpenAi({ id: 'api', url: r.url_base, chave: decifrar(r.chave_cifrada), modelo: d.audioApiModelo, precoPorMinuto: d.audioApiPreco, limiteMs: 20_000 }) : null;
}

export function fabricaDeEtapas(b: Executor): () => Promise<Etapas> {
  const lerApi = fabricaDeModelo(b);
  let versao = '';
  let local: ModeloLocal | null = null;
  return async () => {
    const [d, api] = await Promise.all([lerEtapas(b), lerApi()]);
    const [texto, audio] = await Promise.all([servidorLocal(b, 'texto', d), servidorLocal(b, 'audio', d)]);
    const v = texto ? `${texto.url} ${texto.modelo} ${texto.versao} ${!api}` : '';
    if (v !== versao) {
      versao = v;
      local = texto && modeloLocal({ ...texto, unico: !api });
      void local?.aquecer(); // carregar leva segundos: começa já, sem segurar ninguém
    }
    const pago = d.audioApiAtivo ? await ouvinteApi(b, d) : null;
    return { regras: d.regras, local, api, ouvintes: [...(audio ? [ouvinteLocal(audio, !pago)] : []), ...(pago ? [pago] : [])],
      comprovante: d.comprovanteLocalAtivo ? { ler: lerArquivo, preparar: prepararImagem, api: d.comprovanteApiAtivo } : undefined };
  };
}
