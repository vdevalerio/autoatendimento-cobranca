import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { transacao } from '../banco.ts';
import { confirmarProposta } from '../conversa/acordos.ts';
import { criarConversa, encerrar, ErroPedido, lerConversa, type Servicos, tokenConfere } from '../conversa/conversa.ts';
import { receber } from '../conversa/entrada.ts';
import { codigoAtivo } from '../conversa/identidade.ts';
import { log } from '../log.ts';
import { exigir, lerCookie, limitePorIp, porCookie } from './sessao.ts';

const Mensagem = z.object({
  id: z.uuid(), texto: z.string().max(2000).default(''),
  anexo: z.object({ tipo: z.string().max(60), base64: z.string().max(7_200_000) }).optional(),
});

/** Confere os primeiros bytes: o tipo que o navegador declara não é confiável. */
function tipoReal(d: Buffer): string | null {
  if (d.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (d.subarray(0, 4).toString() === 'RIFF' && d.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (d.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}

export function rotasAssociado(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  const novas = limitePorIp(120, 3600_000); // folgado: operadoras de celular põem muita gente no mesmo IP

  async function minha(req: FastifyRequest): Promise<string> {
    const [id, token] = (lerCookie(req, 'conversa') ?? '').split('.');
    if (!id || !token || !(await tokenConfere(b, id, token))) throw new ErroPedido(401, 'Conversa não encontrada. Comece uma nova.');
    return id;
  }

  app.post('/api/conversas', async (req, r) => {
    novas(req);
    const { id, token } = await criarConversa(b);
    porCookie(req, r, 'conversa', `${id}.${token}`);
    return r.code(201).send({ ok: true });
  });

  app.get<{ Querystring: { desde?: string } }>('/api/conversa', async (req) => {
    const id = await minha(req);
    const desde = Number(req.query.desde) || 0;
    const c = await lerConversa(b, id);
    const [ms, ps, codigo, fila] = await Promise.all([
      b.query('SELECT id::int, id_cliente AS "idCliente", autor, texto, cartao, anexo_id AS "anexoId", criada_em AS em FROM mensagens WHERE conversa_id=$1 AND id>$2 ORDER BY id LIMIT 500', [id, desde]),
      b.query('SELECT id, estado, expira_em AS "expiraEm" FROM propostas WHERE conversa_id=$1', [id]),
      !c.associado_id && codigoAtivo(b, id),
      c.status === 'fila' ? b.query(`SELECT count(*)::int AS n FROM conversas WHERE status='fila' AND passada_em<=$1`, [c.passada_em]) : null,
    ]);
    return { status: c.status, atendente: c.atendente, primeiroNome: c.associado_nome?.split(' ')[0] ?? null, identificado: !!c.associado_id, esperandoCodigo: codigo, digitando: c.status === 'bot' && c.processar_em !== null,
      posicao: fila ? Math.max(1, fila.rows[0].n) : null, propostas: ps.rows, mensagens: ms.rows };
  });

  app.post('/api/conversa/mensagens', { bodyLimit: 7_500_000 }, async (req, r) => {
    const id = await minha(req);
    const m = Mensagem.parse(req.body);
    let anexo: { tipo: string; dados: Buffer } | undefined;
    if (m.anexo) {
      const dados = Buffer.from(m.anexo.base64, 'base64');
      const tipo = m.anexo.tipo.startsWith('audio/') ? m.anexo.tipo : tipoReal(dados); // áudio não é guardado
      if (!tipo) throw new ErroPedido(415, 'Aceito foto (JPG, PNG, WEBP) ou PDF.');
      if (dados.length > 5_000_000) throw new ErroPedido(413, 'O arquivo passa de 5 MB.');
      anexo = { tipo, dados };
    }
    return r.code(202).send(await receber(s, id, { idCliente: m.id, texto: m.texto, anexo }));
  });

  app.post<{ Params: { id: string } }>('/api/conversa/propostas/:id/confirmar', async (req, r) => {
    const id = await minha(req);
    const proposta = z.uuid().parse(req.params.id);
    void confirmarProposta(s, id, proposta).catch((e) => log.erro('confirmar_falhou', { conversa: id, erro: e }));
    return r.code(202).send({ ok: true });
  });

  app.post('/api/conversa/encerrar', async (req) => {
    const id = await minha(req);
    await transacao(b, async (t) => { await lerConversa(t, id, true); await encerrar(t, id, 'associado', 'Você encerrou a conversa. Quando precisar, é só começar outra.'); });
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/api/anexos/:id', async (req, r: FastifyReply) => {
    const a = (await b.query('SELECT conversa_id, tipo, dados FROM anexos WHERE id=$1', [z.uuid().parse(req.params.id)])).rows[0];
    let pode = false;
    try { await exigir(b, req, 'conversas.ver'); pode = !!a; } catch { pode = !!a && (await minha(req)) === a.conversa_id; }
    if (!pode) throw new ErroPedido(404, 'Arquivo não encontrado.');
    return r.type(a.tipo).header('content-disposition', a.tipo === 'application/pdf' ? 'attachment; filename="anexo.pdf"' : 'inline').header('cache-control', 'private, no-store').send(a.dados);
  });

  if (config.demo) {
    app.get('/api/demo/sms', async () => (await b.query('SELECT id::int, destino, texto, criado_em AS em FROM sms_simulados ORDER BY id DESC LIMIT 10')).rows);
  }
  app.get('/api/demo', async () => ({ demo: config.demo }));
}
