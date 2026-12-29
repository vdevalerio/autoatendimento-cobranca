import { lookup } from 'node:dns';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { CABECALHO, ErroModelo, reconhecer, type TipoModelo } from './arquivo.ts';

const INTERNOS = new BlockList();
for (const [rede, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) INTERNOS.addSubnet(rede, bits, 'ipv4');
for (const [rede, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) INTERNOS.addSubnet(rede, bits, 'ipv6');
export const enderecoInterno = (ip: string) => INTERNOS.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** Confere o IP no momento da conexão: checar antes deixaria o nome mudar de endereço entre a conferência e o uso. */
const resolverPublico: LookupFunction = (nome, op, pronto) => lookup(nome, { ...op, all: true }, (e, lista) => {
  if (e) return pronto(e, '', 4);
  const bom = lista.filter((x) => !enderecoInterno(x.address));
  if (!bom.length) return pronto(new ErroModelo('O link aponta para um endereço interno da rede.'), '', 4);
  if (op.all) return (pronto as unknown as (e: null, l: typeof bom) => void)(null, bom);
  pronto(null, bom[0]!.address, bom[0]!.family);
});

export type Buscar = (url: string, op?: { desde?: number; ate?: number; sinal?: AbortSignal }) => Promise<IncomingMessage>;

/** Só https e só internet: o link vem de uma tela, e o servidor não pode virar porta para a rede interna. */
export const buscar: Buscar = async (url, op = {}) => {
  let u: URL;
  try { u = new URL(url); } catch { throw new ErroModelo('Link inválido.'); }
  for (let saltos = 0; saltos < 6; saltos++) {
    const nome = u.hostname.replace(/^\[|\]$/g, '');
    if (u.protocol !== 'https:') throw new ErroModelo('O link precisa começar com https.');
    if (isIP(nome) && enderecoInterno(nome)) throw new ErroModelo('O link aponta para um endereço interno da rede.');
    const r = await new Promise<IncomingMessage>((ok, erro) => {
      const pedido = request(u, { lookup: resolverPublico, signal: op.sinal, headers: { 'user-agent': 'baixador-de-modelos',
        ...((op.desde || op.ate) && { range: `bytes=${op.desde ?? 0}-${op.ate ?? ''}` }) } }, ok);
      pedido.setTimeout(30_000, () => pedido.destroy(new Error('sem resposta em 30 s')));
      pedido.on('error', erro).end();
    });
    const s = r.statusCode!;
    if (s >= 300 && s < 400 && r.headers.location) { r.destroy(); u = new URL(r.headers.location, u); continue; }
    if (s === 200 || s === 206 || s === 416) return r;
    r.destroy();
    if (s === 401 || s === 403) throw new ErroModelo('O repositório pede login ou autorização. Baixe o arquivo no navegador e envie por aqui.');
    if (s === 404 || s === 410) throw new ErroModelo('O arquivo não existe nesse endereço.');
    throw new Error(`o repositório respondeu ${s}`);
  }
  throw new ErroModelo('O link redireciona vezes demais.');
};

async function lerAte(r: IncomingMessage, max: number): Promise<Buffer> {
  const partes: Buffer[] = []; let n = 0;
  for await (const p of r) { partes.push(p); if ((n += p.length) >= max) break; } // sair do laço fecha a conexão
  return Buffer.concat(partes).subarray(0, max);
}
async function json<T>(b: Buscar, url: string): Promise<T> {
  const t = await lerAte(await b(url), 8_000_000);
  try { return JSON.parse(t.toString()); } catch { throw new ErroModelo('O repositório respondeu algo inesperado.'); }
}

export interface Opcao { url: string; arquivo: string; tipo: TipoModelo; bytes: number | null; sha256: string | null; licenca: string | null }
interface ItemHf { type: string; path: string; size: number; lfs?: { oid: string } }
/** Partes de um modelo dividido, projetores de imagem e aceleradores não funcionam sozinhos. */
const SOZINHO_NAO = /-\d{5}-of-\d{5}|mmproj|(^|\/)mtp-|encoder|\.en[.-]/i;

const ROTA_HF = /^(?:https?:\/\/)?(?:www\.)?(?:huggingface\.co|hf\.co)\/(?!datasets\/|spaces\/|api\/)([\w.-]+\/[\w.-]+)(?:\/(blob|resolve|tree)\/([^/?#]+)(?:\/([^?#]+))?)?\/?(?:[?#].*)?$/i;

/** Página de um modelo no Hugging Face vira a lista dos arquivos que servem; link direto vira uma opção só. */
export async function examinar(link: string, b: Buscar = buscar): Promise<Opcao[]> {
  const texto = link.trim();
  const hf = ROTA_HF.exec(/^[\w.-]+\/[\w.-]+$/.test(texto) ? `huggingface.co/${texto}` : texto);
  if (hf) {
    const [, repo, rota, versao = 'main', caminho] = hf;
    const [arvore, ficha] = await Promise.all([
      json<ItemHf[]>(b, `https://huggingface.co/api/models/${repo}/tree/${versao}?recursive=1`),
      json<{ cardData?: { license?: string | string[]; license_name?: string } }>(b, `https://huggingface.co/api/models/${repo}`)]);
    const licenca = ficha.cardData?.license_name ?? [ficha.cardData?.license ?? []].flat()[0] ?? null;
    const exato = rota !== 'tree' && caminho ? decodeURIComponent(caminho) : null;
    const itens = arvore.filter((i) => i.type === 'file' && (exato ? i.path === exato : /(\.gguf|(^|\/)ggml-[^/]+\.bin)$/i.test(i.path) && !SOZINHO_NAO.test(i.path)));
    if (!itens.length) throw new ErroModelo(exato ? 'O arquivo não existe nesse endereço.' : 'Esse repositório não tem arquivo GGUF nem ggml pronto para usar. Procure uma versão com "GGUF" no nome.');
    const opcoes = itens.map((i): Opcao => ({ url: `https://huggingface.co/${repo}/resolve/${versao}/${i.path.split('/').map(encodeURIComponent).join('/')}`,
      arquivo: i.path.split('/').at(-1)!, tipo: /\.bin$/i.test(i.path) ? 'audio' : 'texto', bytes: i.size, sha256: i.lfs?.oid ?? null, licenca })).sort((x, y) => x.bytes! - y.bytes!);
    // um só: já dá para olhar por dentro. Na lista, a conferência fica para quando a pessoa escolher.
    if (opcoes.length === 1) opcoes[0]!.tipo = reconhecer(await lerAte(await b(opcoes[0]!.url, { ate: CABECALHO - 1 }), CABECALHO));
    return opcoes;
  }
  const r = await b(texto, { ate: CABECALHO - 1 });
  const total = Number(r.headers['content-range']?.split('/')[1] ?? (r.statusCode === 200 ? r.headers['content-length'] : NaN));
  const nome = /filename="?([^";]+)/i.exec(r.headers['content-disposition'] ?? '')?.[1] ?? decodeURIComponent(new URL(texto).pathname.split('/').at(-1) || 'modelo');
  if (/text\/html/.test(r.headers['content-type'] ?? '')) { r.destroy(); throw new ErroModelo('O link abre uma página, não um arquivo. Copie o endereço do botão de download.'); }
  return [{ url: texto, arquivo: nome, tipo: reconhecer(await lerAte(r, CABECALHO)), bytes: total > 0 ? total : null, sha256: null, licenca: null }];
}
