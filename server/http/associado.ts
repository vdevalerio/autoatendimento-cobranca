import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { armazem } from '../arquivos/armazem.ts';
import { transacao } from '../banco.ts';
import { confirmarProposta, registrandoAcordo } from '../conversa/acordos.ts';
import { ANEXO_DA_MENSAGEM, criarConversa, encerrar, ErroPedido, lerConversa, type Servicos, tokenConfere } from '../conversa/conversa.ts';
import { receber } from '../conversa/entrada.ts';
import { codigoAtivo } from '../conversa/identidade.ts';
import { MAIOR_CORPO } from '../dominio/midia.ts';
import { log } from '../log.ts';
import { Arquivo, conferirArquivo, enviarArquivo, enviarBoleto } from './arquivo.ts';
import { exigir, lerCookie, limitePorIp, porCookie } from './sessao.ts';

const Mensagem = z.object({
  id: z.uuid(), texto: z.string().max(2000).default(''),
  anexo: Arquivo.optional(),
});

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
    const [ms, ps, codigo, fila, arquivos] = await Promise.all([
      b.query(`SELECT m.id::int, m.id_cliente AS "idCliente", m.autor, m.texto, m.cartao, ${ANEXO_DA_MENSAGEM}, m.criada_em AS em FROM mensagens m WHERE m.conversa_id=$1 AND m.id>$2 ORDER BY m.id LIMIT 500`, [id, desde]),
      b.query('SELECT id, estado, expira_em AS "expiraEm" FROM propostas WHERE conversa_id=$1', [id]),
      !c.associado_id && codigoAtivo(b, id),
      c.status === 'fila' ? b.query(`SELECT count(*)::int AS n FROM conversas WHERE status='fila' AND passada_em<=$1`, [c.passada_em]) : null,
      // a transcrição e o download mudam mensagens que o aplicativo já buscou
      b.query(`SELECT m.id::int, m.texto, ${ANEXO_DA_MENSAGEM} FROM mensagens m WHERE m.conversa_id=$1 AND m.id<=$2 AND m.autor='associado' AND m.anexo_id IS NOT NULL`, [id, desde]),
    ]);
    const ouvindo = [...ms.rows, ...arquivos.rows].some((m) => m.anexo?.tipo.startsWith('audio/') && ['baixar', 'transcrever'].includes(m.anexo.estado));
    return { status: c.status, atendente: c.atendente, primeiroNome: c.associado_nome?.split(' ')[0] ?? null, identificado: !!c.associado_id, esperandoCodigo: codigo, digitando: c.status === 'bot' && (ouvindo || c.processar_em !== null),
      posicao: fila ? Math.max(1, fila.rows[0].n) : null, propostas: ps.rows, mensagens: ms.rows, atualizadas: arquivos.rows };
  });

  app.post('/api/conversa/mensagens', { bodyLimit: MAIOR_CORPO, onRequest: async (req) => { await minha(req); } }, async (req, r) => {
    const id = await minha(req);
    const m = Mensagem.parse(req.body);
    const arquivo = m.anexo && conferirArquivo(m.anexo);
    return r.code(202).send(await receber(s, id, { idCliente: m.id, texto: m.texto, arquivo }));
  });

  app.post<{ Params: { id: string } }>('/api/conversa/propostas/:id/confirmar', async (req, r) => {
    const id = await minha(req);
    const proposta = z.uuid().parse(req.params.id);
    void confirmarProposta(s, id, proposta).catch((e) => log.erro('confirmar_falhou', { conversa: id, erro: e }));
    return r.code(202).send({ ok: true });
  });

  app.post('/api/conversa/encerrar', async (req) => {
    const id = await minha(req);
    await transacao(b, async (t) => {
      await lerConversa(t, id, true);
      if (await registrandoAcordo(t, id)) throw new ErroPedido(409, 'Seu acordo está sendo registrado. Espere um instante para encerrar.');
      await encerrar(t, id, 'associado', 'Você encerrou a conversa. Quando precisar, é só começar outra.');
    });
    return { ok: true };
  });

  app.get<{ Params: { boleto: string; dia: string } }>('/api/boletos/:boleto/:dia', async (req, r) => {
    const { boleto, dia } = z.object({ boleto: z.string().max(100), dia: z.iso.date() }).parse(req.params);
    const v = (await b.query('SELECT titular, dados FROM segundas_vias WHERE boleto_id=$1 AND dia=$2', [boleto, dia])).rows[0] as { titular: string | null; dados: { arquivo?: string } } | undefined;
    let pode = false;
    try { await exigir(b, req, 'conversas.ver'); pode = true; } catch { pode = !!v?.titular && (await lerConversa(b, await minha(req))).associado_id === v.titular; }
    const pdf = pode && v?.dados.arquivo ? await armazem().ler(v.dados.arquivo) : null;
    if (!pdf) throw new ErroPedido(404, 'Boleto não encontrado.'); // a mesma resposta para "não existe" e "não é seu"
    return enviarBoleto(r, pdf, `boleto-${boleto}.pdf`);
  });

  app.get<{ Params: { id: string } }>('/api/anexos/:id', async (req, r) => {
    const a = (await b.query('SELECT conversa_id, tipo, nome, dados FROM anexos WHERE id=$1 AND dados IS NOT NULL', [z.uuid().parse(req.params.id)])).rows[0];
    let pode = false;
    try { await exigir(b, req, 'conversas.ver'); pode = !!a; } catch { pode = !!a && (await minha(req)) === a.conversa_id; }
    if (!pode) throw new ErroPedido(404, 'Arquivo não encontrado.');
    return enviarArquivo(req, r, a);
  });
}
