import { randomUUID } from 'node:crypto';
import { type Executor, transacao } from '../banco.ts';
import { config } from '../config.ts';
import { cpfValido, lerCpf } from '../dominio/cpf.ts';
import { classeDe, NOME_DA_CLASSE } from '../dominio/midia.ts';
import { log } from '../log.ts';
import { soComprovante } from '../dominio/comprovante.ts';
import { detectarAbuso } from '../agente/abuso.ts';
import { passagemGarantida } from '../agente/garantias.ts';
import { pedidoCompleto } from '../agente/completo.ts';
import { soSaudacao } from '../agente/turno.ts';
import { confirmarProposta, propostaAberta } from './acordos.ts';
import { comprovanteEsperando, guardarComprovante } from './comprovantes.ts';
import { type Conversa, dizer, ErroPedido, lerConversa, type Servicos } from './conversa.ts';
import { codigoAtivo, confirmarCpf, verificarCodigo } from './identidade.ts';

/** `dados`: já está aqui, com o tipo conferido. `ref`: ainda está no serviço de mensageria e será baixado. */
export type Arquivo = { tipo: string; nome?: string } & ({ dados: Buffer } | { ref: string });
export interface Recebida { idCliente: string; texto: string; arquivo?: Arquivo;
  /** Conteúdo sem arquivo para guardar: figurinha, localização, contato, formato que não abrimos. */
  avulso?: 'figurinha' | 'outro' }

const MAX_ARQUIVOS = 30, MAX_BYTES_CONVERSA = 80_000_000;

const CODIGO = /^\D{0,30}(\d{3})[\s-]?(\d{3})\D{0,10}$/;
/** Mensagens que não são pedido: ao se identificar, não há o que responder por causa delas. */
const SEM_PEDIDO = /^\[(CPF informado|código|Áudio enviado|Figurinha enviada)\]$/;
const CONFIRMO = /^\W*confirmo\W*$/i;
const MAX_MENSAGENS_MIN = 20;

/**
 * Porta única de mensagens, para qualquer canal. Grava e devolve na hora: quem responde é o processador.
 * CPF e código são tratados aqui, por código, e trocados por marcador antes de gravar. O modelo nunca os vê.
 */
export async function receber(s: Servicos, conversaId: string, m: Recebida): Promise<{ duplicada: boolean }> {
  const texto = m.texto.trim();
  if (!texto && !m.arquivo && !m.avulso) throw new ErroPedido(400, 'Mensagem vazia.');
  if (texto.length > 2000) throw new ErroPedido(400, 'Mensagem muito longa. Use até 2.000 caracteres.');

  const leitura = !!m.arquivo && ['imagem', 'documento'].includes(classeDe(m.arquivo.tipo)) && !!(await s.etapas()).comprovante;
  const depois: (() => Promise<void>)[] = [];
  const duplicada = await transacao(s.banco, async (b) => {
    const c = await lerConversa(b, conversaId, true);
    const repetida = await b.query('SELECT 1 FROM mensagens WHERE conversa_id=$1 AND id_cliente=$2', [c.id, m.idCliente]);
    if (repetida.rowCount) return true; // o app reenvia após 5 s sem resposta
    if (c.status === 'encerrada') throw new ErroPedido(409, 'Esta conversa foi encerrada. Comece uma nova.');
    const recentes = (await b.query(`SELECT count(*)::int AS n FROM mensagens WHERE conversa_id=$1 AND autor='associado' AND criada_em>now()-interval '1 minute'`, [c.id])).rows[0].n;
    if (recentes >= MAX_MENSAGENS_MIN) throw new ErroPedido(429, 'Muitas mensagens em pouco tempo. Espere um minuto.');

    const lida = await lerMensagem(b, c, texto);
    const classe = m.arquivo && classeDe(m.arquivo.tipo);
    let marca = '';
    if (classe === 'audio') marca = '[Áudio enviado]';
    else if (classe === 'video') marca = '[Vídeo enviado, conteúdo não visto]';
    else if (classe) marca = `[Anexo enviado: ${NOME_DA_CLASSE[classe]}, conteúdo não lido]`;
    else if (m.avulso) marca = m.avulso === 'figurinha' ? '[Figurinha enviada]' : '[Conteúdo enviado, não suportado]';
    const gravar = `${marca} ${lida.gravar}`.trim();

    let anexoId: string | null = null;
    if (m.arquivo) {
      const uso = (await b.query(`SELECT count(*)::int AS n, COALESCE(sum(octet_length(a.dados)),0)::float AS bytes FROM anexos a JOIN mensagens m ON m.anexo_id=a.id
        WHERE a.conversa_id=$1 AND m.autor='associado'`, [c.id])).rows[0];
      if (uso.n >= MAX_ARQUIVOS || uso.bytes >= MAX_BYTES_CONVERSA) throw new ErroPedido(413, 'Esta conversa chegou ao limite de arquivos. Continue por escrito, por favor.');
      anexoId = randomUUID();
      const dados = 'dados' in m.arquivo ? m.arquivo.dados : null, ref = 'ref' in m.arquivo ? m.arquivo.ref : null;
      await b.query('INSERT INTO anexos (id, conversa_id, tipo, nome, dados, ref, estado) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [anexoId, c.id, m.arquivo.tipo, m.arquivo.nome?.slice(0, 200) ?? null, dados, ref, ref ? 'baixar' : classe === 'audio' ? 'transcrever' : 'pronto']);
    }
    const { id } = (await b.query('INSERT INTO mensagens (conversa_id, id_cliente, autor, texto, anexo_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [c.id, m.idCliente, 'associado', gravar, anexoId])).rows[0];
    await b.query('UPDATE conversas SET atividade_em=now() WHERE id=$1', [c.id]);

    if (classe === 'audio' && !texto) return false; // quem continua é conversa/midias.ts, quando a transcrição ficar pronta
    if (m.avulso && !texto) {
      if (c.status === 'bot') await dizer(b, c.id, 'assistente', m.avulso === 'figurinha' ? 'Recebi sua figurinha. Se precisar de alguma coisa, é só escrever aqui.'
        : 'Não consigo abrir esse tipo de conteúdo. Mande foto, PDF, áudio ou vídeo, ou escreva o que você precisa.');
      return false;
    }
    // acidente, golpe ou manipulação na legenda não espera a leitura do arquivo; com uma pessoa atendendo, a leitura vai para o painel
    const lendo = leitura && !passagemGarantida([lida.gravar]) && !detectarAbuso(texto);
    if (lendo) await guardarComprovante(b, c.id, anexoId!, c.status === 'bot' && !lida.cpfs.length && !lida.codigo);
    if (lendo && !lida.cpfs.length && !lida.codigo) return false; // quem continua é conversa/comprovantes.ts
    depois.push(...await reagir(b, s, c, id, texto, lida, { arquivo: !!classe && !lendo }));
    return false;
  });
  for (const f of depois) void f().catch((e) => log.erro('tarefa_falhou', { conversa: conversaId, erro: e }));
  return { duplicada };
}

/** Vale retomar depois da identificação? Tentativa de manipulação já teve a recusa e não volta. */
const ehPedido = (t: string) => !SEM_PEDIDO.test(t) && !soSaudacao(t) && !detectarAbuso(t);

/** O número confirmou a identidade: atende o que a pessoa já tinha pedido, ou pergunta. */
async function retomarPedido(b: Executor, id: string): Promise<void> {
  if ((await lerConversa(b, id)).status !== 'bot') return;
  const espera = await comprovanteEsperando(b, id); // o arquivo já mandado é respondido por conversa/comprovantes.ts
  const ditas = (await b.query(`SELECT id, texto FROM mensagens WHERE conversa_id=$1 AND autor='associado' ORDER BY id DESC LIMIT 4`, [id])).rows as { id: string; texto: string }[];
  const pedidos = ditas.filter((m) => ehPedido(m.texto) && !(espera && soComprovante(m.texto))).map((m) => m.id);
  await b.query('UPDATE mensagens SET pendente=(id=ANY($2::bigint[])) WHERE conversa_id=$1', [id, pedidos]);
  await b.query(`UPDATE conversas SET trava=NULL, processar_em=CASE WHEN $2 THEN now() END WHERE id=$1`, [id, pedidos.length > 0]);
  if (!pedidos.length && !espera) await dizer(b, id, 'assistente', 'O que você precisa hoje?');
}

export type Lida = Awaited<ReturnType<typeof lerMensagem>>;
/** Separa CPF e código do resto. `gravar` é o que pode ir para o banco e para o modelo. */
export async function lerMensagem(b: Executor, c: Conversa, texto: string) {
  const { cpfs, textoSeguro, textoSemCpf } = lerCpf(texto);
  const codigo = !c.associado_id && !cpfs.length && (await codigoAtivo(b, c.id)) ? CODIGO.exec(texto) : null;
  return { cpfs, textoSemCpf, codigo: codigo && codigo[1]! + codigo[2]!, gravar: codigo ? '[código]' : textoSeguro };
}

/**
 * Decide o que fazer com uma mensagem já gravada, digitada ou transcrita de um áudio. Precisa da conversa travada.
 * Devolve as tarefas que só podem rodar depois de a transação confirmar.
 */
export async function reagir(b: Executor, s: Servicos, c: Conversa, id: string, texto: string, lida: Lida, veio: { arquivo?: boolean; voz?: boolean }): Promise<(() => Promise<void>)[]> {
  const { cpfs, textoSemCpf, codigo } = lida;
  const depois: (() => Promise<void>)[] = [];
  const responderEm = async (ms: number) => {
    await b.query('UPDATE mensagens SET pendente=true WHERE id=$1', [id]);
    await b.query(`UPDATE conversas SET processar_em=GREATEST(now(), conferindo_ate, LEAST(now()+make_interval(secs=>$2),
      (SELECT min(criada_em) FROM mensagens WHERE conversa_id=$1 AND pendente)+make_interval(secs=>$3))) WHERE id=$1 AND status='bot'`, [c.id, ms / 1000, config.esperaMaximaMs / 1000]);
  };

  // Identidade funciona também com humano: o atendente pede o CPF e o sistema confirma.
  if (cpfs.length && !c.associado_id) {
    const cpf = cpfs.find(cpfValido);
    if (!cpf) await dizer(b, c.id, 'assistente', `Esse CPF não parece válido. Confira os 11 números e ${veio.voz ? 'escreva o CPF aqui' : 'mande de novo'}, por favor.`);
    const tarefa = cpf && await confirmarCpf(b, s, c, cpf, (t) => retomarPedido(t, c.id));
    if (tarefa) depois.push(tarefa);
    if (c.status === 'bot' && (veio.arquivo || (cpf && textoSemCpf.length >= 25))) await responderEm(config.esperaRajadaMs);
    return depois;
  }
  if (codigo) {
    const ok = await verificarCodigo(b, c, codigo);
    if (ok && c.status === 'bot') {
      // responde agora o que a pessoa pediu antes de se identificar; quem entrou só com CPF e código ainda não pediu nada
      const ditas = (await b.query(`SELECT texto FROM mensagens WHERE conversa_id=$1 AND autor='associado'`, [c.id])).rows as { texto: string }[];
      const espera = await comprovanteEsperando(b, c.id);
      const pediu = ditas.some((m) => ehPedido(m.texto) && !(espera && soComprovante(m.texto)));
      if (pediu) await responderEm(0); else if (!espera) await dizer(b, c.id, 'assistente', 'O que você precisa hoje?');
    }
    return depois;
  }
  if (c.status !== 'bot') return depois;

  if (!c.associado_id && /^\d{3}[\s-]?\d{3}$/.test(texto) && (await b.query('SELECT 1 FROM codigos WHERE conversa_id=$1 LIMIT 1', [c.id])).rowCount) {
    await dizer(b, c.id, 'assistente', 'Esse código não vale mais. Mande o CPF do titular para receber outro ou escreva "atendente".');
    return depois;
  }

  if (cpfs.length && textoSemCpf.length < 25 && !veio.arquivo) {
    await dizer(b, c.id, 'assistente', `Esta conversa já está confirmada para ${c.associado_nome?.split(' ')[0]}. Para tratar de outro CPF, encerre esta conversa e comece uma nova: cada titular confirma o próprio cadastro.`);
    return depois;
  }
  if (CONFIRMO.test(texto)) {
    const proposta = await propostaAberta(b, c.id);
    if (proposta && veio.voz) { await dizer(b, c.id, 'assistente', 'Para registrar o acordo, preciso da confirmação por escrito. Escreva CONFIRMO aqui.'); return depois; }
    if (proposta) { depois.push(() => confirmarProposta(s, c.id, proposta)); return depois; }
    const ultima = (await b.query('SELECT estado FROM propostas WHERE conversa_id=$1 ORDER BY criada_em DESC LIMIT 1', [c.id])).rows[0]?.estado;
    if (ultima === 'enviando') return depois; // já está registrando; a resposta vem de lá
    if (ultima === 'registrada') { await dizer(b, c.id, 'assistente', 'Seu acordo já está registrado. Não precisa confirmar de novo.'); return depois; }
  }
  // Quem já está escrevendo picado continua na espera longa, mesmo que um dos pedaços pareça inteiro.
  const inteiro = !veio.arquivo && pedidoCompleto(texto) && !(await b.query('SELECT 1 FROM mensagens WHERE conversa_id=$1 AND pendente AND id<>$2 LIMIT 1', [c.id, id])).rowCount;
  await responderEm(inteiro ? Math.min(config.esperaCurtaMs, config.esperaRajadaMs) : config.esperaRajadaMs);
  return depois;
}
