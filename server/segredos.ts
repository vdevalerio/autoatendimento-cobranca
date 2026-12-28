import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.ts';

/** Uma chave derivada por finalidade: um HMAC de CPF nunca vale como assinatura de sessão. */
const derivar = (uso: string) => Buffer.from(hkdfSync('sha256', config.segredo, 'autoatendimento', uso, 32));

export function hmac(uso: string, valor: string): string {
  return createHmac('sha256', derivar(uso)).update(valor).digest('hex');
}
export function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function cifrar(texto: string, uso = 'chave-ia'): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', derivar(uso), iv);
  const dados = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), dados]).toString('base64');
}
export function decifrar(cifrado: string, uso = 'chave-ia'): string {
  const b = Buffer.from(cifrado, 'base64');
  const d = createDecipheriv('aes-256-gcm', derivar(uso), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
