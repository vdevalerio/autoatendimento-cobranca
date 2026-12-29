/** Catálogo do que o sistema sabe proteger. Fica no código porque cada item corresponde a uma rota; os perfis que combinam estes itens ficam no banco. */
export const PERMISSOES = {
  'conversas.ver': { grupo: 'Atendimento', nome: 'Ver conversas', descricao: 'Abre a fila, o histórico, os anexos e os débitos do associado.' },
  'conversas.atender': { grupo: 'Atendimento', nome: 'Atender', descricao: 'Assume, responde, devolve ao assistente e encerra. Inclui ver conversas.' },
  'indicadores.ver': { grupo: 'Gestão', nome: 'Ver indicadores', descricao: 'Custo, tempo de resposta e volume dos últimos 7 dias.' },
  'canais.configurar': { grupo: 'Gestão', nome: 'Configurar canais', descricao: 'Liga e desliga serviços de mensageria e troca as credenciais.' },
  'ia.configurar': { grupo: 'Gestão', nome: 'Configurar a IA', descricao: 'Troca provedor, modelo e chave, e baixa, troca e apaga os modelos locais.' },
  'usuarios.gerenciar': { grupo: 'Acesso', nome: 'Gerenciar equipe', descricao: 'Cria e desativa usuários e redefine senhas.' },
  'perfis.gerenciar': { grupo: 'Acesso', nome: 'Gerenciar perfis', descricao: 'Cria perfis e escolhe o que cada um pode fazer.' },
} as const;
export type Permissao = keyof typeof PERMISSOES;
export const TODAS = Object.keys(PERMISSOES) as Permissao[];

export const TELAS = {
  chamados: { nome: 'Chamados', exige: 'conversas.ver' },
  indicadores: { nome: 'Indicadores', exige: 'indicadores.ver' },
  canais: { nome: 'Canais', exige: 'canais.configurar' },
  ia: { nome: 'Inteligência artificial', exige: 'ia.configurar' },
  modelos: { nome: 'Modelos', exige: 'ia.configurar' },
  equipe: { nome: 'Equipe', exige: 'usuarios.gerenciar' },
  perfis: { nome: 'Perfis de acesso', exige: 'perfis.gerenciar' },
} as const satisfies Record<string, { nome: string; exige: Permissao }>;
export type Tela = keyof typeof TELAS;
export const CORES = ['azul', 'violeta', 'verde', 'ambar', 'rosa', 'cinza'] as const;

/** Ignora o que não existe mais no catálogo e completa o que uma permissão implica. */
export function normalizar(lista: readonly string[]): Permissao[] {
  const s = new Set(lista);
  if (s.has('conversas.atender')) s.add('conversas.ver');
  return TODAS.filter((p) => s.has(p));
}
export const permissoesDe = (p: { protegido: boolean; permissoes: string[] }) => (p.protegido ? [...TODAS] : normalizar(p.permissoes));
/** A tela escolhida no perfil ou, se ele perdeu o acesso a ela, a primeira permitida. */
export function telaInicial(inicio: string, permissoes: Permissao[]): Tela | null {
  const abre = (t: Tela) => permissoes.includes(TELAS[t].exige);
  if (inicio in TELAS && abre(inicio as Tela)) return inicio as Tela;
  return (Object.keys(TELAS) as Tela[]).find(abre) ?? null;
}
