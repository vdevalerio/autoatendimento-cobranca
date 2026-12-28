import { randomBytes } from 'node:crypto';
import { transacao, type Banco, type Executor } from '../banco.ts';
import { ErroPedido } from '../conversa/conversa.ts';
import { hmac } from '../segredos.ts';
import { normalizar, type Permissao, permissoesDe, type Tela, telaInicial, TELAS } from './permissoes.ts';
import { conferir, gerarHash, senhaTemporaria } from './senha.ts';

export interface Eu { id: string; nome: string; email: string; perfil: { id: string; nome: string; cor: string }; permissoes: Permissao[]; inicio: Tela | null; trocarSenha: boolean }
export const DURACAO_S = 8 * 3600;
export const EMAIL_ADMIN = 'admin@associacao.local', EMAIL_ATENDENTE = 'atendente@associacao.local';

const paraEu = (r: any): Eu => {
  const permissoes = permissoesDe({ protegido: r.protegido, permissoes: r.permissoes });
  return { id: r.id, nome: r.nome, email: r.email, perfil: { id: r.perfil_id, nome: r.perfil_nome, cor: r.cor }, permissoes, inicio: telaInicial(r.inicio, permissoes), trocarSenha: r.trocar_senha };
};
const COM_PERFIL = `SELECT u.id, u.nome, u.email, u.senha_hash, u.ativo, u.trocar_senha, u.perfil_id, p.nome AS perfil_nome, p.cor, p.permissoes, p.protegido, p.inicio
  FROM usuarios u JOIN perfis p ON p.id=u.perfil_id`;

/** Só na primeira vez: cria os dois acessos iniciais com as senhas do .env. Depois disso quem manda é o painel. */
export async function semearUsuarios(b: Banco, senhaAdmin: string, senhaAtendente: string): Promise<void> {
  if ((await b.query('SELECT 1 FROM usuarios LIMIT 1')).rowCount) return;
  const [admin, atendente] = await Promise.all([gerarHash(senhaAdmin), gerarHash(senhaAtendente)]);
  await b.query(`INSERT INTO usuarios (nome, email, senha_hash, perfil_id)
    SELECT 'Administração', $1, $2, id FROM perfis WHERE protegido
    UNION ALL SELECT 'Atendente', $3, $4, id FROM perfis WHERE nome='Atendente' ON CONFLICT DO NOTHING`, [EMAIL_ADMIN, admin, EMAIL_ATENDENTE, atendente]);
}

export async function entrar(b: Banco, email: string, senha: string): Promise<{ eu: Eu; token: string } | null> {
  const u = (await b.query(`${COM_PERFIL} WHERE lower(u.email)=lower($1) AND u.ativo`, [email])).rows[0];
  if (!(await conferir(senha, u?.senha_hash))) return null;
  const token = randomBytes(32).toString('base64url');
  await b.query('DELETE FROM sessoes WHERE expira_em<now()');
  // Confere de novo com trava: se redefiniram a senha ou desativaram a pessoa enquanto o hash era calculado, não entra.
  const criada = await b.query(`INSERT INTO sessoes (token_hash, usuario_id, expira_em)
    SELECT $1, id, now()+make_interval(secs=>$3) FROM usuarios WHERE id=$2 AND senha_hash=$4 AND ativo FOR SHARE`, [hmac('sessao', token), u.id, DURACAO_S, u.senha_hash]);
  if (!criada.rowCount) return null;
  await b.query('UPDATE usuarios SET ultimo_acesso=now() WHERE id=$1', [u.id]);
  return { eu: paraEu(u), token };
}

/** Lida do banco a cada pedido: mudar o perfil ou desativar a pessoa vale na hora, sem esperar a sessão vencer. */
export async function daSessao(b: Banco, token: string | null): Promise<Eu | null> {
  if (!token) return null;
  const r = (await b.query(`${COM_PERFIL} JOIN sessoes s ON s.usuario_id=u.id WHERE s.token_hash=$1 AND s.expira_em>now() AND u.ativo`, [hmac('sessao', token)])).rows[0];
  return r ? paraEu(r) : null;
}
export const sair = (b: Banco, token: string) => b.query('DELETE FROM sessoes WHERE token_hash=$1', [hmac('sessao', token)]);

export async function trocarSenha(b: Banco, eu: Eu, atual: string, nova: string, token: string): Promise<void> {
  const u = (await b.query('SELECT senha_hash FROM usuarios WHERE id=$1', [eu.id])).rows[0];
  if (!(await conferir(atual, u?.senha_hash))) throw new ErroPedido(400, 'A senha atual não confere.');
  if (atual === nova) throw new ErroPedido(400, 'Escolha uma senha diferente da atual.');
  // Só troca a senha que foi conferida: não desfaz uma redefinição feita nesse meio-tempo.
  const r = await b.query('UPDATE usuarios SET senha_hash=$2, trocar_senha=false WHERE id=$1 AND senha_hash=$3 AND ativo', [eu.id, await gerarHash(nova), u.senha_hash]);
  if (!r.rowCount) throw new ErroPedido(409, 'Sua senha foi redefinida agora há pouco. Entre de novo.');
  await b.query('DELETE FROM sessoes WHERE usuario_id=$1 AND token_hash<>$2', [eu.id, hmac('sessao', token)]);
}

// --- gestão: ninguém concede, edita ou desativa acima do que ele mesmo pode ---

const cobre = (eu: Eu, outras: Permissao[]) => outras.every((p) => eu.permissoes.includes(p));
function exigirAlcance(eu: Eu, alvo: Permissao[], protegido = false): void {
  if (!cobre(eu, alvo) || (protegido && !cobre(eu, Object.values(TELAS).map((t) => t.exige)))) throw new ErroPedido(403, 'Este perfil tem permissões que você não tem.');
}
async function lerPerfil(b: Executor, id: string) {
  const p = (await b.query('SELECT * FROM perfis WHERE id=$1 FOR SHARE', [id])).rows[0];
  if (!p) throw new ErroPedido(404, 'Perfil não encontrado.');
  return p;
}
async function lerUsuario(b: Executor, id: string) {
  const u = (await b.query(`${COM_PERFIL} WHERE u.id=$1 FOR UPDATE OF u`, [id])).rows[0];
  if (!u) throw new ErroPedido(404, 'Usuário não encontrado.');
  return u;
}
/** Conversa com quem não pode mais atender volta para a fila; senão o associado ficaria falando sozinho. */
const soltarConversas = (b: Executor) => b.query(`UPDATE conversas c SET status='fila', atendente=NULL, atendente_id=NULL, assumida_em=NULL
  FROM usuarios u JOIN perfis p ON p.id=u.perfil_id
  WHERE c.status='humano' AND u.id=c.atendente_id AND NOT (u.ativo AND (p.protegido OR 'conversas.atender'=ANY(p.permissoes)))`);
const repetido = (msg: string) => (e: unknown): never => { if ((e as { code?: string }).code === '23505') throw new ErroPedido(409, msg); throw e; };

export const listarUsuarios = async (b: Banco) => (await b.query(`SELECT u.id, u.nome, u.email, u.ativo, u.trocar_senha AS "trocarSenha", u.ultimo_acesso AS "ultimoAcesso",
    json_build_object('id', p.id, 'nome', p.nome, 'cor', p.cor) AS perfil FROM usuarios u JOIN perfis p ON p.id=u.perfil_id ORDER BY u.ativo DESC, lower(u.nome)`)).rows;

export interface DadosUsuario { nome: string; email: string; perfilId: string; ativo: boolean }
export async function criarUsuario(b: Banco, eu: Eu, d: Omit<DadosUsuario, 'ativo'>): Promise<{ id: string; senha: string }> {
  const senha = senhaTemporaria(), hash = await gerarHash(senha);
  return transacao(b, async (t) => {
    const p = await lerPerfil(t, d.perfilId);
    exigirAlcance(eu, permissoesDe(p), p.protegido);
    const r = await t.query('INSERT INTO usuarios (nome, email, senha_hash, perfil_id, trocar_senha) VALUES ($1,$2,$3,$4,true) RETURNING id', [d.nome, d.email, hash, d.perfilId])
      .catch(repetido('Já existe alguém com este e-mail.'));
    return { id: r.rows[0].id, senha };
  });
}

export const editarUsuario = (b: Banco, eu: Eu, id: string, d: DadosUsuario) => transacao(b, async (t) => {
  await t.query('SELECT 1 FROM perfis WHERE protegido FOR UPDATE'); // dois administradores não se desativam ao mesmo tempo
  const u = await lerUsuario(t, id), p = await lerPerfil(t, d.perfilId);
  exigirAlcance(eu, permissoesDe(u), u.protegido);
  exigirAlcance(eu, permissoesDe(p), p.protegido);
  if (id === eu.id && (!d.ativo || d.perfilId !== u.perfil_id)) throw new ErroPedido(400, 'Você não pode desativar a si mesmo nem trocar o próprio perfil.');
  await t.query('UPDATE usuarios SET nome=$2, email=$3, perfil_id=$4, ativo=$5 WHERE id=$1', [id, d.nome, d.email, d.perfilId, d.ativo]).catch(repetido('Já existe alguém com este e-mail.'));
  if (!(await t.query('SELECT 1 FROM usuarios u JOIN perfis p ON p.id=u.perfil_id WHERE p.protegido AND u.ativo LIMIT 1')).rowCount) throw new ErroPedido(409, 'É preciso ter pelo menos um administrador ativo.');
  if (!d.ativo) await t.query('DELETE FROM sessoes WHERE usuario_id=$1', [id]);
  await soltarConversas(t);
});

export async function redefinirSenha(b: Banco, eu: Eu | null, id: string): Promise<string> {
  const senha = senhaTemporaria(), hash = await gerarHash(senha);
  await transacao(b, async (t) => {
    const u = await lerUsuario(t, id);
    if (eu) exigirAlcance(eu, permissoesDe(u), u.protegido);
    await t.query('UPDATE usuarios SET senha_hash=$2, trocar_senha=true WHERE id=$1', [id, hash]);
    await t.query('DELETE FROM sessoes WHERE usuario_id=$1', [id]);
  });
  return senha;
}

export const listarPerfis = async (b: Banco) => (await b.query(`SELECT p.*, count(u.id)::int AS usuarios FROM perfis p LEFT JOIN usuarios u ON u.perfil_id=p.id GROUP BY p.id ORDER BY p.protegido DESC, lower(p.nome)`)).rows
  .map((p) => ({ id: p.id, nome: p.nome, descricao: p.descricao, cor: p.cor, permissoes: permissoesDe(p), inicio: p.inicio, protegido: p.protegido, usuarios: p.usuarios }));

export interface DadosPerfil { nome: string; descricao: string; cor: string; permissoes: string[]; inicio: string }
function conferirPerfil(eu: Eu, d: DadosPerfil): Permissao[] {
  const permissoes = normalizar(d.permissoes);
  if (!permissoes.length) throw new ErroPedido(400, 'Escolha pelo menos uma permissão.');
  if (telaInicial(d.inicio, permissoes) !== d.inicio) throw new ErroPedido(400, 'A tela inicial precisa ser uma que o perfil possa abrir.');
  exigirAlcance(eu, permissoes);
  return permissoes;
}
export async function criarPerfil(b: Banco, eu: Eu, d: DadosPerfil): Promise<string> {
  const permissoes = conferirPerfil(eu, d);
  return (await b.query('INSERT INTO perfis (nome, descricao, cor, permissoes, inicio) VALUES ($1,$2,$3,$4,$5) RETURNING id', [d.nome, d.descricao, d.cor, permissoes, d.inicio])
    .catch(repetido('Já existe um perfil com este nome.'))).rows[0].id;
}
async function perfilEditavel(t: Executor, eu: Eu, id: string) {
  const p = (await t.query('SELECT * FROM perfis WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!p) throw new ErroPedido(404, 'Perfil não encontrado.');
  if (p.protegido) throw new ErroPedido(409, 'O perfil Administrador é fixo, para nunca faltar quem administre.');
  if (id === eu.perfil.id) throw new ErroPedido(400, 'Você não pode alterar o perfil que está usando.');
  exigirAlcance(eu, permissoesDe(p));
}
export const editarPerfil = (b: Banco, eu: Eu, id: string, d: DadosPerfil) => transacao(b, async (t) => {
  await perfilEditavel(t, eu, id);
  const permissoes = conferirPerfil(eu, d);
  await t.query('UPDATE perfis SET nome=$2, descricao=$3, cor=$4, permissoes=$5, inicio=$6 WHERE id=$1', [id, d.nome, d.descricao, d.cor, permissoes, d.inicio]).catch(repetido('Já existe um perfil com este nome.'));
  await soltarConversas(t);
});
export const apagarPerfil = (b: Banco, eu: Eu, id: string) => transacao(b, async (t) => {
  await perfilEditavel(t, eu, id);
  if ((await t.query('SELECT 1 FROM usuarios WHERE perfil_id=$1 LIMIT 1', [id])).rowCount) throw new ErroPedido(409, 'Há pessoas com este perfil. Mude o perfil delas antes.');
  await t.query('DELETE FROM perfis WHERE id=$1', [id]);
});
