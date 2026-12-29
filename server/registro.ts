import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Banco } from './banco.ts';
import { log } from './log.ts';

/** Toda ação que o registro conhece. As marcadas com * são gravadas por gatilhos no banco (migração 010). */
export const ACOES = {
  'sessao.entrar': 'Entrou no painel', 'sessao.sair': 'Saiu do painel', 'senha.trocar': 'Trocou a própria senha',
  'usuario.criar': 'Adicionou uma pessoa à equipe', 'usuario.editar': 'Editou uma pessoa da equipe', 'usuario.senha': 'Gerou nova senha para uma pessoa',
  'perfil.criar': 'Criou um perfil de acesso', 'perfil.editar': 'Editou um perfil de acesso', 'perfil.apagar': 'Apagou um perfil de acesso',
  'conversa.abrir': 'Abriu um chamado', 'conversa.responder': 'Respondeu ao associado', 'conversa.assumir': 'Assumiu a conversa', 'conversa.devolver': 'Devolveu a conversa ao assistente', 'conversa.encerrar': 'Encerrou o atendimento', 'acordo.resolver': 'Conferiu um acordo em dúvida',
  'ia.configurar': 'Trocou a configuração da IA', 'ia.testar': 'Testou a conexão da IA', 'ia.catalogo': 'Buscou modelos e preços', 'etapas.configurar': 'Mudou as etapas do atendimento', 'etapas.testar': 'Testou o modelo local', 'comprovante.testar': 'Testou a leitura de comprovantes', 'audio.testar': 'Testou a transcrição de áudio',
  'modelo.baixar': 'Baixou um modelo local', 'modelo.enviar': 'Enviou um modelo local', 'modelo.usar': 'Passou a usar um modelo local', 'modelo.parar': 'Parou de usar um modelo local', 'modelo.tentar': 'Tentou baixar o modelo de novo', 'modelo.apagar': 'Apagou um modelo local',
  'canal.configurar': 'Mudou a configuração de um canal', 'canal.testar': 'Testou um canal',
  'seguranca.bloqueio': 'Barrou uma ação não permitida',
  /* * */ 'conversa.iniciada': 'Começou uma conversa', 'conversa.mensagem': 'Mandou uma mensagem', 'conversa.identificada': 'Comprovou a identidade', 'conversa.encerrada': 'Encerrou a conversa', 'acordo.confirmado': 'Confirmou um acordo',
  /* * */ 'conversa.passada': 'Passou a conversa para a equipe', 'conversa.voltou_fila': 'Devolveu a conversa à fila', 'conversa.expirada': 'Encerrou a conversa por inatividade', 'codigo.gerado': 'Gerou um código de verificação', 'acordo.proposto': 'Propôs um acordo', 'acordo.registro': 'Enviou o acordo ao ERP', 'boleto.segunda_via': 'Gerou uma segunda via', 'comprovante.conferido': 'Conferiu um comprovante',
} as const;
export type Acao = keyof typeof ACOES;
type Regra = { acao: Acao; alvo?: 'usuario' | 'perfil' | 'conversa' | 'modelo' | 'canal' } | { livre: string };

/** Cada rota que muda algo aparece aqui, ou o servidor não sobe: assim nenhuma ação nova nasce sem registro. */
const ROTAS: Record<string, Regra> = {
  'POST /api/entrar': { acao: 'sessao.entrar' }, 'POST /api/sair': { acao: 'sessao.sair' }, 'PUT /api/eu/senha': { acao: 'senha.trocar' },
  'POST /api/usuarios': { acao: 'usuario.criar', alvo: 'usuario' }, 'PUT /api/usuarios/:id': { acao: 'usuario.editar', alvo: 'usuario' }, 'POST /api/usuarios/:id/senha': { acao: 'usuario.senha', alvo: 'usuario' },
  'POST /api/perfis': { acao: 'perfil.criar', alvo: 'perfil' }, 'PUT /api/perfis/:id': { acao: 'perfil.editar', alvo: 'perfil' }, 'DELETE /api/perfis/:id': { acao: 'perfil.apagar', alvo: 'perfil' },
  'POST /api/painel/conversas': { acao: 'conversa.abrir', alvo: 'conversa' }, 'POST /api/painel/conversas/:id/mensagens': { acao: 'conversa.responder', alvo: 'conversa' },
  'POST /api/painel/proximo': { acao: 'conversa.assumir', alvo: 'conversa' },
  'POST /api/painel/conversas/:id/assumir': { acao: 'conversa.assumir', alvo: 'conversa' }, 'POST /api/painel/conversas/:id/devolver': { acao: 'conversa.devolver', alvo: 'conversa' },
  'POST /api/painel/conversas/:id/encerrar': { acao: 'conversa.encerrar', alvo: 'conversa' }, 'POST /api/painel/conversas/:id/acordo': { acao: 'acordo.resolver', alvo: 'conversa' },
  'PUT /api/admin/ia': { acao: 'ia.configurar' }, 'POST /api/admin/ia/testar': { acao: 'ia.testar' }, 'POST /api/admin/ia/catalogo/buscar': { acao: 'ia.catalogo' },
  'PUT /api/admin/etapas': { acao: 'etapas.configurar' }, 'POST /api/admin/etapas/testar': { acao: 'etapas.testar' }, 'POST /api/admin/audio/testar': { acao: 'audio.testar' }, 'POST /api/admin/comprovante/testar': { acao: 'comprovante.testar' },
  'POST /api/admin/modelos': { acao: 'modelo.baixar', alvo: 'modelo' }, 'POST /api/admin/modelos/enviar': { acao: 'modelo.enviar', alvo: 'modelo' },
  'POST /api/admin/modelos/:id/usar': { acao: 'modelo.usar', alvo: 'modelo' }, 'POST /api/admin/modelos/:id/parar': { acao: 'modelo.parar', alvo: 'modelo' }, 'POST /api/admin/modelos/:id/tentar': { acao: 'modelo.tentar', alvo: 'modelo' }, 'DELETE /api/admin/modelos/:id': { acao: 'modelo.apagar', alvo: 'modelo' },
  'PUT /api/admin/canais/:canal': { acao: 'canal.configurar', alvo: 'canal' }, 'POST /api/admin/canais/:canal/testar': { acao: 'canal.testar', alvo: 'canal' },
  'POST /api/admin/ia/catalogo': { livre: 'só lê o que já está guardado' }, 'POST /api/admin/modelos/examinar': { livre: 'só lê o endereço informado' }, 'POST /api/notificacoes/lidas': { livre: 'marca de leitura de cada pessoa' },
  'POST /api/conversas': { livre: 'gatilho no banco' }, 'POST /api/conversa/mensagens': { livre: 'gatilho no banco' }, 'POST /api/conversa/propostas/:id/confirmar': { livre: 'gatilho no banco' }, 'POST /api/conversa/encerrar': { livre: 'gatilho no banco' },
  'POST /api/canais/:canal': { livre: 'gatilho no banco' }, 'POST /api/demo/canais/:canal': { livre: 'gatilho no banco' },
};

const atores = new WeakMap<FastifyRequest, string>();
/** Chamado por quem confere a sessão: daí em diante, o pedido tem dono. */
export const marcarAtor = (req: FastifyRequest, usuarioId: string): void => { atores.set(req, usuarioId); };

export interface RotaDoSistema { metodo: string; rota: string; registro: string }
export function ligarRegistro(app: FastifyInstance, b: Banco): RotaDoSistema[] {
  const rotas: RotaDoSistema[] = [];
  app.addHook('onRoute', (r) => {
    for (const metodo of [r.method].flat()) {
      if (metodo === 'HEAD' || metodo === 'OPTIONS' || !r.url.startsWith('/api/')) continue;
      const regra = ROTAS[`${metodo} ${r.url}`];
      if (!regra && metodo !== 'GET') throw new Error(`A rota ${metodo} ${r.url} muda algo e não está em server/registro.ts.`);
      rotas.push({ metodo, rota: r.url, registro: !regra ? '' : 'acao' in regra ? ACOES[regra.acao] : `Não registra na rota: ${regra.livre}` });
    }
  });
  // antes da resposta sair: quem recebe o "ok" já encontra a ação no registro
  app.addHook('onSend', async (req, r, corpo) => {
    const regra = ROTAS[`${req.method} ${req.routeOptions.url}`];
    if (!regra || !('acao' in regra)) return;
    const ator = atores.get(req) ?? null;
    // sem sessão, só interessa a senha errada; o resto é ruído que qualquer um poderia fabricar
    if (!ator && !(regra.acao === 'sessao.entrar' && r.statusCode === 401)) return;
    try {
      const p = req.params as { id?: string; canal?: string };
      let alvo = p.id ?? p.canal ?? null;
      // na criação, o número do que nasceu só existe na resposta; nada mais dela é lido
      if (!alvo && regra.alvo && r.statusCode < 300 && typeof corpo === 'string') { const id = JSON.parse(corpo)?.id; if (typeof id === 'string') alvo = id; }
      await b.query('INSERT INTO registros (acao, ator_tipo, ator_id, alvo_tipo, alvo_id, resultado) VALUES ($1,$2,$3,$4,$5,$6)',
        [regra.acao, ator ? 'equipe' : 'desconhecido', ator, alvo && regra.alvo, alvo && regra.alvo ? alvo.slice(0, 80) : null, r.statusCode < 400 ? 'ok' : r.statusCode < 500 ? 'recusada' : 'falhou']);
    } catch (e) { log.erro('registro_falhou', { acao: regra.acao, erro: e }); }
  });
  return rotas;
}

export const LIMITE_REGISTROS = 2000;
/** Dias no fuso de São Paulo, com o último incluído. */
export async function listarRegistros(b: Banco, f: { de: string; ate: string; quem?: string }) {
  const { rows } = await b.query(`SELECT r.id::text, r.em, r.acao, r.ator_tipo AS "atorTipo", u.nome AS ator, r.alvo_tipo AS "alvoTipo", r.resultado,
      coalesce(CASE r.alvo_tipo WHEN 'usuario' THEN (SELECT nome FROM usuarios WHERE id::text=r.alvo_id) WHEN 'perfil' THEN (SELECT nome FROM perfis WHERE id::text=r.alvo_id)
        WHEN 'modelo' THEN (SELECT nome FROM modelos WHERE id::text=r.alvo_id) WHEN 'conversa' THEN left(r.alvo_id, 8) ELSE r.alvo_id END, 'apagado (' || left(r.alvo_id, 8) || ')') AS alvo
    FROM registros r LEFT JOIN usuarios u ON u.id=r.ator_id
    WHERE r.em >= ($1::date)::timestamp AT TIME ZONE 'America/Sao_Paulo' AND r.em < ($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AND ($3::text IS NULL OR r.ator_tipo=$3)
    ORDER BY r.em DESC, r.id DESC LIMIT ${LIMITE_REGISTROS + 1}`, [f.de, f.ate, f.quem ?? null]);
  return { cortou: rows.length > LIMITE_REGISTROS, registros: rows.slice(0, LIMITE_REGISTROS).map((r) => ({ ...r, acao: ACOES[r.acao as Acao] ?? r.acao })) };
}
