import { randomUUID } from 'node:crypto';
import { transacao } from '../banco.ts';
import { config } from '../config.ts';
import { cpfValido, lerCpf } from '../dominio/cpf.ts';
import { log } from '../log.ts';
import { soSaudacao } from '../agente/turno.ts';
import { confirmarProposta, propostaAberta } from './acordos.ts';
import { dizer, ErroPedido, lerConversa, type Servicos } from './conversa.ts';
import { codigoAtivo, pedirCodigo, verificarCodigo } from './identidade.ts';

export interface Recebida { idCliente: string; texto: string; anexo?: { tipo: string; dados: Buffer };
  /** Veio um arquivo por um serviço de mensageria: não é baixado, e a pessoa precisa saber disso. */
  arquivoPerdido?: boolean }

const CODIGO = /^\D{0,30}(\d{3})[\s-]?(\d{3})\D{0,10}$/;
const CONFIRMO = /^\W*confirmo\W*$/i;
const MAX_MENSAGENS_MIN = 20;

/**
 * Porta única de mensagens, para qualquer canal. Grava e devolve na hora: quem responde é o processador.
 * CPF e código são tratados aqui, por código, e trocados por marcador antes de gravar. O modelo nunca os vê.
 */
export async function receber(s: Servicos, conversaId: string, m: Recebida): Promise<{ duplicada: boolean }> {
  const texto = m.texto.trim();
  if (!texto && !m.anexo && !m.arquivoPerdido) throw new ErroPedido(400, 'Mensagem vazia.');
  if (texto.length > 2000) throw new ErroPedido(400, 'Mensagem muito longa. Use até 2.000 caracteres.');

  const depois: (() => Promise<void>)[] = [];
  const duplicada = await transacao(s.banco, async (b) => {
    const c = await lerConversa(b, conversaId, true);
    const repetida = await b.query('SELECT 1 FROM mensagens WHERE conversa_id=$1 AND id_cliente=$2', [c.id, m.idCliente]);
    if (repetida.rowCount) return true; // o app reenvia após 5 s sem resposta
    if (c.status === 'encerrada') throw new ErroPedido(409, 'Esta conversa foi encerrada. Comece uma nova.');
    const recentes = (await b.query(`SELECT count(*)::int AS n FROM mensagens WHERE conversa_id=$1 AND autor='associado' AND criada_em>now()-interval '1 minute'`, [c.id])).rows[0].n;
    if (recentes >= MAX_MENSAGENS_MIN) throw new ErroPedido(429, 'Muitas mensagens em pouco tempo. Espere um minuto.');

    const { cpfs, textoSeguro, textoSemCpf } = lerCpf(texto);
    const codigo = !c.associado_id && !cpfs.length && (await codigoAtivo(b, c.id)) ? CODIGO.exec(texto) : null;
    const audio = m.anexo?.tipo.startsWith('audio/') ?? false;

    let gravar = codigo ? '[código]' : textoSeguro;
    let anexoId: string | null = null;
    if (audio) gravar = `[Áudio enviado] ${gravar}`.trim();
    else if (m.anexo) {
      anexoId = randomUUID();
      await b.query('INSERT INTO anexos (id, conversa_id, tipo, dados) VALUES ($1,$2,$3,$4)', [anexoId, c.id, m.anexo.tipo, m.anexo.dados]);
      gravar = `[Anexo enviado: ${m.anexo.tipo === 'application/pdf' ? 'PDF' : 'imagem'}, conteúdo não lido] ${gravar}`.trim();
    }
    if (m.arquivoPerdido) gravar = `[Arquivo enviado, não recebido por este canal] ${gravar}`.trim();
    const { id } = (await b.query('INSERT INTO mensagens (conversa_id, id_cliente, autor, texto, anexo_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [c.id, m.idCliente, 'associado', gravar, anexoId])).rows[0];
    await b.query('UPDATE conversas SET atividade_em=now() WHERE id=$1', [c.id]);

    const responderEm = async (ms: number) => {
      await b.query('UPDATE mensagens SET pendente=true WHERE id=$1', [id]);
      await b.query(`UPDATE conversas SET processar_em=now()+make_interval(secs=>$2) WHERE id=$1 AND status='bot'`, [c.id, ms / 1000]);
    };

    if (m.arquivoPerdido) {
      await dizer(b, c.id, 'assistente', 'Não consigo receber arquivos por aqui. Escreva o que você precisa ou, para mandar um comprovante, use o atendimento pelo site.');
      if (!texto) return false;
    }

    // Identidade funciona também com humano: o atendente pede o CPF e o sistema confirma.
    if (cpfs.length && !c.associado_id) {
      const cpf = cpfs.find(cpfValido);
      if (!cpf) { await dizer(b, c.id, 'assistente', 'Esse CPF não parece válido. Confira os 11 números e mande de novo, por favor.'); return false; }
      const tarefa = await pedirCodigo(b, s, c, cpf);
      if (tarefa) depois.push(tarefa);
      if (c.status === 'bot' && textoSemCpf.length >= 25) await responderEm(config.esperaRajadaMs);
      return false;
    }
    if (codigo) {
      const ok = await verificarCodigo(b, c, codigo[1]! + codigo[2]!);
      if (ok && c.status === 'bot') {
        // responde agora o que a pessoa pediu antes de se identificar; quem entrou só com CPF e código ainda não pediu nada
        const ditas = (await b.query(`SELECT texto FROM mensagens WHERE conversa_id=$1 AND autor='associado'`, [c.id])).rows as { texto: string }[];
        const pediu = ditas.some((m) => !/^\[(CPF informado|código)\]$/.test(m.texto) && !soSaudacao(m.texto));
        if (pediu) await responderEm(0); else await dizer(b, c.id, 'assistente', 'O que você precisa hoje?');
      }
      return false;
    }
    if (c.status !== 'bot') return false;

    if (!c.associado_id && /^\d{3}[\s-]?\d{3}$/.test(texto) && (await b.query('SELECT 1 FROM codigos WHERE conversa_id=$1 LIMIT 1', [c.id])).rowCount) {
      await dizer(b, c.id, 'assistente', 'Esse código não vale mais. Mande o CPF do titular para receber outro ou escreva "atendente".');
      return false;
    }

    if (cpfs.length && textoSemCpf.length < 25) {
      await dizer(b, c.id, 'assistente', `Esta conversa já está confirmada para ${c.associado_nome?.split(' ')[0]}. Para tratar de outro CPF, encerre esta conversa e comece uma nova: cada titular confirma o próprio cadastro.`);
      return false;
    }
    if (audio) {
      await dizer(b, c.id, 'assistente', 'Ainda não consigo ouvir áudio. Pode escrever o que você precisa? Se preferir, escreva "atendente" para falar com uma pessoa.');
      return false;
    }
    if (CONFIRMO.test(texto)) {
      const proposta = await propostaAberta(b, c.id);
      if (proposta) { depois.push(() => confirmarProposta(s, c.id, proposta)); return false; }
      const ultima = (await b.query('SELECT estado FROM propostas WHERE conversa_id=$1 ORDER BY criada_em DESC LIMIT 1', [c.id])).rows[0]?.estado;
      if (ultima === 'enviando') return false; // já está registrando; a resposta vem de lá
      if (ultima === 'registrada') { await dizer(b, c.id, 'assistente', 'Seu acordo já está registrado. Não precisa confirmar de novo.'); return false; }
    }
    await responderEm(soSaudacao(texto) ? config.esperaSaudacaoMs : config.esperaRajadaMs);
    return false;
  });
  for (const f of depois) void f().catch((e) => log.erro('tarefa_falhou', { conversa: conversaId, erro: e }));
  return { duplicada };
}
