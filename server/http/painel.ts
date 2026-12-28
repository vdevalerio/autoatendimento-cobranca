import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Servicos } from '../conversa/conversa.ts';
import * as painel from '../conversa/painel.ts';
import { sessao } from './sessao.ts';

const Id = z.object({ id: z.uuid() });

export function rotasPainel(app: FastifyInstance, s: Servicos): void {
  const b = s.banco;
  app.get('/api/painel/conversas', async (req) => { const { nome } = sessao(req, 'atendente'); return { eu: nome, conversas: await painel.listar(b) }; });
  app.get('/api/painel/conversas/:id', async (req) => { sessao(req, 'atendente'); return painel.detalhe(b, Id.parse(req.params).id); });
  app.get('/api/painel/conversas/:id/debitos', async (req) => { sessao(req, 'atendente'); return painel.debitos(s, Id.parse(req.params).id); });

  const acao = (nome: string, f: (id: string, atendente: string, corpo: unknown) => Promise<void>) =>
    app.post(`/api/painel/conversas/:id/${nome}`, async (req) => {
      const { nome: atendente } = sessao(req, 'atendente');
      await f(Id.parse(req.params).id, atendente, req.body);
      return { ok: true };
    });
  acao('assumir', (id, a) => painel.assumir(b, id, a));
  acao('mensagens', (id, a, corpo) => painel.responder(b, id, a, z.object({ texto: z.string().trim().min(1).max(2000) }).parse(corpo).texto));
  acao('devolver', (id, a) => painel.devolver(b, id, a));
  acao('encerrar', (id, a) => painel.finalizar(b, id, a));
  acao('acordo', (id, a, corpo) => {
    const d = z.object({ propostaId: z.uuid(), acordoId: z.string().trim().min(1).max(40).nullable() }).parse(corpo);
    return painel.resolverAcordo(b, id, a, d.propostaId, d.acordoId);
  });
}
