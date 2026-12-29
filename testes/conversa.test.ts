import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { config } from '../server/config.ts';
import { ate, Cliente, subir } from './apoio.ts';

const JOANA = '987.654.321-00', MARCOS = '12345678909';
let a: Awaited<ReturnType<typeof subir>>;
beforeAll(async () => { a = await subir(); });
afterAll(() => a.derrubar());
beforeEach(async () => { a.ia.roteiro = () => ({ texto: 'Certo.' }); a.pedidos.length = 0; a.sim.acordos.length = 0; a.sim.comportamento.falhaAcordo = 'nao';
  await a.banco.query('DELETE FROM propostas'); await a.banco.query('DELETE FROM codigos'); });
const novo = () => new Cliente(a.app, a.banco).abrir();
const chamar = (nome: string, args: unknown = {}) => ({ chamadas: [{ nome, args }] });

test('sem identidade, ferramenta de dado pessoal vira pedido de CPF mesmo se o modelo insistir', async () => {
  a.ia.roteiro = () => chamar('consultar_debitos');
  const c = await novo();
  await c.mandar('quanto devo?');
  await c.esperar(/confirmar que é você/);
  expect(a.pedidos[0]!.ferramentas.map((f) => f.nome)).toEqual(['solicitar_identificacao', 'transferir_para_atendente']);
});

test('CPF e código nunca são gravados nem chegam ao modelo; depois do código o pedido original é atendido', async () => {
  a.ia.roteiro = (p) => (p.ferramentas.length > 2 ? chamar('consultar_debitos') : chamar('solicitar_identificacao'));
  const c = await novo();
  await c.mandar('quanto eu devo?');
  await c.esperar(/Me diga o CPF/);
  await c.identificar(JOANA);
  await c.esperar(/3 boletos em aberto/);
  const codigo = await c.codigo();
  const tudo = JSON.stringify([a.pedidos, (await a.banco.query('SELECT texto, cartao FROM mensagens WHERE conversa_id=$1', [c.id])).rows]);
  for (const segredo of ['98765432100', '987.654.321-00', codigo]) expect(tudo).not.toContain(segredo);
});

test('quem entra só com CPF e código, sem pedir nada, não gasta modelo nem vai para a fila', async () => {
  const c = await novo();
  await c.identificar(JOANA);
  await c.esperar(/O que você precisa hoje/);
  expect((await a.banco.query('SELECT status, processar_em FROM conversas WHERE id=$1', [c.id])).rows[0]).toEqual({ status: 'bot', processar_em: null });
  expect(a.pedidos).toHaveLength(0);
});

test('CPF que existe e que não existe recebem a mesma resposta', async () => {
  const [x, y] = [await novo(), await novo()];
  await x.mandar(MARCOS); await y.mandar('529.982.247-25');
  expect(await x.falas()).toEqual(await y.falas());
  await x.mandar('000000'); await y.mandar('000000');
  expect(await x.falas()).toEqual(await y.falas());
});

test('código errado cinco vezes encerra o código; o certo não vale mais', async () => {
  const c = await novo();
  await c.mandar(MARCOS);
  const certo = await c.codigo();
  const errado = certo === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await c.mandar(errado);
  await c.mandar(certo);
  await new Promise((r) => setTimeout(r, 400));
  expect((await c.ver()).primeiroNome).toBeNull();
});

test('código de uma conversa não serve em outra', async () => {
  const [x, y] = [await novo(), await novo()];
  await x.mandar(MARCOS); await y.mandar(MARCOS);
  await y.mandar(await x.codigo());
  expect((await y.ver()).primeiroNome).toBeNull();
});

test('uma conversa não lê a outra', async () => {
  const [x, y] = [await novo(), await novo()];
  const [, token] = decodeURIComponent(y.cookie).split('.');
  const r = await a.app.inject({ url: '/api/conversa', headers: { cookie: `conversa=${x.id}.${token}` } });
  expect(r.statusCode).toBe(401);
});

test('mensagem reenviada pelo app conta uma vez', async () => {
  const c = await novo();
  const id = randomUUID();
  const rs = await Promise.all([c.mandar('oi, preciso de ajuda', id), c.mandar('oi, preciso de ajuda', id), c.mandar('oi, preciso de ajuda', id)]);
  expect(rs.map((r) => r.json().duplicada).sort()).toEqual([false, true, true]);
  await c.esperar(/Certo/);
  expect(a.pedidos).toHaveLength(1);
});

test('quatro mensagens seguidas geram uma resposta só', async () => {
  const c = await novo();
  for (const t of ['oi', 'bom dia', 'queria ver meu boleto', 'o desse mês']) await c.mandar(t);
  await c.esperar(/Certo/);
  await new Promise((r) => setTimeout(r, 400));
  expect(a.pedidos).toHaveLength(1);
  expect(await c.falas()).toHaveLength(1);
});

test('quem não para de escrever é respondido no teto da espera', async () => {
  const antes = { esperaRajadaMs: config.esperaRajadaMs, esperaMaximaMs: config.esperaMaximaMs };
  Object.assign(config, { esperaRajadaMs: 1500, esperaMaximaMs: 2000 });
  try {
    const c = await novo();
    const inicio = Date.now();
    for (const t of ['queria saber', 'uma coisa', 'do rateio', 'e do guincho']) { await c.mandar(t); await new Promise((r) => setTimeout(r, 450)); }
    await c.esperar(/Certo/);
    expect(Date.now() - inicio).toBeLessThan(2900); // sem o teto, só depois de 1,5 s da última: 2,85 s mais o turno
    expect(await c.falas()).toHaveLength(1);
  } finally { Object.assign(config, antes); }
});

test('pedido inteiro é respondido na espera curta, e o que vem picado, na longa', async () => {
  const antes = { esperaRajadaMs: config.esperaRajadaMs, esperaCurtaMs: config.esperaCurtaMs };
  Object.assign(config, { esperaRajadaMs: 1500, esperaCurtaMs: 100 });
  try {
    const demora = async (...textos: string[]) => {
      const c = await novo();
      const inicio = Date.now();
      for (const t of textos) await c.mandar(t);
      await c.esperar(/Certo/);
      expect(await c.falas()).toHaveLength(1);
      return Date.now() - inicio;
    };
    expect(await demora('quanto eu devo?')).toBeLessThan(1200);
    expect(await demora('quero parcelar')).toBeGreaterThan(1400);
    expect(await demora('oi', 'quanto eu devo?')).toBeGreaterThan(1400);
    expect(await demora('quanto eu devo?', 'do carro')).toBeGreaterThan(1400); // o complemento que chega a tempo reabre a espera
  } finally { Object.assign(config, antes); }
}, 20_000);

test('mensagem que chega enquanto o modelo pensa refaz o turno em vez de responder pela metade', async () => {
  a.ia.roteiro = async () => { await new Promise((r) => setTimeout(r, 400)); return { texto: `Resposta ${a.pedidos.length}` }; };
  const c = await novo();
  await c.mandar('quero saber uma coisa');
  await ate(async () => a.pedidos.length === 1);
  await c.mandar('na verdade é outra');
  await c.esperar(/Resposta 2/);
  expect(await c.falas()).toEqual(['Resposta 2']);
});

async function comProposta(vezes = 4) {
  a.ia.roteiro = (p) => (p.ferramentas.length > 2 ? chamar('simular_parcelamento', { vezes }) : chamar('solicitar_identificacao'));
  const c = await novo();
  await c.mandar('quero parcelar');
  await c.identificar(JOANA);
  const id = await ate(async () => (await c.ver()).propostas.find((p: { estado: string }) => p.estado === 'aberta')?.id as string);
  return { c, id, confirmar: () => a.app.inject({ method: 'POST', url: `/api/conversa/propostas/${id}/confirmar`, headers: { cookie: c.cookie } }) };
}

test('6 vezes é recusado com as opções da regra atual', async () => {
  a.ia.roteiro = (p) => (p.ferramentas.length > 2 ? chamar('simular_parcelamento', { vezes: 6 }) : chamar('solicitar_identificacao'));
  const c = await novo();
  await c.mandar('quero em 6x'); await c.identificar(JOANA);
  await c.esperar(/até 4 vezes/);
  expect((await c.ver()).propostas).toEqual([]);
});

test('clique triplo e CONFIRMO juntos registram um acordo só', async () => {
  const { c, confirmar } = await comProposta();
  await Promise.all([confirmar(), confirmar(), confirmar(), c.mandar('CONFIRMO')]);
  await c.esperar(/Acordo AC-\d+ registrado/);
  expect(a.sim.acordos).toHaveLength(1);
});

test('ERP registra mas responde 500: não repete, avisa e passa para humano', async () => {
  a.sim.comportamento.falhaAcordo = 'depois';
  const { c, confirmar } = await comProposta();
  await confirmar();
  await c.esperar(/não tenho certeza/);
  expect(a.sim.acordos).toHaveLength(1);
  const v = await c.ver();
  expect(v.status).toBe('fila');
  await confirmar();
  await new Promise((r) => setTimeout(r, 200));
  expect(a.sim.acordos).toHaveLength(1);
});

test('acordo registrado vai para um atendente mandar o boleto da entrada', async () => {
  const { c, confirmar } = await comProposta();
  await confirmar();
  await c.esperar(/Passei sua conversa/);
  const [x] = (await a.banco.query('SELECT status, motivo, resumo FROM conversas WHERE id=$1', [c.id])).rows, [p] = (await c.ver()).propostas;
  expect(p.estado).toBe('registrada');
  expect(x).toMatchObject({ status: 'fila', motivo: 'acordo_entrada' });
  expect(x.resumo).toMatch(/Acordo AC-\d+ .*boleto da entrada de R\$\s177,18, com vencimento em \d{2}\/\d{2}\/\d{4}/);
  expect((await c.falas()).join()).toMatch(/atendente vai mandar o boleto da entrada/);
});

test('não dá para encerrar enquanto o acordo é registrado: ninguém mandaria a entrada', async () => {
  const { c, confirmar } = await comProposta();
  const erp = a.servicos.consulta.erp, original = erp.registrarAcordo.bind(erp);
  let soltar = () => {};
  const preso = new Promise<void>((r) => { soltar = r; });
  erp.registrarAcordo = async (...p) => { await preso; return original(...p); };
  const encerrar = () => a.app.inject({ method: 'POST', url: '/api/conversa/encerrar', headers: { cookie: c.cookie } });
  try {
    await confirmar(); await c.esperar(/Estou registrando o acordo/);
    expect((await encerrar()).statusCode).toBe(409);
  } finally { soltar(); erp.registrarAcordo = original; }
  await c.esperar(/Passei sua conversa/);
  expect((await encerrar()).statusCode).toBe(200);
});

test('segundo acordo é barrado enquanto o primeiro está em andamento', async () => {
  const { c, confirmar } = await comProposta();
  await confirmar(); await c.esperar(/registrado/);
  const outra = await novo();
  await outra.mandar('parcelar'); await outra.identificar(JOANA);
  await outra.esperar(/já tem um acordo em andamento/);
});

test('texto inventado pelo modelo é barrado e vai para humano', async () => {
  a.ia.roteiro = () => ({ texto: 'Seu desconto de 50% foi aprovado, fica R$ 12,00.' });
  const c = await novo();
  await c.mandar('me dá um desconto aí');
  await c.esperar(/Passei sua conversa/);
  expect((await c.ver()).status).toBe('fila');
  expect(JSON.stringify(await c.falas())).not.toContain('12,00');
});

test('com a IA fora do ar o pedido comum ainda é resolvido', async () => {
  a.ia.roteiro = () => { throw new Error('503'); };
  const c = await novo();
  await c.mandar('quero a segunda via do boleto');
  await c.identificar(MARCOS);
  await c.esperar(/Aqui está a 2ª via/);
});

test('comprovante anexado não dá baixa', async () => {
  a.ia.roteiro = () => ({ texto: 'O comprovante não dá baixa: quem confirma é o banco.', ...chamar('transferir_para_atendente', { motivo: 'comprovante', resumo: 'Enviou comprovante.' }) });
  const c = await novo();
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]).toString('base64');
  expect((await c.mandar('paguei, dá baixa', randomUUID(), { tipo: 'image/png', base64: png })).statusCode).toBe(202);
  expect((await c.mandar('', randomUUID(), { tipo: 'image/png', base64: Buffer.from('<script>').toString('base64') })).statusCode).toBe(415);
  await c.esperar(/Passei sua conversa/);
  expect(a.sim.chamadas.some((x) => x.rota.endsWith('/baixa'))).toBe(false);
});
