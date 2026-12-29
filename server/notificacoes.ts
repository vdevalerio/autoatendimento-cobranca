import type { Tela } from './acesso/permissoes.ts';
import type { Banco } from './banco.ts';
import { limpar, log, ouvirLog } from './log.ts';

interface Modelo { nivel: 'erro' | 'aviso' | 'info'; titulo: string; texto: string; tela?: Tela; de?: string }
/** O que do log merece a atenção de quem administra, em palavras de gente. O que não está aqui continua só no log. */
const EVENTOS: Record<string, Modelo> = {
  ia_falhou: { nivel: 'erro', titulo: 'O modelo por API falhou', texto: 'O assistente não conseguiu usar o modelo contratado. Confira a chave, o saldo e o nome do modelo.', tela: 'ia', de: 'modelo' },
  ia_local_falhou: { nivel: 'aviso', titulo: 'O modelo local falhou em uma resposta', texto: 'Confira se ele está carregado e se a máquina tem memória livre.', tela: 'modelos', de: 'modelo' },
  modelo_local_fora: { nivel: 'aviso', titulo: 'O modelo local não responde', texto: 'Enquanto ele não volta, o atendimento segue sem essa etapa.', tela: 'modelos', de: 'modelo' },
  modelo_download: { nivel: 'erro', titulo: 'O download de um modelo falhou', texto: 'Abra a lista de modelos para ver o motivo e tentar de novo.', tela: 'modelos', de: 'modelo' },
  modelo_ignorado: { nivel: 'aviso', titulo: 'Um arquivo de modelo foi ignorado', texto: 'O arquivo que está na pasta de modelos não pôde ser lido.', tela: 'modelos', de: 'arquivo' },
  modelo_pronto: { nivel: 'info', titulo: 'Um modelo local está pronto', texto: 'Já dá para escolher este modelo no atendimento.', tela: 'modelos', de: 'modelo' },
  catalogo_api_falhou: { nivel: 'aviso', titulo: 'A busca de modelos e preços falhou', texto: 'A lista mostrada é a última que foi guardada.', tela: 'ia' },
  erp_falha: { nivel: 'aviso', titulo: 'O ERP demorou ou recusou uma consulta', texto: 'O sistema tenta de novo sozinho. Muitas vezes seguidas indicam que o ERP está fora do ar.' },
  identificacao_erp_falhou: { nivel: 'erro', titulo: 'Não deu para conferir um cadastro no ERP', texto: 'Um associado tentou se identificar enquanto o ERP não respondia.' },
  acordo_incerto: { nivel: 'erro', titulo: 'Um acordo ficou em dúvida', texto: 'O ERP não confirmou se registrou. Confira no ERP e marque o resultado na conversa.', tela: 'chamados' },
  confirmar_falhou: { nivel: 'erro', titulo: 'A confirmação de um acordo falhou', texto: 'O pedido do associado não chegou ao fim. Confira as conversas da fila.', tela: 'chamados' },
  turno_falhou: { nivel: 'erro', titulo: 'O assistente não conseguiu responder', texto: 'Houve uma falha ao preparar a resposta de uma conversa.', tela: 'chamados' },
  entrega_falhou: { nivel: 'aviso', titulo: 'Uma mensagem não foi entregue', texto: 'O serviço de mensagens recusou o envio. O motivo aparece na tela Canais.', tela: 'canais', de: 'canal' },
  codigo_nao_enviado: { nivel: 'erro', titulo: 'Um código de verificação não foi enviado', texto: 'Sem o código, o associado não consegue se identificar. Confira o canal de envio.', tela: 'canais', de: 'canal' },
  canal_recusou_mensagem: { nivel: 'aviso', titulo: 'Uma mensagem recebida foi recusada', texto: 'Ela passou de um limite, como tamanho ou quantidade.', tela: 'canais', de: 'canal' },
  canal_origem_recusada: { nivel: 'aviso', titulo: 'Um aviso de canal foi recusado', texto: 'A assinatura não conferiu. Se você trocou a credencial no serviço, atualize aqui também.', tela: 'canais', de: 'canal' },
  midia_nao_baixou: { nivel: 'aviso', titulo: 'Um arquivo do associado não foi baixado', texto: 'O serviço de mensagens não entregou o arquivo.', tela: 'canais' },
  transcricao_falhou: { nivel: 'aviso', titulo: 'Um áudio não foi transcrito', texto: 'Confira a etapa de áudio em Inteligência artificial.', tela: 'ia', de: 'etapa' },
  comprovante_nao_lido: { nivel: 'aviso', titulo: 'Um comprovante não foi lido', texto: 'O arquivo não abriu ou o leitor falhou. Depois de duas tentativas, a conversa vai para um atendente.', tela: 'ia' },
  entrada_recusada: { nivel: 'aviso', titulo: 'Senha errada na entrada do painel', texto: 'Várias seguidas podem ser alguém tentando adivinhar uma senha. Veja os horários em Registro de ações.', tela: 'registros' },
  acao_bloqueada: { nivel: 'erro', titulo: 'O sistema barrou uma ação não permitida', texto: 'Uma trava do código impediu um acesso ou um envio indevido ao ERP. Nada foi feito. Se veio de uma conversa, ela aparece em Registro de ações.', tela: 'registros' },
  registro_falhou: { nivel: 'erro', titulo: 'Uma ação não foi registrada', texto: 'A ação aconteceu, mas o registro dela falhou. Confira o banco de dados.', tela: 'registros' },
  http: { nivel: 'erro', titulo: 'Falha interna em um pedido', texto: 'O log do servidor tem o detalhe técnico.', de: 'rota' },
};
for (const e of ['turno', 'fila', 'manutencao', 'tarefa_falhou', 'midias', 'comprovantes', 'entregas', 'banco']) EVENTOS[e] = { nivel: 'erro', titulo: 'Uma tarefa interna falhou', texto: 'O sistema tenta de novo sozinho. O log do servidor tem o detalhe técnico.' };

/** Grava as notificações a partir do log. Uma por vez, para o mesmo problema somar na mesma linha. */
export function ligarNotificacoes(b: Banco): () => Promise<void> {
  let fila = Promise.resolve();
  const parar = ouvirLog((evento, campos) => {
    const m = EVENTOS[evento];
    if (!m) return;
    // do log só vem o nome do canal, do modelo ou da rota: o motivo pode trazer telefone ou texto de terceiros
    const bruto = m.de && campos[m.de], detalhe = typeof bruto === 'string' ? limpar(bruto).slice(0, 120) : '';
    fila = fila.then(async () => {
      const r = await b.query(`UPDATE notificacoes SET vezes=vezes+1, ultima_em=now() WHERE id=(SELECT id FROM notificacoes WHERE evento=$1 AND detalhe=$2 AND criada_em>now()-interval '1 hour' ORDER BY id DESC LIMIT 1)`, [evento, detalhe]);
      if (!r.rowCount) await b.query('INSERT INTO notificacoes (evento, detalhe) VALUES ($1,$2)', [evento, detalhe]);
    }).catch((e) => log.erro('notificacao_falhou', { erro: e })); // este evento não vira notificação: sem volta infinita
  });
  return async () => { parar(); await fila; };
}

const LIDO_ATE = `coalesce((SELECT ate FROM notificacoes_lidas WHERE usuario_id=$1), (SELECT criado_em FROM usuarios WHERE id=$1))`;
export async function naoLidas(b: Banco, usuarioId: string): Promise<number> {
  return (await b.query(`SELECT count(*)::int AS n FROM notificacoes WHERE ultima_em > ${LIDO_ATE}`, [usuarioId])).rows[0].n;
}
export async function listarNotificacoes(b: Banco, usuarioId: string) {
  const { rows } = await b.query(`SELECT id::text, evento, detalhe, vezes, criada_em AS "criadaEm", ultima_em AS "ultimaEm", ultima_em > ${LIDO_ATE} AS nova FROM notificacoes ORDER BY ultima_em DESC LIMIT 200`, [usuarioId]);
  return rows.map(({ evento, ...r }) => { const m = EVENTOS[evento]; return { ...r, nivel: m?.nivel ?? 'info', titulo: m?.titulo ?? evento, texto: m?.texto ?? '', tela: m?.tela ?? null }; });
}
export const marcarLidas = (b: Banco, usuarioId: string, ate: string) => b.query(`INSERT INTO notificacoes_lidas VALUES ($1, least($2::timestamptz, now()))
  ON CONFLICT (usuario_id) DO UPDATE SET ate=greatest(notificacoes_lidas.ate, excluded.ate)`, [usuarioId, ate]);
