export class ErroApi extends Error { constructor(readonly status: number, msg: string) { super(msg); } }

/** status 0 = rede. Só esse caso e os 5xx valem nova tentativa. */
export async function api<T = unknown>(url: string, op: { metodo?: string; corpo?: unknown; limiteMs?: number } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: op.metodo ?? (op.corpo ? 'POST' : 'GET'), signal: AbortSignal.timeout(op.limiteMs ?? 8000),
      ...(op.corpo !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(op.corpo) }) });
  } catch { throw new ErroApi(0, 'Sem conexão.'); }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroApi(r.status, dados.erro ?? 'Algo deu errado. Tente de novo.');
  return dados as T;
}

export const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const data = (d: string) => d.slice(0, 10).split('-').reverse().join('/');
export const hora = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const mes = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
export const legivel = (t: string) => t.replace('[CPF informado]', 'CPF enviado').replace('[código]', 'Código enviado')
  .replace(/\[Anexo enviado: (\w+), (?:conteúdo não lido|já lido pelo sistema)\]/, (_, tipo) => `${tipo === 'PDF' ? 'PDF' : 'Imagem'}`).replace('[Áudio enviado]', 'Áudio')
  .replace('[Vídeo enviado, conteúdo não visto]', 'Vídeo').replace('[Figurinha enviada]', 'Figurinha').replace('[Conteúdo enviado, não suportado]', 'Conteúdo não suportado')
  .replace(/\[Arquivo enviado pelo atendente: ([^\]]+)\]/, 'Arquivo: $1').replaceAll('[número ditado]', '(número ditado)');
