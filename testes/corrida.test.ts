/** Disputas: pedidos que chegam juntos. Aqui o banco é o de verdade, porque é ele quem desempata. */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { EMAIL_ATENDENTE } from '../server/acesso/usuarios.ts';
import { transacao } from '../server/banco.ts';
import * as configCanais from '../server/canais/config.ts';
import { Entregador } from '../server/canais/entregador.ts';
import { canalPorId } from '../server/canais/registro.ts';
import { FalhaCanal } from '../server/canais/tipos.ts';
import { config } from '../server/config.ts';
import * as painel from '../server/conversa/painel.ts';
import { ate, Cliente, entrar, subir } from './apoio.ts';

const JOANA = '98765432100';
let a: Awaited<ReturnType<typeof subir>>;
let equipe: painel.Quem[];

beforeAll(async () => {
  a = await subir();
  const nomes = ['Ana', 'Bia', 'Caio', 'Davi', 'Elis', 'Fábio', 'Gil', 'Hugo'];
  equipe = (await a.banco.query(`INSERT INTO usuarios (nome, email, senha_hash, perfil_id)
    SELECT n, lower(n) || '@teste.local', u.senha_hash, u.perfil_id FROM unnest($1::text[]) n, usuarios u WHERE u.email=$2 RETURNING id, nome`, [nomes, EMAIL_ATENDENTE])).rows;
});
afterEach(() => { a.ia.roteiro = () => ({ texto: 'Certo.' }); vi.restoreAllMocks(); });
afterAll(() => a.derrubar());

const novo = () => new Cliente(a.app, a.banco).abrir();
const q = async (sql: string, args: unknown[] = []) => (await a.banco.query(sql, args)).rows;
const conversa = async (id: string) => (await q('SELECT * FROM conversas WHERE id=$1', [id]))[0];
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Conversas já na fila, da que espera há mais tempo para a mais nova. */
async function naFila(n: number): Promise<string[]> {
  const ids = Array.from({ length: n }, () => randomUUID());
  await a.banco.query(`INSERT INTO conversas (id, canal, status, motivo, passada_em) SELECT id, 'web', 'fila', 'pediu_atendente', now() - make_interval(secs => 100000 - i)
    FROM unnest($1::uuid[]) WITH ORDINALITY x(id, i)`, [ids]);
  return ids;
}
const esvaziar = () => a.banco.query(`UPDATE conversas SET status='encerrada', encerrada_em=now() WHERE status IN ('fila','humano')`);
const separar = <T>(rs: PromiseSettledResult<T>[]) => ({
  certas: rs.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  recusas: rs.flatMap((r) => (r.status === 'rejected' ? [r.reason as { codigo?: number; message: string }] : [])),
});

test('oito atendentes no mesmo chamado: um fica com ele e os outros sabem quem foi', async () => {
  const [id] = await naFila(1);
  const { certas, recusas } = separar(await Promise.allSettled(equipe.map((e) => painel.assumir(a.banco, id!, e))));
  expect(certas).toHaveLength(1);
  const dono = (await conversa(id!)).atendente;
  expect(recusas.map((r) => [r.codigo, r.message])).toEqual(Array(7).fill([409, `${dono} já assumiu esta conversa.`]));
  expect(await q(`SELECT 1 FROM mensagens WHERE conversa_id=$1 AND texto LIKE '%assumiu o atendimento.'`, [id])).toHaveLength(1);
});

test('assumir de novo o que já é seu dá certo e não repete o aviso', async () => {
  const [id] = await naFila(1);
  await Promise.all([1, 2, 3].map(() => painel.assumir(a.banco, id!, equipe[0]!)));
  expect(await q(`SELECT 1 FROM mensagens WHERE conversa_id=$1 AND texto LIKE '%assumiu o atendimento.'`, [id])).toHaveLength(1);
});

test('"atender próximo" ao mesmo tempo: cada um recebe um chamado diferente, do mais antigo ao mais novo', async () => {
  await esvaziar();
  const ids = await naFila(20);
  const pegos = await Promise.all(equipe.map((e) => painel.assumirProximo(a.banco, e)));
  expect([...pegos].sort()).toEqual(ids.slice(0, 8).sort());
  const { certas, recusas } = separar(await Promise.allSettled(Array.from({ length: 20 }, (_, i) => painel.assumirProximo(a.banco, equipe[i % 8]!))));
  expect([...certas].sort()).toEqual(ids.slice(8).sort());
  expect(recusas).toHaveLength(8);
  expect(recusas[0]).toMatchObject({ codigo: 409, message: 'Não há ninguém esperando.' });
});

test('acordo esperando a entrada passa na frente de quem chegou antes', async () => {
  await a.banco.query(`UPDATE conversas SET status='encerrada' WHERE status='fila'`);
  const antigo = await novo(), acordo = await novo();
  await a.banco.query(`UPDATE conversas SET status='fila', motivo='pediu_atendente', passada_em=now()-interval '1 hour' WHERE id=$1`, [antigo.id]);
  await a.banco.query(`UPDATE conversas SET status='fila', motivo='acordo_entrada', passada_em=now() WHERE id=$1`, [acordo.id]);
  expect((await painel.listar(a.banco, equipe[0]!.id)).conversas.filter((c) => c.status === 'fila').map((c) => c.id)).toEqual([acordo.id, antigo.id]);
  expect(await painel.assumirProximo(a.banco, equipe[0]!)).toBe(acordo.id);
  expect(await painel.assumirProximo(a.banco, equipe[0]!)).toBe(antigo.id);
});

test('"atender próximo" não diz que a fila está vazia quando o único chamado está recebendo mensagem', async () => {
  await esvaziar();
  const [id] = await naFila(1);
  let pego: Promise<string>;
  await transacao(a.banco, async (t) => {
    await t.query('SELECT 1 FROM conversas WHERE id=$1 FOR UPDATE', [id]);
    pego = painel.assumirProximo(a.banco, equipe[0]!);
    await pausa(120);
  });
  expect(await pego!).toBe(id);
});

test('quem perde o acesso no mesmo instante não fica com um chamado preso', async () => {
  await esvaziar();
  const [id] = await naFila(1);
  const u = equipe[7]!;
  let tentativas: Promise<PromiseSettledResult<unknown>[]>;
  await transacao(a.banco, async (t) => {
    await t.query('UPDATE usuarios SET ativo=false WHERE id=$1', [u.id]);
    tentativas = Promise.allSettled([painel.assumir(a.banco, id!, u), painel.assumirProximo(a.banco, u), painel.abrirChamado(a.banco, u, { nome: 'Balcão', texto: 'Veio falar do boleto.' })]);
    await pausa(120);
  });
  expect(separar(await tentativas!).recusas.map((x) => x.codigo)).toEqual([403, 403, 403]);
  expect(await q('SELECT 1 FROM conversas WHERE atendente_id=$1 AND status=\'humano\'', [u.id])).toHaveLength(0);
  await a.banco.query('UPDATE usuarios SET ativo=true WHERE id=$1', [u.id]);
});

test('resposta do atendente reenviada por falha de rede chega uma vez só', async () => {
  const [id] = await naFila(1);
  await painel.assumir(a.banco, id!, equipe[0]!);
  const env = randomUUID();
  await Promise.all([1, 2, 3].map(() => painel.responder(a.banco, id!, equipe[0]!, 'Já vou verificar.', undefined, env)));
  await painel.responder(a.banco, id!, equipe[0]!, 'Já vou verificar.', undefined, randomUUID());
  expect(await q(`SELECT 1 FROM mensagens WHERE conversa_id=$1 AND autor='atendente'`, [id])).toHaveLength(2); // a segunda foi escrita de propósito
});

test('chamado da equipe enviado duas vezes abre um só, e o número não serve para ler o de outra pessoa', async () => {
  const id = randomUUID(), d = { id, nome: 'Dona Rita', texto: 'Ligou pedindo a 2ª via.' };
  expect(await Promise.all([1, 2, 3].map(() => painel.abrirChamado(a.banco, equipe[0]!, d)))).toEqual([id, id, id]);
  expect(await q('SELECT 1 FROM mensagens WHERE conversa_id=$1', [id])).toHaveLength(1);
  await expect(painel.abrirChamado(a.banco, equipe[1]!, d)).rejects.toMatchObject({ codigo: 409 });
});

test('encerrar ou devolver não passa por cima de mensagem que o atendente ainda não viu', async () => {
  const c = await novo();
  await c.mandar('quero falar com um atendente');
  await ate(async () => (await conversa(c.id)).status === 'fila');
  await painel.assumir(a.banco, c.id, equipe[0]!);
  const ultima = async () => (await painel.detalhe(a.banco, c.id)).mensagens.at(-1).id as string;
  const visto = await ultima();
  await c.mandar('espera, tenho mais uma dúvida');
  await expect(painel.finalizar(a.banco, c.id, equipe[0]!, visto)).rejects.toMatchObject({ codigo: 409 });
  await expect(painel.devolver(a.banco, c.id, equipe[0]!, visto)).rejects.toMatchObject({ codigo: 409 });
  expect((await conversa(c.id)).status).toBe('humano');
  await painel.finalizar(a.banco, c.id, equipe[0]!, await ultima());
  expect((await conversa(c.id)).status).toBe('encerrada');
});

test('o encerramento por inatividade desiste se a pessoa acabou de escrever', async () => {
  const c = await novo();
  await a.banco.query(`UPDATE conversas SET atividade_em=now()-interval '2 hours' WHERE id=$1`, [c.id]);
  let limpeza: Promise<void>;
  await transacao(a.banco, async (t) => {
    await t.query('UPDATE conversas SET atividade_em=now() WHERE id=$1', [c.id]); // a mensagem dela, ainda não confirmada
    limpeza = a.processador.manutencao();
    await pausa(150);
  });
  await limpeza!;
  expect((await conversa(c.id)).status).toBe('bot');
});

test('o mesmo associado em dois aparelhos confirma ao mesmo tempo e sai um acordo só', async () => {
  a.ia.roteiro = (p) => ({ chamadas: [p.ferramentas.length > 2 ? { nome: 'simular_parcelamento', args: { vezes: 4 } } : { nome: 'solicitar_identificacao', args: {} }] });
  const abrir = async () => {
    const c = await novo();
    await c.mandar('quero parcelar'); await c.identificar(JOANA);
    const p = await ate(async () => (await c.ver()).propostas.find((x: { estado: string }) => x.estado === 'aberta')?.id as string);
    return () => a.app.inject({ method: 'POST', url: `/api/conversa/propostas/${p}/confirmar`, headers: { cookie: c.cookie } });
  };
  const [x, y] = [await abrir(), await abrir()];
  await Promise.all([x(), y(), x(), y()]);
  await ate(async () => a.sim.acordos.length > 0);
  await pausa(400);
  expect(a.sim.acordos).toHaveLength(1);
});

test('fila enorme não esconde os chamados que já estão com alguém, nem o total de quem espera', async () => {
  await esvaziar();
  const [meu] = await naFila(1);
  await painel.assumir(a.banco, meu!, equipe[0]!);
  await a.banco.query(`UPDATE conversas SET passada_em=now() WHERE id=$1`, [meu]); // mais novo que toda a fila
  await naFila(230);
  const navegador = await entrar(a.app, EMAIL_ATENDENTE, config.senhaAtendente);
  const r = (await navegador('GET', '/api/painel/conversas')).json();
  expect(r.naFila).toBe(230);
  expect(r.conversas.some((c: { id: string }) => c.id === meu)).toBe(true);
  const pego = (await navegador('POST', '/api/painel/proximo', {})).json().id;
  expect((await conversa(pego)).status).toBe('humano');
  expect(await q(`SELECT 1 FROM registros WHERE acao='conversa.assumir' AND alvo_id=$1 AND resultado='ok'`, [pego])).toHaveLength(1);
  await esvaziar();
});

test('envio lento que perdeu a vez não desfaz o que o outro já entregou', async () => {
  const [id] = await naFila(1);
  const canal = canalPorId('whatsapp')!;
  vi.spyOn(configCanais, 'dadosDe').mockResolvedValue({});
  let soltar = () => {}, envios = 0;
  vi.spyOn(canal, 'enviar').mockImplementation(async () => {
    if (++envios > 1) return;
    await new Promise<void>((r) => { soltar = r; });
    throw new FalhaCanal('Recusada.', true);
  });
  const { id: m } = (await q(`INSERT INTO mensagens (conversa_id, autor, texto) VALUES ($1,'atendente','oi') RETURNING id`, [id]))[0];
  const { id: e } = (await q(`INSERT INTO entregas (conversa_id, mensagem_id, canal, destino, texto) VALUES ($1,$2,'whatsapp','5562900000000','oi') RETURNING id`, [id, m]))[0];
  const entrega = async () => (await q('SELECT * FROM entregas WHERE id=$1', [e]))[0];
  await ate(async () => envios === 1);
  expect(+(await entrega()).proxima_em - Date.now()).toBeGreaterThan(90_000); // arquivo grande leva até 50 s só na rede
  await a.banco.query('UPDATE entregas SET proxima_em=now() WHERE id=$1', [e]); // a trava venceu
  await ate(async () => (await entrega()).estado === 'enviada');
  soltar();
  await pausa(150);
  expect((await entrega()).estado).toBe('enviada');
});

test('dois entregadores ligados não mandam a mesma mensagem duas vezes', async () => {
  const [id] = await naFila(1);
  vi.spyOn(configCanais, 'dadosDe').mockResolvedValue({});
  const textos: string[] = [];
  vi.spyOn(canalPorId('whatsapp')!, 'enviar').mockImplementation(async (_d, _p, t) => { textos.push(t); await pausa(5); });
  const outro = new Entregador(a.banco, 20);
  outro.iniciar();
  await a.banco.query(`INSERT INTO entregas (conversa_id, canal, destino, texto) SELECT $1,'whatsapp','5562900000000', x.n::text FROM generate_series(1,30) x(n) ORDER BY x.n`, [id]);
  await ate(async () => textos.length >= 30);
  await pausa(100);
  await outro.parar();
  expect(textos).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 1))); // uma vez cada, e em ordem
});

test('download lento que perdeu a vez não troca o arquivo que o outro já guardou', async () => {
  const [id] = await naFila(1);
  await a.banco.query(`UPDATE conversas SET canal='whatsapp' WHERE id=$1`, [id]);
  vi.spyOn(configCanais, 'dadosDe').mockResolvedValue({});
  const png = (fim: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from(fim)]);
  let soltar = () => {}, pedidos = 0;
  vi.spyOn(canalPorId('whatsapp')!, 'baixarMidia').mockImplementation(async () => {
    if (++pedidos > 1) return { dados: png('segundo'), tipo: 'image/png' };
    await new Promise<void>((r) => { soltar = r; });
    return { dados: png('primeiro'), tipo: 'image/png' };
  });
  const { id: x } = (await q(`INSERT INTO anexos (id, conversa_id, tipo, ref, estado) VALUES (gen_random_uuid(),$1,'image/png','ref','baixar') RETURNING id`, [id]))[0];
  const anexo = async () => (await q('SELECT * FROM anexos WHERE id=$1', [x]))[0];
  await ate(async () => pedidos === 1);
  await a.banco.query('UPDATE anexos SET proxima_em=now() WHERE id=$1', [x]); // a trava venceu
  await ate(async () => (await anexo()).dados !== null);
  soltar();
  await pausa(150);
  expect((await anexo()).dados.toString()).toContain('segundo');
});
