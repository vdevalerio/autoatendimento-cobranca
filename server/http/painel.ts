import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Servicos } from '../conversa/conversa.ts';
import * as painel from '../conversa/painel.ts';
import { MAIOR_CORPO } from '../dominio/midia.ts';
import { Arquivo, conferirArquivo } from './arquivo.ts';
import { exigir } from './sessao.ts';

const Id = z.object({ id: z.uuid() });
const Concluidos = z.object({
  busca: z.string().trim().max(120).default(''), canal: z.string().max(40).default(''), motivo: z.string().max(40).default(''),
  motivosDaBusca: z.string().max(600).default('').transform((x) => x.split(',').filter(Boolean)),
  ordem: z.enum(['recentes', 'antigos', 'nome']).default('recentes'), pagina: z.coerce.number().int().min(1).max(100_000).default(1),
});

export function rotasPainel(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  app.get('/api/painel/conversas', async (req) => { await exigir(b, req, 'conversas.ver'); return { conversas: await painel.listar(b) }; });
  app.get('/api/painel/concluidos', async (req) => { await exigir(b, req, 'conversas.ver'); return painel.concluidos(b, Concluidos.parse(req.query)); });
  app.get('/api/painel/conversas/:id', async (req) => { await exigir(b, req, 'conversas.ver'); return painel.detalhe(b, Id.parse(req.params).id); });
  app.get('/api/painel/conversas/:id/debitos', async (req) => { await exigir(b, req, 'conversas.ver'); return painel.debitos(s, Id.parse(req.params).id); });

  app.post('/api/painel/conversas', async (req, r) => {
    const eu = await exigir(b, req, 'conversas.atender');
    const d = z.object({ nome: z.string().trim().min(2).max(120), texto: z.string().trim().min(1).max(2000) }).parse(req.body);
    return r.code(201).send({ id: await painel.abrirChamado(b, eu, d) });
  });

  app.post('/api/painel/conversas/:id/mensagens', { bodyLimit: MAIOR_CORPO, onRequest: async (req) => { await exigir(b, req, 'conversas.atender'); } }, async (req) => {
    const eu = await exigir(b, req, 'conversas.atender');
    const m = z.object({ texto: z.string().trim().max(2000).default(''), anexo: Arquivo.optional() }).refine((x) => x.texto || x.anexo).parse(req.body);
    await painel.responder(b, Id.parse(req.params).id, eu, m.texto, m.anexo && conferirArquivo(m.anexo));
    return { ok: true };
  });

  const acao = (nome: string, f: (id: string, quem: painel.Quem, corpo: unknown) => Promise<void>) =>
    app.post(`/api/painel/conversas/:id/${nome}`, async (req) => {
      const eu = await exigir(b, req, 'conversas.atender');
      await f(Id.parse(req.params).id, eu, req.body);
      return { ok: true };
    });
  acao('assumir', (id, a) => painel.assumir(b, id, a));
  acao('devolver', (id, a) => painel.devolver(b, id, a));
  acao('encerrar', (id, a) => painel.finalizar(b, id, a));
  acao('acordo', (id, a, corpo) => {
    const d = z.object({ propostaId: z.uuid(), acordoId: z.string().trim().min(1).max(40).nullable() }).parse(corpo);
    return painel.resolverAcordo(b, id, a, d.propostaId, d.acordoId);
  });
}
