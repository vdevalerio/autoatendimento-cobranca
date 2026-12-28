import type { FastifyReply, FastifyRequest } from 'fastify';
import { ErroPedido } from '../conversa/conversa.ts';
import { hmac, iguais } from '../segredos.ts';

export function lerCookie(req: FastifyRequest, nome: string): string | null {
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const i = parte.indexOf('=');
    if (parte.slice(0, i).trim() === nome) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

/** HttpOnly: script da página não lê. SameSite=Strict: outro site não consegue agir em nome da pessoa. */
export function porCookie(req: FastifyRequest, r: FastifyReply, nome: string, valor: string, segundos?: number): void {
  const antigos = r.getHeader('set-cookie');
  const novo = `${nome}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=Strict` +
    (req.protocol === 'https' ? '; Secure' : '') + (segundos === undefined ? '' : `; Max-Age=${segundos}`);
  r.header('set-cookie', antigos ? [antigos as string, novo].flat() : novo);
}

export type Papel = 'admin' | 'atendente';
export interface Sessao { papel: Papel; nome: string; expira: number }
const DURACAO_S = 8 * 3600;

export function abrirSessao(req: FastifyRequest, r: FastifyReply, papel: Papel, nome: string): void {
  const dados = Buffer.from(JSON.stringify({ papel, nome, expira: Date.now() + DURACAO_S * 1000 } satisfies Sessao)).toString('base64url');
  porCookie(req, r, papel, `${dados}.${hmac('sessao', dados)}`, DURACAO_S);
}

export function sessao(req: FastifyRequest, papel: Papel): Sessao {
  const [dados, assinatura] = (lerCookie(req, papel) ?? '').split('.');
  if (dados && assinatura && iguais(assinatura, hmac('sessao', dados))) {
    const s = JSON.parse(Buffer.from(dados, 'base64url').toString()) as Sessao;
    if (s.papel === papel && s.expira > Date.now()) return s;
  }
  throw new ErroPedido(401, 'Entre para continuar.');
}

/** Limite simples em memória, por instância. Com várias instâncias, isto vai para o balanceador (ver CORTES.md). */
export function limitePorIp(max: number, janelaMs: number) {
  const usos = new Map<string, { n: number; ate: number }>();
  return (req: FastifyRequest) => {
    const agora = Date.now();
    if (usos.size > 50_000) for (const [k, v] of usos) if (v.ate < agora) usos.delete(k);
    const u = usos.get(req.ip);
    if (!u || u.ate < agora) { usos.set(req.ip, { n: 1, ate: agora + janelaMs }); return; }
    if (++u.n > max) throw new ErroPedido(429, 'Muitas tentativas. Espere alguns minutos.');
  };
}
