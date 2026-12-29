import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Permissao } from '../acesso/permissoes.ts';
import { daSessao, type Eu } from '../acesso/usuarios.ts';
import type { Banco } from '../banco.ts';
import { marcarAtor } from '../registro.ts';
import { ErroPedido } from '../conversa/conversa.ts';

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

/** Quem está logado. Não olha permissão: serve para /api/eu e para a troca de senha obrigatória. */
export async function logado(b: Banco, req: FastifyRequest): Promise<Eu> {
  const eu = await daSessao(b, lerCookie(req, 'equipe'));
  if (!eu) throw new ErroPedido(401, 'Entre para continuar.');
  marcarAtor(req, eu.id);
  return eu;
}
/** Basta ter uma das permissões. A tela esconde o que não pode, mas quem protege é isto aqui. */
export async function exigir(b: Banco, req: FastifyRequest, ...uma: Permissao[]): Promise<Eu> {
  const eu = await logado(b, req);
  if (eu.trocarSenha) throw new ErroPedido(403, 'Troque a senha temporária antes de continuar.');
  if (!uma.some((p) => eu.permissoes.includes(p))) throw new ErroPedido(403, 'Seu perfil não tem acesso a isto.');
  return eu;
}

/** Limite simples em memória, por instância. Com várias instâncias, isto vai para o balanceador (ver CORTES.md). */
export function limitador(max: number, janelaMs: number) {
  const usos = new Map<string, { n: number; ate: number }>();
  return {
    contar(chave: string) {
      const agora = Date.now();
      if (usos.size > 50_000) for (const [k, v] of usos) if (v.ate < agora) usos.delete(k);
      const u = usos.get(chave);
      if (!u || u.ate < agora) { usos.set(chave, { n: 1, ate: agora + janelaMs }); return; }
      if (++u.n > max) throw new ErroPedido(429, 'Muitas tentativas. Espere alguns minutos.');
    },
    devolver(chave: string) { const u = usos.get(chave); if (u) u.n--; },
    zerar(chave: string) { usos.delete(chave); },
  };
}
export function limitePorIp(max: number, janelaMs: number) { const l = limitador(max, janelaMs); return (req: FastifyRequest) => l.contar(req.ip); }
