import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Servicos } from '../conversa/conversa.ts';
import { abrirInterno, abrirPublico, indiceInterno, indicePublico } from '../documentacao.ts';
import { listarNotificacoes, marcarLidas } from '../notificacoes.ts';
import { listarRegistros, type RotaDoSistema } from '../registro.ts';
import { exigir } from './sessao.ts';

const Dia = z.iso.date();
const Doc = z.object({ id: z.string().max(40) });

/** Notificações, registro de ações e documentação. */
export function rotasSistema(app: FastifyInstance, s: Servicos, rotas: RotaDoSistema[]): void {
  const b = s.banco;
  app.get('/api/notificacoes', async (req) => {
    const eu = await exigir(b, req, 'notificacoes.ver');
    // a marca de leitura usa esta hora, a do banco: o que chegar depois dela continua como não lido
    const agora = (await b.query(`SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS agora`)).rows[0].agora;
    return { agora, notificacoes: await listarNotificacoes(b, eu.id) };
  });
  app.post('/api/notificacoes/lidas', async (req) => {
    const eu = await exigir(b, req, 'notificacoes.ver');
    await marcarLidas(b, eu.id, z.object({ ate: z.iso.datetime() }).parse(req.body).ate);
    return { ok: true };
  });
  app.get('/api/registros', async (req) => {
    await exigir(b, req, 'registros.ver');
    return listarRegistros(b, z.object({ de: Dia, ate: Dia, quem: z.enum(['equipe', 'associado', 'sistema', 'desconhecido']).optional() }).parse(req.query));
  });

  app.get('/api/documentacao', indicePublico);
  app.get('/api/documentacao/:id', (req) => abrirPublico(Doc.parse(req.params).id));
  app.get('/api/admin/documentacao', async (req) => { await exigir(b, req, 'documentacao.interna'); return indiceInterno(); });
  app.get('/api/admin/documentacao/:id', async (req) => { await exigir(b, req, 'documentacao.interna'); return abrirInterno(Doc.parse(req.params).id, rotas); });
}
