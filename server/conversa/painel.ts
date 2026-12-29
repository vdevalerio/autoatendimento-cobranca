import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { transacao, type Banco, type Executor } from '../banco.ts';
import { verBoletos } from '../agente/situacao.ts';
import { hojeBrasilia } from '../dominio/datas.ts';
import { canalPorId, nomeDoCanal } from '../canais/registro.ts';
import { classeDe, NOME_DA_CLASSE } from '../dominio/midia.ts';
import { ANEXO_DA_MENSAGEM, dizer, encerrar, ErroPedido, lerConversa, type Servicos } from './conversa.ts';

const COMUNICADO = readFileSync(new URL('../../conhecimento/originais/C5-comunicado-14-INTERNO.md', import.meta.url), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('<!--') && !l.startsWith('#')).join(' ');

/** O nome é o que o associado vê; quem vale para conferir o dono é o id. */
export interface Quem { id: string; nome: string }

const POR_GRUPO = 200;
/** Fila e atendimentos têm limites separados: uma fila enorme não esconde de ninguém os chamados que já são seus. */
/** A entrada do acordo vence no dia: sem o boleto, o acordo cai. Os outros seguem a ordem de chegada. */
const PRIMEIRO = `(motivo IS NOT DISTINCT FROM 'acordo_entrada') DESC`;

export async function listar(b: Banco, euId: string) {
  const colunas = `SELECT c.id, c.canal, c.status, COALESCE(c.associado_nome, c.contato_nome) AS nome, c.motivo, c.atendente, c.atendente_id AS "atendenteId", c.passada_em AS "passadaEm",
      m.texto AS ultima, m.autor AS "ultimoAutor", m.criada_em AS "ultimaEm"
    FROM conversas c LEFT JOIN LATERAL (SELECT texto, autor, criada_em FROM mensagens WHERE conversa_id=c.id AND autor<>'sistema' ORDER BY id DESC LIMIT 1) m ON true`;
  const [fila, comGente, total] = await Promise.all([
    b.query(`${colunas} WHERE c.status='fila' ORDER BY ${PRIMEIRO}, c.passada_em, c.id LIMIT ${POR_GRUPO}`),
    b.query(`${colunas} WHERE c.status='humano' ORDER BY (c.atendente_id=$1) DESC, c.passada_em, c.id LIMIT ${POR_GRUPO}`, [euId]),
    b.query(`SELECT count(*)::int AS n FROM conversas WHERE status='fila'`),
  ]);
  return { naFila: total.rows[0].n as number, conversas: [...fila.rows, ...comGente.rows].map((c) => ({ ...c, canalNome: nomeDoCanal(c.canal) })) };
}

export const POR_PAGINA = 25;
export interface FiltroConcluidos { busca: string; motivosDaBusca: string[]; canal: string; motivo: string; ordem: 'recentes' | 'antigos' | 'nome'; pagina: number }
const ORDEM = { recentes: 'c.encerrada_em DESC, c.id', antigos: 'c.encerrada_em, c.id DESC', nome: 'lower(COALESCE(c.associado_nome, c.contato_nome)) NULLS LAST, c.encerrada_em DESC, c.id' };
const SEM_ACENTO = (x: string) => `translate(lower(${x}), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;

/** O histórico só cresce, então busca, filtro e página são do banco. Traz o que passou por gente; o que o assistente resolveu sozinho não é chamado. */
export async function concluidos(b: Banco, f: FiltroConcluidos) {
  const base = `c.status='encerrada' AND c.passada_em IS NOT NULL`;
  const filtro = `${base} AND ($1='' OR c.canal=$1) AND ($2='' OR c.motivo=$2)
    AND ($3='' OR c.motivo=ANY($4) OR strpos(${SEM_ACENTO(`COALESCE(c.associado_nome, c.contato_nome, 'não identificado')`)}, ${SEM_ACENTO('$3')}) > 0)`;
  const args = [f.canal, f.motivo, f.busca, f.motivosDaBusca];
  const [total, canais, itens] = await Promise.all([
    b.query(`SELECT count(*)::int AS n FROM conversas c WHERE ${filtro}`, args),
    b.query(`SELECT DISTINCT c.canal FROM conversas c WHERE ${base} ORDER BY 1`),
    b.query(`SELECT c.id, c.canal, c.status, COALESCE(c.associado_nome, c.contato_nome) AS nome, c.motivo, c.atendente, c.atendente_id AS "atendenteId", c.passada_em AS "passadaEm",
        c.encerrada_em AS "encerradaEm", c.encerrada_por AS "encerradaPor", m.texto AS ultima, m.autor AS "ultimoAutor"
      FROM conversas c LEFT JOIN LATERAL (SELECT texto, autor FROM mensagens WHERE conversa_id=c.id AND autor<>'sistema' ORDER BY id DESC LIMIT 1) m ON true
      WHERE ${filtro} ORDER BY ${ORDEM[f.ordem]} LIMIT ${POR_PAGINA} OFFSET $5`, [...args, (f.pagina - 1) * POR_PAGINA]),
  ]);
  return {
    total: total.rows[0].n as number, porPagina: POR_PAGINA,
    canais: canais.rows.map((c) => ({ id: c.canal as string, nome: nomeDoCanal(c.canal) })),
    conversas: itens.rows.map((c) => ({ ...c, canalNome: nomeDoCanal(c.canal) })),
  };
}

export async function detalhe(b: Banco, id: string) {
  const c = await lerConversa(b, id);
  if (!c.passada_em) throw new ErroPedido(404, 'Conversa não encontrada.'); // o painel só abre o que foi passado para humano
  const [mensagens, propostas, turnos, comprovantes] = await Promise.all([
    b.query(`SELECT m.id, m.autor, m.texto, m.cartao, ${ANEXO_DA_MENSAGEM}, m.criada_em AS em, e.entrega, e.erro FROM mensagens m
      LEFT JOIN LATERAL (SELECT min(estado) FILTER (WHERE estado IN ('falhou','pendente')) AS entrega, max(erro) AS erro FROM entregas WHERE mensagem_id=m.id) e ON true
      WHERE m.conversa_id=$1 ORDER BY m.id`, [id]),
    b.query('SELECT id, estado, plano, acordo_id AS "acordoId", criada_em AS em FROM propostas WHERE conversa_id=$1 ORDER BY criada_em', [id]),
    b.query('SELECT ferramentas FROM turnos WHERE conversa_id=$1 AND NOT descartado ORDER BY id', [id]),
    b.query(`SELECT anexo_id AS id, estado, lido_por AS "lidoPor", linha, valor, pago_em::text AS "pagoEm", autenticacao, resultado FROM comprovantes WHERE conversa_id=$1 AND resultado IS DISTINCT FROM 'outro' ORDER BY criado_em`, [id]),
  ]);
  return {
    id: c.id, canal: c.canal, canalNome: nomeDoCanal(c.canal), contato: c.contato, status: c.status, nome: c.associado_nome ?? c.contato_nome, identificado: !!c.associado_id, identificadoPor: c.identificado_por, veiculos: c.veiculos, motivo: c.motivo, resumo: c.resumo,
    passadaEm: c.passada_em, encerradaEm: c.encerrada_em, encerradaPor: c.encerrada_por, atendente: c.atendente, atendenteId: c.atendente_id, mensagens: mensagens.rows, propostas: propostas.rows, comprovantes: comprovantes.rows,
    ferramentas: turnos.rows.flatMap((t) => (t.ferramentas as { nome: string }[]).map((f) => f.nome)),
    notaInterna: ['desconto', 'cancelamento'].includes(c.motivo ?? '') ? COMUNICADO : null,
  };
}

/** À parte do detalhe porque o ERP pode levar segundos: a conversa abre na hora e os débitos chegam depois. */
export async function debitos(s: Servicos, id: string) {
  const c = await lerConversa(s.banco, id);
  if (!c.passada_em || !c.associado_id) throw new ErroPedido(404, 'Sem identidade confirmada.');
  const bs = verBoletos(await s.consulta.boletos(c.associado_id), c.veiculos, hojeBrasilia());
  return Promise.all(bs.map(async (b) => ({ competencia: b.competencia, veiculo: b.veiculo, vencimento: b.vencimento, diasAtraso: b.diasAtraso,
    original: b.valorOriginal, total: await s.consulta.valor(b.id).then((v) => v.total, () => null) })));
}

/** Com trava: quem perde o acesso neste instante não fica com uma conversa que ninguém mais poderia assumir. */
async function exigirAtendente(t: Executor, quem: Quem): Promise<void> {
  const pode = await t.query(`SELECT 1 FROM usuarios u JOIN perfis p ON p.id=u.perfil_id
    WHERE u.id=$1 AND u.ativo AND (p.protegido OR 'conversas.atender'=ANY(p.permissoes)) FOR SHARE OF u, p`, [quem.id]);
  if (!pode.rowCount) throw new ErroPedido(403, 'Seu perfil não tem acesso a isto.');
}
const avisarQueAssumiu = (t: Executor, id: string, quem: Quem) => dizer(t, id, 'sistema', `${quem.nome} assumiu o atendimento.`);

export async function assumir(b: Banco, id: string, quem: Quem): Promise<void> {
  await transacao(b, async (t) => {
    await exigirAtendente(t, quem);
    // Dois atendentes clicando juntos: só um UPDATE encontra a conversa na fila.
    const r = await t.query(`UPDATE conversas SET status='humano', atendente=$2, atendente_id=$3, assumida_em=now() WHERE id=$1 AND status='fila'`, [id, quem.nome, quem.id]);
    if (!r.rowCount) {
      const c = await lerConversa(t, id);
      if (c.status !== 'humano') throw new ErroPedido(409, 'Esta conversa não está mais na fila.');
      if (c.atendente_id !== quem.id) throw new ErroPedido(409, `${c.atendente} já assumiu esta conversa.`);
      return; // clique repetido ou resposta que se perdeu na rede: já é de quem pediu
    }
    await avisarQueAssumiu(t, id, quem);
  });
}

const VOLTAS_NA_FILA = 20;
/**
 * Entrega a quem pedir o próximo da fila: acordo esperando a entrada e, depois, quem espera há mais tempo. SKIP LOCKED faz atendentes simultâneos receberem
 * chamados diferentes em vez de disputarem o mesmo. Um chamado também fica travado, por milésimos, quando a pessoa
 * escreve nele: por isso só dizemos que a fila está vazia depois de conferir que não sobrou nenhum.
 */
export async function assumirProximo(b: Banco, quem: Quem): Promise<string> {
  for (let volta = 0; volta < VOLTAS_NA_FILA; volta++) {
    const id = await transacao(b, async (t) => {
      await exigirAtendente(t, quem);
      const r = await t.query(`UPDATE conversas SET status='humano', atendente=$1, atendente_id=$2, assumida_em=now()
        WHERE id=(SELECT id FROM conversas WHERE status='fila' ORDER BY ${PRIMEIRO}, passada_em, id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`, [quem.nome, quem.id]);
      if (r.rowCount) await avisarQueAssumiu(t, r.rows[0].id, quem);
      return r.rows[0]?.id as string | undefined;
    });
    if (id) return id;
    if (!(await b.query(`SELECT 1 FROM conversas WHERE status='fila' LIMIT 1`)).rowCount) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new ErroPedido(409, 'Não há ninguém esperando.');
}

/** Chamado aberto pela equipe, por exemplo para quem ligou ou veio ao balcão. É registro interno: nada é enviado a ninguém. `id` vem da tela: reenviar o mesmo formulário não abre outro. */
export async function abrirChamado(b: Banco, quem: Quem, d: { id?: string; nome: string; texto: string }): Promise<string> {
  const id = d.id ?? randomUUID();
  await transacao(b, async (t) => {
    await exigirAtendente(t, quem);
    const r = await t.query(`INSERT INTO conversas (id, canal, status, contato_nome, motivo, passada_em, atendente, atendente_id, assumida_em)
      VALUES ($1,'painel','humano',$2,'aberto_pela_equipe',now(),$3,$4,now()) ON CONFLICT (id) DO NOTHING`, [id, d.nome, quem.nome, quem.id]);
    if (!r.rowCount) {
      const c = await lerConversa(t, id);
      if (c.canal !== 'painel' || c.atendente_id !== quem.id) throw new ErroPedido(409, 'Este chamado já existe.');
      return;
    }
    await dizer(t, id, 'atendente', d.texto);
  });
  return id;
}

async function comMinha<T>(b: Banco, id: string, quem: Quem, f: (t: Parameters<Parameters<typeof transacao<T>>[1]>[0]) => Promise<T>): Promise<T> {
  return transacao(b, async (t) => {
    const c = await lerConversa(t, id, true);
    if (c.status !== 'humano' || c.atendente_id !== quem.id) throw new ErroPedido(409, 'Esta conversa não está com você.');
    return f(t);
  });
}

export const responder = (b: Banco, id: string, quem: Quem, texto: string, arquivo?: { tipo: string; nome: string; dados: Buffer }, idCliente?: string) => comMinha(b, id, quem, async (t) => {
  // A tela reenvia quando a rede cai no meio. A conversa está travada, então conferir antes de gravar basta.
  if (idCliente && (await t.query('SELECT 1 FROM mensagens WHERE conversa_id=$1 AND id_cliente=$2', [id, idCliente])).rowCount) return;
  let anexo;
  if (arquivo) {
    const c = await lerConversa(t, id), canal = c.contato ? canalPorId(c.canal) : null;
    if (canal && !canal.tiposMidia?.includes(arquivo.tipo)) throw new ErroPedido(415, `${canal.nome} não entrega esse tipo de arquivo.`);
    anexo = { id: randomUUID(), marca: `[Arquivo enviado pelo atendente: ${NOME_DA_CLASSE[classeDe(arquivo.tipo)]}]` };
    await t.query('INSERT INTO anexos (id, conversa_id, tipo, nome, dados) VALUES ($1,$2,$3,$4,$5)', [anexo.id, id, arquivo.tipo, arquivo.nome, arquivo.dados]);
  }
  const mensagem = await dizer(t, id, 'atendente', texto, undefined, anexo);
  if (idCliente) await t.query('UPDATE mensagens SET id_cliente=$2 WHERE id=$1', [mensagem, idCliente]);
  await t.query('UPDATE conversas SET atividade_em=now() WHERE id=$1', [id]);
});
/** `visto`: última mensagem que estava na tela. Quem está atendendo não fecha a conversa por cima do que a pessoa acabou de escrever. */
async function exigirLida(t: Executor, id: string, visto?: string): Promise<void> {
  if (visto && (await t.query(`SELECT 1 FROM mensagens WHERE conversa_id=$1 AND id>$2 AND autor='associado' LIMIT 1`, [id, visto])).rowCount) {
    throw new ErroPedido(409, 'Chegou mensagem nova. Leia antes de sair da conversa.');
  }
}
export const devolver = (b: Banco, id: string, quem: Quem, visto?: string) => comMinha(b, id, quem, async (t) => {
  if ((await lerConversa(t, id)).canal === 'painel') throw new ErroPedido(409, 'Chamado aberto no painel não tem conversa com o assistente.');
  await exigirLida(t, id, visto);
  await t.query(`UPDATE conversas SET status='bot', atendente=NULL, atendente_id=NULL, atividade_em=now() WHERE id=$1`, [id]);
  await dizer(t, id, 'sistema', 'O atendente devolveu a conversa ao assistente virtual. Pode continuar escrevendo aqui.');
});
export const finalizar = (b: Banco, id: string, quem: Quem, visto?: string) => comMinha(b, id, quem, async (t) => {
  await exigirLida(t, id, visto);
  await encerrar(t, id, 'atendente', 'Atendimento encerrado. Quando precisar, é só começar outra conversa.');
});

/** Fecha a dúvida de um acordo incerto depois que o atendente conferiu no ERP. */
export const resolverAcordo = (b: Banco, id: string, quem: Quem, propostaId: string, acordoId: string | null) => comMinha(b, id, quem, async (t) => {
  const r = await t.query(`UPDATE propostas SET estado=$3, acordo_id=$4 WHERE id=$1 AND conversa_id=$2 AND estado='incerta'`,
    [propostaId, id, acordoId ? 'registrada' : 'recusada', acordoId]);
  if (!r.rowCount) throw new ErroPedido(409, 'Este acordo não está mais em dúvida.');
  await dizer(t, id, 'sistema', acordoId ? `O atendente confirmou que o acordo ${acordoId} foi registrado.` : 'O atendente conferiu e o acordo não foi registrado.');
});
