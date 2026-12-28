import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 2 ** 15, R = 8, P = 3, TAMANHO = 32; // parâmetros recomendados pela OWASP para scrypt
const derivar = (senha: string, sal: Buffer) => new Promise<Buffer>((ok, ruim) =>
  scrypt(senha.normalize('NFKC'), sal, TAMANHO, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? ruim(e) : ok(k))));

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `${sal.toString('base64')}.${(await derivar(senha, sal)).toString('base64')}`;
}

const FALSO = `${randomBytes(16).toString('base64')}.${randomBytes(TAMANHO).toString('base64')}`;
/** Sem hash, confere contra um falso: e-mail inexistente demora o mesmo que senha errada. */
export async function conferir(senha: string, hash: string | undefined): Promise<boolean> {
  const [sal, chave] = (hash ?? FALSO).split('.').map((x) => Buffer.from(x, 'base64')) as [Buffer, Buffer];
  return timingSafeEqual(await derivar(senha, sal), chave) && !!hash;
}

/** Sem letras que se confundem: alguém vai ditar ou copiar isto à mão. */
export function senhaTemporaria(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const t = Array.from(randomBytes(64)).filter((b) => b < 248).slice(0, 12).map((b) => letras[b % 31]).join('');
  return t.match(/.{4}/g)!.join('-');
}
