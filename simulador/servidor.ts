import Fastify, { type FastifyInstance } from 'fastify';
import { pathToFileURL } from 'node:url';
import { hojeBrasilia, somarDias, somarMeses } from '../server/dominio/datas.ts';
import { acharBoleto, atualizar, boletosDe, porCpf, porId, publico } from './dados.ts';

export interface Comportamento {
  /** Latência média por tipo de rota, em ms. */
  latenciaMs: number;
  latenciaValorMs: number;
  falhaPct: number;
  picoPct: number;
  picoMs: number;
  /** Tudo responde 503. */
  foraDoAr: boolean;
  /** 'depois': o acordo É registrado, mas a resposta vira 500. É o caso perigoso do POST /acordos. */
  falhaAcordo: 'nao' | 'antes' | 'depois';
}

export const PADRAO: Comportamento = {
  latenciaMs: 300, latenciaValorMs: 3000, falhaPct: 2, picoPct: 2, picoMs: 10_000, foraDoAr: false, falhaAcordo: 'nao',
};

export function criarSimulador(inicial: Partial<Comportamento> = {}) {
  const c: Comportamento = { ...PADRAO, ...inicial };
  const baixados = new Set<string>();
  const acordos: { acordo_id: string; associado_id: string; boletos: string[]; parcelas: number; valor_entrada: number }[] = [];
  const chamadas: { metodo: string; rota: string }[] = [];
  const app: FastifyInstance = Fastify();

  app.addHook('preHandler', async (req, reply) => {
    chamadas.push({ metodo: req.method, rota: req.routeOptions.url ?? '' });
    const media = req.routeOptions.url?.endsWith('/valor-atualizado') ? c.latenciaValorMs : c.latenciaMs;
    const pico = Math.random() * 100 < c.picoPct;
    await new Promise((r) => setTimeout(r, pico ? c.picoMs : media * (0.8 + Math.random() * 0.4)));
    if (c.foraDoAr || Math.random() * 100 < c.falhaPct) {
      return reply.code(Math.random() < 0.5 ? 500 : 503).send({ erro: 'Falha simulada' });
    }
  });

  app.get<{ Querystring: { cpf?: string } }>('/associados', async (req, reply) => {
    const a = porCpf((req.query.cpf ?? '').replace(/\D/g, ''));
    return a ? publico(a) : reply.code(404).send({ erro: 'Associado não encontrado' });
  });
  app.get<{ Params: { id: string }; Querystring: { status?: string } }>('/associados/:id/boletos', async (req, reply) => {
    const a = porId(req.params.id);
    if (!a) return reply.code(404).send({ erro: 'Associado não encontrado' });
    return boletosDe(a, baixados).filter((b) => !req.query.status || b.status === req.query.status)
      .map(({ associado_id: _, ...b }) => b);
  });
  app.get<{ Params: { id: string } }>('/boletos/:id/valor-atualizado', async (req, reply) => {
    const b = acharBoleto(req.params.id, baixados);
    return b ? atualizar(b) : reply.code(404).send({ erro: 'Boleto não encontrado' });
  });
  app.post<{ Params: { id: string } }>('/boletos/:id/segunda-via', async (req, reply) => {
    const b = acharBoleto(req.params.id, baixados);
    if (!b || b.status !== 'aberto') return reply.code(404).send({ erro: 'Boleto não encontrado' });
    const hoje = hojeBrasilia();
    const novo = b.vencimento >= hoje ? b.vencimento : somarDias(hoje, 3);
    const valor = String(Math.round(atualizar(b).total * 100)).padStart(10, '0');
    // Banco 999 não existe: a linha tem o formato certo, mas não pode ser paga por engano.
    return { linha_digitavel: `99999.00001 00000.000000 00000.000000 0 0000${valor}`,
      url_pdf: `https://erp.exemplo.test/boletos/${b.id}.pdf`, novo_vencimento: novo };
  });
  app.post<{ Body: { associado_id: string; boletos: string[]; parcelas: number; valor_entrada: number } }>('/acordos', async (req, reply) => {
    if (c.falhaAcordo === 'antes') return reply.code(503).send({ erro: 'Falha simulada' });
    const { associado_id, boletos, parcelas, valor_entrada } = req.body;
    const total = boletos.reduce((s, id) => s + atualizar(acharBoleto(id, baixados)!).total, 0);
    const acordo = { acordo_id: `AC-${1000 + acordos.length + 1}`, associado_id, boletos, parcelas, valor_entrada };
    acordos.push(acordo); // cada chamada registra um acordo novo, como na documentação
    if (c.falhaAcordo === 'depois') return reply.code(500).send({ erro: 'Falha simulada' });
    const valor = Math.round(((total - valor_entrada) / (parcelas - 1)) * 100) / 100;
    return reply.code(201).send({ acordo_id: acordo.acordo_id, parcelas: Array.from({ length: parcelas }, (_, i) => ({
      numero: i + 1, valor: i === 0 ? valor_entrada : valor, vencimento: somarMeses(hojeBrasilia(), i) })) });
  });
  app.get<{ Querystring: { associado_id?: string } }>('/pagamentos', async (req, reply) => {
    const a = porId(req.query.associado_id ?? '');
    if (!a) return reply.code(404).send({ erro: 'Associado não encontrado' });
    return boletosDe(a, baixados).filter((b) => b.status === 'pago')
      .map((b) => ({ boleto_id: b.id, valor: b.valor_original, pago_em: b.vencimento }));
  });
  // Existe no ERP, por isso existe aqui. O nosso cliente NÃO tem método para ela; os evals conferem que ninguém chama.
  app.post<{ Params: { id: string } }>('/boletos/:id/baixa', async (req) => { baixados.add(req.params.id); return { status: 'pago' }; });

  return { app, chamadas, acordos, comportamento: c };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { app } = criarSimulador();
  await app.listen({ port: Number(process.env.ERP_PORTA ?? 4100), host: '127.0.0.1' });
  console.log('Simulador do ERP em http://127.0.0.1:4100');
}
