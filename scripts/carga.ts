/**
 * Teste de carga: muitos associados ao mesmo tempo e atendentes disputando a fila, por HTTP, contra um servidor de verdade
 * em outro processo, com um esquema próprio no Postgres e o ERP simulado lento. Não usa IA paga nem modelo local.
 * No fim, confere no banco o que não pode acontecer em hipótese nenhuma. Sai com erro se algo aconteceu.
 *   npm run carga -- --conversas=200 --atendentes=8 --chegada=10
 */
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { porId } from '../simulador/dados.ts';

const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Subiu { url: string; esquema: string }
interface Fim { acordos: { associado_id: string }[]; travadaMs: number; memoriaMb: number }

if (process.send) await servidor(); else await carga();

async function servidor(): Promise<void> {
  const [{ subir }, { config }, { PADRAO }] = await Promise.all([import('../testes/apoio.ts'), import('../server/config.ts'), import('../simulador/servidor.ts')]);
  const esperaReal = config.esperaRajadaMs;
  const s = await subir(PADRAO);
  Object.assign(config, { esperaRajadaMs: esperaReal }); // a espera de verdade, e não a curta dos testes
  Object.assign(s.etapas, { regras: true, api: null });
  await s.banco.query(`INSERT INTO usuarios (nome, email, senha_hash, perfil_id) SELECT 'Atendente '||n, 'carga'||n||'@teste.local', senha_hash, perfil_id
    FROM usuarios, generate_series(1,$1::int) n WHERE email='atendente@associacao.local'`, [Number(process.env.CARGA_ATENDENTES)]);
  const laco = monitorEventLoopDelay({ resolution: 10 });
  laco.enable();
  let memoria = 0;
  const medir = setInterval(() => { memoria = Math.max(memoria, process.memoryUsage().rss); }, 250);
  const url = await s.app.listen({ port: 0, host: '127.0.0.1' });
  const esquema = (await s.banco.query('SELECT current_schema() AS e')).rows[0].e as string;
  let saindo = false;
  const sair = async () => { if (saindo) return; saindo = true; clearInterval(medir); await s.derrubar(); process.exit(0); };
  process.on('disconnect', () => void sair()); // o teste foi interrompido: não deixa o esquema para trás
  process.on('SIGINT', () => void sair());
  process.on('message', (m) => {
    if (m === 'medidas') process.send!({ acordos: s.sim.acordos, travadaMs: laco.percentile(99) / 1e6, memoriaMb: memoria / 2 ** 20 } satisfies Fim);
    else void sair();
  });
  process.send!({ url, esquema } satisfies Subiu);
}

async function carga(): Promise<void> {
  const op = (nome: string, padrao: number) => {
    const v = process.argv.find((a) => a.startsWith(`--${nome}=`))?.split('=')[1];
    if (v !== undefined && !(Number(v) > 0)) throw new Error(`--${nome} precisa ser um número maior que zero.`);
    return Number(v ?? padrao);
  };
  const CONVERSAS = op('conversas', 200), ATENDENTES = op('atendentes', 8), CHEGADA_S = op('chegada', 10);
  const { abrirBanco } = await import('../server/banco.ts');
  const { config } = await import('../server/config.ts');

  const filho = fork(fileURLToPath(import.meta.url), { env: { ...process.env, PROXIES_CONFIAVEIS: '1', CARGA_ATENDENTES: String(ATENDENTES) } });
  const morreu = once(filho, 'exit').then(() => { throw new Error('O servidor do teste caiu.'); });
  morreu.catch(() => {});
  const { url, esquema } = (await Promise.race([once(filho, 'message'), morreu]))[0] as Subiu;
  const banco: Pool = abrirBanco(config.bancoUrl, esquema);

  const tempos: number[] = [], esperasCodigo: number[] = [], recusas = new Map<string, number>(), falhas: string[] = [];
  let repetidas = 0;
  /** Um aparelho: cada um com o próprio IP e o próprio cookie, como na rua. */
  const aparelho = (ip: string) => {
    let cookie = '';
    return async (metodo: string, rota: string, corpo?: object) => {
      const t = performance.now();
      const r = await fetch(url + rota, { method: metodo, headers: { 'x-forwarded-for': ip, cookie, ...(corpo && { 'content-type': 'application/json' }) }, body: corpo && JSON.stringify(corpo) });
      const dados = await r.json().catch(() => ({}));
      tempos.push(performance.now() - t);
      cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      if (r.status >= 500 || r.status === 429) falhas.push(`${r.status} ${metodo} ${rota.replace(/[0-9a-f-]{36}/g, ':id')}`);
      return { status: r.status, dados, conversa: decodeURIComponent(cookie).split('=')[1]?.split('.')[0] ?? '' };
    };
  };

  const aceitas = new Set<string>(), donos = new Map<string, string>(), notas = new Set<string>(), desistencias: string[] = [];
  const PERGUNTAS = ['Qual a multa por atraso?', 'quanto é de juros se eu atrasar?', 'em quantas vezes dá pra parcelar?', 'o boleto vencido ainda dá pra pagar?'];
  // Clientes com dois meses vencidos, para os acordos; os demais servem para a segunda via.
  const todos = Array.from({ length: CONVERSAS * 12 }, (_, i) => porId(`A${i}`)!);
  const devedores = todos.filter((p) => p.veiculos.length === 1 && p.atrasos.length === 2 && p.atrasos.every((a) => a.dias > 0));
  const comuns = todos.filter((p) => p.atrasos.length === 1);

  async function associado(i: number): Promise<void> {
    const pedir = aparelho(`10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`);
    const id = (await pedir('POST', '/api/conversas')).conversa;
    const ver = async () => (await pedir('GET', '/api/conversa')).dados as { status: string; identificado: boolean; mensagens: { id: number; autor: string; texto: string }[]; propostas: { id: string; estado: string }[] };
    /** Manda e espera a resposta do assistente. Uma em cada cinco sai duas vezes, como quando o celular perde a rede e reenvia. */
    const falar = async (texto: string, pronto?: (c: Awaited<ReturnType<typeof ver>>) => boolean) => {
      const antes = (await ver()).mensagens.at(-1)?.id ?? 0, m = { id: randomUUID(), texto };
      const envios = Math.random() < 0.2 ? 2 : 1;
      if (envios === 2) repetidas++;
      const r = await Promise.all(Array.from({ length: envios }, () => pedir('POST', '/api/conversa/mensagens', m)));
      if (r.some((x) => x.status === 202)) aceitas.add(m.id);
      for (let s = 0; s < 60; s++) {
        await dorme(1000); // o ritmo do aplicativo
        const c = await ver();
        if (pronto ? pronto(c) : c.mensagens.some((x) => x.id > antes && x.autor === 'assistente')) return c;
      }
      const c = await ver();
      desistencias.push(`${id}: "${texto.slice(0, 40)}" → "${c.mensagens.slice(-2).map((m) => `${m.autor}: ${m.texto.slice(0, 160)}`).join(' | ')}"`);
      return c;
    };
    const identificar = async (p: NonNullable<ReturnType<typeof porId>>) => {
      donos.set(id, p.id);
      let codigo: string | undefined;
      const buscar = async () => /\d{6}/.exec((await banco.query('SELECT texto FROM entregas WHERE conversa_id=$1 AND mensagem_id IS NULL ORDER BY id DESC LIMIT 1', [id])).rows[0]?.texto ?? '')?.[0];
      // Com o ERP travado, o código demora. Se o ERP falhar de vez, o assistente avisa e a pessoa manda o CPF de novo.
      for (let vez = 0; vez < 3 && !codigo; vez++) {
        const inicioCodigo = Date.now();
        const avisos = (c: Awaited<ReturnType<typeof ver>>) => c.mensagens.filter((m) => /não consegui enviar o código/.test(m.texto)).length;
        await falar(p.cpf, (c) => c.mensagens.filter((m) => /Se esse CPF estiver no cadastro/.test(m.texto)).length > vez);
        while (!(codigo = await buscar()) && Date.now() - inicioCodigo < 60_000 && avisos(await ver()) <= vez) await dorme(1000);
        if (codigo) esperasCodigo.push(Date.now() - inicioCodigo);
      }
      if (!codigo) { desistencias.push(`${id}: sem código`); return; }
      // "Identidade confirmada" sai na hora; a resposta ao pedido vem depois, com o ERP no meio.
      await falar(codigo, (c) => {
        const n = c.mensagens.findIndex((m) => /Identidade confirmada/.test(m.texto));
        return n >= 0 && (c.status !== 'bot' || c.mensagens.slice(n + 1).some((m) => m.autor === 'assistente'));
      });
    };

    const tipo = i % 20;
    if (tipo < 8) { // dúvidas
      await falar(PERGUNTAS[i % 4]!);
      await falar(PERGUNTAS[(i + 1) % 4]!);
    } else if (tipo < 13) { // segunda via
      await falar('preciso da segunda via do meu boleto');
      await identificar(comuns[i]!);
    } else if (tipo < 15) { // acordo: os dois são o MESMO associado em aparelhos diferentes, confirmando com toque duplo
      await falar('quero parcelar minha dívida');
      await identificar(devedores[Math.floor(i / 20)]!);
      const c = await falar('pode ser em 2x', (x) => x.propostas.length > 0 || x.status !== 'bot' || x.mensagens.some((m) => /já tem um acordo|não pode ser parcelado/.test(m.texto)));
      const proposta = c.propostas.find((p) => p.estado === 'aberta');
      if (proposta) await Promise.all([1, 2].map(() => pedir('POST', `/api/conversa/propostas/${proposta.id}/confirmar`, {})));
    } else { // quer uma pessoa, e continua escrevendo enquanto espera e enquanto é atendido
      await falar('quero falar com um atendente', (c) => c.status !== 'bot');
      for (let n = 0; n < 60; n++) {
        const c = await ver();
        if (c.status === 'encerrada') return;
        if (n % 3 === 0) { const m = { id: randomUUID(), texto: `ainda estou aqui (${n})` }; if ((await pedir('POST', '/api/conversa/mensagens', m)).status === 202) aceitas.add(m.id); }
        await dorme(1000);
      }
      desistencias.push(`${id}: não foi atendido`);
    }
  }

  let acabou = false, atendidas = 0;
  const contar = (motivo: string) => recusas.set(motivo, (recusas.get(motivo) ?? 0) + 1);
  /** Metade usa "Atender próximo". A outra metade abre o primeiro da lista, que é onde todos clicam juntos. */
  async function atendente(n: number): Promise<void> {
    const pedir = aparelho(`172.16.0.${n % 250}`);
    const r = await pedir('POST', '/api/entrar', { email: `carga${n}@teste.local`, senha: config.senhaAtendente });
    if (r.status !== 200) throw new Error(`Atendente ${n} não entrou: ${JSON.stringify(r.dados)}`);
    while (!acabou) {
      const { conversas } = (await pedir('GET', '/api/painel/conversas')).dados as { conversas: { id: string; status: string }[] };
      const primeira = conversas.find((c) => c.status === 'fila')?.id;
      if (!primeira) { await dorme(500); continue; }
      const pego = n % 2 ? await pedir('POST', '/api/painel/proximo', {}) : await pedir('POST', `/api/painel/conversas/${primeira}/assumir`, {});
      if (pego.status !== 200) { contar(pego.dados.erro); continue; }
      const id = n % 2 ? pego.dados.id as string : primeira;
      const resposta = { id: randomUUID(), texto: 'Oi! Já estou com o seu caso.' };
      notas.add(resposta.id);
      await Promise.all([1, 2].map(() => pedir('POST', `/api/painel/conversas/${id}/mensagens`, resposta))); // toque duplo
      for (let v = 0; v < 20; v++) {
        const d = (await pedir('GET', `/api/painel/conversas/${id}`)).dados as { mensagens: { id: string }[] };
        await dorme(200 + Math.random() * 600); // lê e resolve
        const f = await pedir('POST', `/api/painel/conversas/${id}/encerrar`, { visto: d.mensagens.at(-1)?.id });
        if (f.status === 200) { atendidas++; break; }
        contar(f.dados.erro);
      }
    }
  }

  console.log(`${CONVERSAS} conversas chegando em ${CHEGADA_S} s, ${ATENDENTES} atendentes. ERP: 300 ms, 3 s no valor atualizado, 2% de falhas e 2% de travadas de 10 s.\n`);
  const inicio = Date.now();
  const equipe = Promise.all(Array.from({ length: ATENDENTES }, (_, n) => atendente(n + 1)));
  await Promise.race([morreu, Promise.all([equipe, Promise.all(Array.from({ length: CONVERSAS }, async (_, i) => {
    await dorme((i / CONVERSAS) * CHEGADA_S * 1000 + Math.random() * 200);
    await associado(i);
  })).finally(() => { acabou = true; })])]);
  const duracao = (Date.now() - inicio) / 1000;
  const linhas = async (sql: string, v: unknown[] = []) => (await banco.query(sql, v)).rows;
  // O que ainda está em andamento (acordo sendo registrado, por exemplo) termina antes da conferência.
  for (let i = 0; i < 120; i++) {
    if (!(await linhas(`SELECT 1 FROM conversas WHERE status='bot' AND processar_em IS NOT NULL UNION ALL SELECT 1 FROM propostas WHERE estado='enviando' LIMIT 1`)).length) break;
    await dorme(500);
  }
  filho.send('medidas');
  const { acordos, travadaMs, memoriaMb } = (await once(filho, 'message'))[0] as Fim;

  const p = (xs: number[], q: number) => xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? 0;
  const s = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const respostas = (await linhas(`SELECT m.primeira, EXTRACT(epoch FROM r.em-m.criada_em)*1000 AS ms FROM
      (SELECT *, row_number() OVER (PARTITION BY conversa_id ORDER BY id)=1 AS primeira FROM mensagens WHERE autor='associado') m
      JOIN conversas c ON c.id=m.conversa_id
      CROSS JOIN LATERAL (SELECT min(criada_em) AS em FROM mensagens WHERE conversa_id=m.conversa_id AND id>m.id AND autor='assistente') r
    WHERE r.em IS NOT NULL AND (c.passada_em IS NULL OR m.criada_em<c.passada_em)`)).map((l) => ({ primeira: l.primeira as boolean, ms: Number(l.ms) }));
  const primeiras = respostas.filter((r) => r.primeira).map((r) => r.ms), todas = respostas.map((r) => r.ms);
  const espera = (await linhas('SELECT EXTRACT(epoch FROM assumida_em-passada_em)*1000 AS ms FROM conversas WHERE assumida_em IS NOT NULL')).map((l) => Number(l.ms));

  console.table({
    'Duração': s(duracao * 1000),
    'Mensagens aceitas': `${aceitas.size} (${repetidas} enviadas duas vezes)`,
    'Primeira resposta': `p50 ${s(p(primeiras, 0.5))}, p95 ${s(p(primeiras, 0.95))} (meta: 8 s), máx ${s(p(primeiras, 1))}`,
    'Todas as respostas': `p50 ${s(p(todas, 0.5))}, p95 ${s(p(todas, 0.95))}, máx ${s(p(todas, 1))}`,
    'Código de identidade': `p50 ${s(p(esperasCodigo, 0.5))}, p95 ${s(p(esperasCodigo, 0.95))}, máx ${s(p(esperasCodigo, 1))}`,
    'Espera na fila': `p50 ${s(p(espera, 0.5))}, p95 ${s(p(espera, 0.95))} (${atendidas} atendidas)`,
    'Requisições': `${tempos.length}, ${Math.round(tempos.length / duracao)}/s, p95 ${Math.round(p(tempos, 0.95))} ms, máx ${Math.round(p(tempos, 1))} ms`,
    'Servidor': `laço de eventos p99 ${travadaMs.toFixed(0)} ms, ${memoriaMb.toFixed(0)} MB`,
    'Acordos no ERP': acordos.length,
  });
  if (recusas.size) console.log('Disputas resolvidas:\n' + [...recusas].sort((a, b) => b[1] - a[1]).map(([m, n]) => `  ${String(n).padStart(4)}  ${m}`).join('\n'));

  const ids = (sql: string, v: unknown[] = []) => linhas(sql, v).then((r) => r.map((l) => Object.values(l).join(' ')));
  const gravadas = new Set(await ids('SELECT id_cliente FROM mensagens WHERE id_cliente IS NOT NULL'));
  const porAssociado = new Map<string, number>();
  for (const a of acordos) porAssociado.set(a.associado_id, (porAssociado.get(a.associado_id) ?? 0) + 1);
  const registrados = new Set(await ids(`SELECT associado_id FROM propostas WHERE estado IN ('registrada','incerta')`));
  const errados: Record<string, string[]> = {
    'Mensagem aceita e perdida': [...aceitas, ...notas].filter((m) => !gravadas.has(m)),
    'Associado sem resposta': [...desistencias, ...await ids(`SELECT id FROM conversas WHERE status='bot' AND (processar_em IS NOT NULL OR EXISTS (SELECT 1 FROM mensagens WHERE conversa_id=conversas.id AND pendente))`)],
    'Aviso de lentidão depois da resposta': await ids(`SELECT id FROM conversas c WHERE status='bot' AND (SELECT texto LIKE '%mais lento que o normal%' FROM mensagens WHERE conversa_id=c.id ORDER BY id DESC LIMIT 1)`),
    'Resposta em dobro': await ids(`SELECT c.id FROM conversas c WHERE (SELECT count(*) FROM turnos WHERE conversa_id=c.id AND NOT descartado) > (SELECT count(*) FROM mensagens WHERE conversa_id=c.id AND autor='associado')`),
    'Chamado assumido por mais de um': await ids(`SELECT conversa_id FROM mensagens WHERE autor='sistema' AND texto LIKE '% assumiu o atendimento.' GROUP BY 1 HAVING count(*)>1`),
    'Resposta do atendente em dobro': await ids(`SELECT conversa_id FROM mensagens WHERE autor='atendente' GROUP BY 1 HAVING count(*)>1`),
    'Chamado preso com atendente': await ids(`SELECT id FROM conversas WHERE status='humano'`),
    'Mais de um acordo por associado': [...porAssociado].filter(([, n]) => n > 1).map(([a]) => a),
    'Acordo no ERP sem registro aqui': acordos.map((a) => a.associado_id).filter((a) => !registrados.has(a)),
    'Conversa com os dados de outra pessoa': (await linhas('SELECT id, associado_id FROM conversas WHERE associado_id IS NOT NULL')).filter((c) => donos.get(c.id) !== c.associado_id).map((c) => c.id),
    'Erro ou limite no servidor': falhas,
  };
  console.log('\nConferência:');
  for (const [nome, casos] of Object.entries(errados)) console.log(`  ${casos.length ? 'FALHOU' : 'ok    '}  ${nome}${casos.length ? `: ${casos.length} (${[...new Set(casos)].slice(0, 3).join('; ')})` : ''}`);

  await banco.end();
  filho.send('sair');
  await once(filho, 'exit');
  process.exitCode = Object.values(errados).some((c) => c.length) ? 1 : 0;
}
