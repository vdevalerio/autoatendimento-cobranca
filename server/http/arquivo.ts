import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErroPedido } from '../conversa/conversa.ts';
import { ACEITOS, classeDe, LIMITES, MAIOR_ARQUIVO, NOME_DA_CLASSE, nomeSeguro, tipoReal } from '../dominio/midia.ts';

export const Arquivo = z.object({ tipo: z.string().max(100), nome: z.string().max(300).optional(), base64: z.string().max(Math.ceil(MAIOR_ARQUIVO / 3) * 4 + 4) });

/** O que vale é o conteúdo: tipo e tamanho são conferidos nos bytes recebidos. */
export function conferirArquivo(a: z.infer<typeof Arquivo>): { tipo: string; nome: string; dados: Buffer } {
  const dados = Buffer.from(a.base64, 'base64'), tipo = tipoReal(dados, a.tipo);
  if (!tipo) throw new ErroPedido(415, `Não consigo abrir esse arquivo. ${ACEITOS}`);
  const classe = classeDe(tipo);
  if (dados.length > LIMITES[classe]) throw new ErroPedido(413, `O limite para ${NOME_DA_CLASSE[classe]} é ${LIMITES[classe] / 1_000_000} MB.`);
  return { tipo, nome: nomeSeguro(a.nome, tipo), dados };
}

/** Boleto: foi o sistema que gerou, então pode abrir na própria aba. */
export const enviarBoleto = (r: FastifyReply, pdf: Buffer, nome: string): FastifyReply =>
  r.type('application/pdf').header('cache-control', 'private, no-store').header('content-disposition', `inline; filename="${nome.replace(/[^\w.-]/g, '')}"`).send(pdf);

/** Devolve o arquivo inteiro ou o trecho pedido: sem trechos, o Safari não toca áudio nem vídeo. */
export function enviarArquivo(req: FastifyRequest, r: FastifyReply, a: { tipo: string; nome: string | null; dados: Buffer }): FastifyReply {
  const nome = nomeSeguro(a.nome, a.tipo), total = a.dados.length;
  r.type(a.tipo).header('cache-control', 'private, no-store').header('accept-ranges', 'bytes')
    .header('content-disposition', `${classeDe(a.tipo) === 'documento' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(nome).replace(/\(/g, '%28').replace(/\)/g, '%29')}`);
  const t = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (!t || (!t[1] && !t[2])) return r.send(a.dados);
  const de = t[1] ? Number(t[1]) : Math.max(0, total - Number(t[2])), ate = t[1] && t[2] ? Math.min(Number(t[2]), total - 1) : total - 1;
  if (de > ate) return r.code(416).header('content-range', `bytes */${total}`).send();
  return r.code(206).header('content-range', `bytes ${de}-${ate}/${total}`).send(a.dados.subarray(de, ate + 1));
}
