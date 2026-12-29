import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { armazem } from '../arquivos/armazem.ts';
import { dadosDe, listarCanais, salvarCanal, testarCanal } from '../canais/config.ts';
import { receberDoCanal } from '../canais/entrada.ts';
import { canalPorId } from '../canais/registro.ts';
import { Recusado } from '../canais/tipos.ts';
import { config } from '../config.ts';
import { fotografar } from '../ia/ocr.ts';
import { ANEXO_DA_MENSAGEM, ErroPedido, type Servicos } from '../conversa/conversa.ts';
import { classeDe, MAIOR_CORPO } from '../dominio/midia.ts';
import { log } from '../log.ts';
import { Arquivo, conferirArquivo, enviarArquivo, enviarBoleto } from './arquivo.ts';
import { exigir, limitePorIp } from './sessao.ts';

const Valores = z.record(z.string().max(60), z.string().max(2000));
const Mudanca = z.object({ ativo: z.boolean(), valores: Valores });

export function rotasCanais(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  type PorId = { Params: { canal: string } };

  /** Uma rota para todos os serviços: quem sabe ler e conferir cada um é o adaptador. */
  app.register(async (interno) => {
    interno.removeAllContentTypeParsers();
    interno.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, corpo, pronto) => pronto(null, corpo));
    interno.route<PorId>({
      method: ['GET', 'POST'], url: '/api/canais/:canal', bodyLimit: 1_000_000,
      handler: async (req, r) => {
        const canal = canalPorId(req.params.canal), dados = canal && (await dadosDe(b, canal.id));
        if (!canal || !dados) return r.code(404).send({ erro: 'Canal não encontrado.' });
        const busca = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        try {
          const { eventos, resposta } = canal.receber({
            metodo: req.method, cabecalhos: req.headers as Record<string, string | undefined>,
            consulta: Object.fromEntries(new URLSearchParams(busca)), corpo: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
          }, dados);
          for (const e of eventos) await receberDoCanal(s, canal.id, e);
          return r.type(resposta?.tipo ?? 'application/json').send(resposta?.corpo ?? '{}');
        } catch (e) {
          if (!(e instanceof Recusado)) throw e;
          log.aviso('canal_origem_recusada', { canal: canal.id, motivo: e.message });
          return r.code(403).send({ erro: e.message });
        }
      },
    });
  });

  app.get('/api/admin/canais', async (req) => { await exigir(b, req, 'canais.configurar'); return listarCanais(b); });
  app.put<PorId>('/api/admin/canais/:canal', async (req) => {
    await exigir(b, req, 'canais.configurar');
    await salvarCanal(b, req.params.canal, Mudanca.parse(req.body));
    return { ok: true };
  });
  app.post<PorId>('/api/admin/canais/:canal/testar', async (req) => {
    await exigir(b, req, 'canais.configurar');
    return { conta: await testarCanal(b, req.params.canal, Valores.parse(req.body)) };
  });

  app.get('/api/demo', async () => ({ demo: config.demo }));
  if (!config.demo) return;

  // Simulador: conversa pelos canais que ainda não têm credencial. Com o canal ligado de verdade, sai de cena.
  const limite = limitePorIp(600, 3600_000);
  const simulavel = async (id: string) => {
    const c = canalPorId(id);
    if (!c) throw new ErroPedido(404, 'Canal não encontrado.');
    if (await dadosDe(b, id)) throw new ErroPedido(409, `${c.nome} está ligado de verdade. Use o próprio serviço para testar.`);
    return c;
  };
  app.get('/api/demo/canais', async () => (await listarCanais(b)).map((c) => ({ id: c.id, nome: c.nome, ativo: c.ativo, exemplo: canalPorId(c.id)!.exemploContato })));
  app.get('/api/demo/codigos', async () => (await b.query(`SELECT id::int, canal, destino, texto, criada_em AS em FROM entregas
    WHERE mensagem_id IS NULL AND estado='simulada' ORDER BY id DESC LIMIT 10`)).rows);
  app.get<PorId & { Querystring: { contato?: string } }>('/api/demo/canais/:canal', async (req) => {
    await simulavel(req.params.canal);
    return (await b.query(`SELECT * FROM (
      SELECT 'm'||m.id AS id, 'pessoa' AS de, m.texto, m.criada_em AS em, m.id AS ordem, ${ANEXO_DA_MENSAGEM} FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.canal=$1 AND c.contato=$2 AND m.autor='associado'
      UNION ALL
      SELECT 'e'||e.id, 'atendimento', e.texto, e.criada_em, e.mensagem_id, CASE WHEN e.arquivo IS NOT NULL THEN json_build_object('id', 'e'||e.id, 'tipo', 'application/pdf', 'nome', e.arquivo->>'nome', 'estado', 'pronto', 'aberto', true) ELSE (SELECT json_build_object('id', a.id, 'tipo', a.tipo, 'nome', a.nome, 'estado', a.estado, 'aberto', true) FROM anexos a WHERE a.id=e.anexo_id) END FROM entregas e JOIN conversas c ON c.id=e.conversa_id WHERE c.canal=$1 AND c.contato=$2 AND e.mensagem_id IS NOT NULL AND e.estado='simulada'
      ORDER BY ordem DESC, id DESC LIMIT 100) x ORDER BY ordem, id`, [req.params.canal, String(req.query.contato ?? '')])).rows;
  });
  app.get<{ Params: { id: string } }>('/api/demo/anexos/:id', async (req, r) => {
    if (/^e\d{1,15}$/.test(req.params.id)) { // PDF de boleto: está no armazém, não na tabela de anexos
      const e = (await b.query(`SELECT canal, arquivo FROM entregas WHERE id=$1 AND arquivo IS NOT NULL AND estado='simulada'`, [req.params.id.slice(1)])).rows[0];
      const pdf = e && (await simulavel(e.canal), await armazem().ler(e.arquivo.chave));
      if (!pdf) throw new ErroPedido(404, 'Arquivo não encontrado.');
      return enviarBoleto(r, pdf, e.arquivo.nome);
    }
    const a = (await b.query('SELECT c.canal, a.tipo, a.nome, a.dados FROM anexos a JOIN conversas c ON c.id=a.conversa_id WHERE a.id=$1 AND a.dados IS NOT NULL AND c.contato IS NOT NULL', [z.uuid().parse(req.params.id)])).rows[0];
    if (!a) throw new ErroPedido(404, 'Arquivo não encontrado.');
    await simulavel(a.canal);
    return enviarArquivo(req, r, a);
  });
  // A base fictícia, para escolher com quem testar. Com um ERP de verdade ligado, não existe.
  if (!config.erpUrl) {
    app.get('/api/demo/clientes', async () => {
      const { boletosDe, clientesDaBase } = await import('../../simulador/dados.ts');
      return clientesDaBase().map((c) => ({ nome: c.nome, cpf: c.cpf, celular: `55${c.telefone}`, veiculos: c.veiculos.map((v) => v.modelo),
        boletos: boletosDe(c, new Set()).map((x) => ({ id: x.id, competencia: x.competencia, vencimento: x.vencimento, valor: Math.round(x.valor_original * 100), pago: x.status === 'pago' })) }));
    });
    app.get<{ Params: { id: string } }>('/api/demo/boletos/:id', async (req, r) => {
      const [{ acharBoleto }, { emitirOriginal }] = await Promise.all([import('../../simulador/dados.ts'), import('../../simulador/boletos.ts')]);
      const boleto = acharBoleto(req.params.id, new Set());
      const pdf = boleto && await armazem().ler(await emitirOriginal(armazem(), boleto));
      if (!pdf) throw new ErroPedido(404, 'Boleto não encontrado.');
      return enviarBoleto(r, pdf, `${boleto.id}.pdf`);
    });
    /** Comprovante de exemplo do boleto, em PDF ou como foto torta de celular. */
    app.get<{ Params: { id: string }; Querystring: { foto?: string } }>('/api/demo/comprovantes/:id', async (req, r) => {
      const [{ acharBoleto }, { desenharComprovante, pagoHoje }] = await Promise.all([import('../../simulador/dados.ts'), import('../../simulador/comprovante.ts')]);
      const boleto = acharBoleto(req.params.id, new Set());
      if (!boleto) throw new ErroPedido(404, 'Boleto não encontrado.');
      const pdf = desenharComprovante(pagoHoje(boleto));
      return req.query.foto ? r.type('image/jpeg').send(await fotografar(pdf)) : enviarBoleto(r, pdf, `comprovante-${boleto.id}.pdf`);
    });
  }
  app.post<PorId>('/api/demo/canais/:canal', { bodyLimit: MAIOR_CORPO }, async (req, r) => {
    limite(req);
    const c = await simulavel(req.params.canal);
    const m = z.object({ id: z.uuid(), contato: z.string().trim().min(3).max(120), nome: z.string().max(80).optional(), texto: z.string().max(4000).default(''), anexo: Arquivo.optional(), avulso: z.enum(['figurinha', 'outro']).optional() }).parse(req.body);
    const arquivo = m.anexo && conferirArquivo(m.anexo);
    await receberDoCanal(s, c.id, { contato: m.contato, nome: m.nome, idExterno: m.id, texto: m.texto, avulso: m.avulso, midia: arquivo && { ...arquivo, classe: classeDe(arquivo.tipo) } });
    return r.code(202).send({ ok: true });
  });
}
