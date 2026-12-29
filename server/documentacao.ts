import { readFile } from 'node:fs/promises';
import { ErroPedido } from './conversa/conversa.ts';
import type { RotaDoSistema } from './registro.ts';

/** O texto é lido do arquivo a cada pedido, nunca copiado: a tela mostra sempre o que está no repositório. */
interface Documento { id: string; titulo: string; arquivo: string }
const PUBLICOS: Documento[] = [
  { id: 'visao-geral', titulo: 'Visão geral', arquivo: 'README.md' },
  { id: 'decisoes', titulo: 'Decisões', arquivo: 'DECISOES.md' },
  { id: 'avaliacao', titulo: 'Avaliação do agente', arquivo: 'EVALS.md' },
  { id: 'cortes', titulo: 'O que ficou de fora', arquivo: 'CORTES.md' },
  { id: 'uso-de-ia', titulo: 'Uso de IA', arquivo: 'ia-log/README.md' },
];
const INTERNOS: Documento[] = [
  { id: 'operacao', titulo: 'Operação', arquivo: 'documentacao/operacao.md' },
  { id: 'seguranca', titulo: 'Segurança e dados', arquivo: 'documentacao/seguranca.md' },
  { id: 'arquitetura', titulo: 'Arquitetura', arquivo: 'documentacao/arquitetura.md' },
];
const ler = async (d: Documento): Promise<string | null> => readFile(new URL(`../${d.arquivo}`, import.meta.url), 'utf8').catch(() => null);

async function indice(docs: Documento[]) {
  const l = await Promise.all(docs.map(async (d) => ({ id: d.id, titulo: d.titulo, arquivo: d.arquivo, existe: (await ler(d)) !== null })));
  return l.filter((d) => d.existe).map(({ existe, ...d }) => d);
}
async function abrir(docs: Documento[], id: string) {
  const d = docs.find((x) => x.id === id), texto = d && (await ler(d));
  if (!d || !texto) throw new ErroPedido(404, 'Documento não encontrado.');
  return { id, titulo: d.titulo, texto };
}

export const indicePublico = () => indice(PUBLICOS);
/** Na página aberta, o e-mail de entrada da equipe não aparece: é metade do que alguém precisa para tentar entrar. */
export const abrirPublico = async (id: string) => { const d = await abrir(PUBLICOS, id); return { ...d, texto: d.texto.replace(/`?[\w.-]+@associacao\.local`?/g, 'e-mail da equipe') }; };

/** Grupo de cada rota pelo começo do endereço. Rota nova sem grupo aparece em "Outras rotas". */
const GRUPOS: [string, string[]][] = [
  ['Entrada e sessão', ['entrar', 'sair', 'eu']],
  ['Conversa do associado', ['conversa', 'conversas', 'anexos', 'boletos']],
  ['Atendimento da equipe', ['painel']],
  ['Equipe e perfis', ['usuarios', 'perfis']],
  ['Inteligência artificial', ['admin/ia', 'admin/etapas', 'admin/audio', 'admin/comprovante']],
  ['Modelos locais', ['admin/modelos']],
  ['Canais', ['canais', 'admin/canais']],
  ['Acompanhamento do sistema', ['admin/metricas', 'notificacoes', 'registros', 'saude']],
  ['Documentação', ['documentacao', 'admin/documentacao']],
  ['Simulador de mensagens', ['demo']],
];
const OUTRAS = 'Outras rotas';
const grupoDe = (rota: string) => GRUPOS.find(([, l]) => l.some((x) => rota === `/api/${x}` || rota.startsWith(`/api/${x}/`)))?.[0] ?? OUTRAS;

export const indiceInterno = async () => [...(await indice(INTERNOS)), { id: 'rotas', titulo: 'Rotas e registro', arquivo: '' }];
export async function abrirInterno(id: string, rotas: RotaDoSistema[]) {
  if (id !== 'rotas') return abrir(INTERNOS, id);
  const ordem = [...rotas].sort((a, b) => a.rota.localeCompare(b.rota) || a.metodo.localeCompare(b.metodo)), nomes = [...GRUPOS.map(([g]) => g), OUTRAS];
  const partes = nomes.flatMap((g) => {
    const l = ordem.filter((r) => grupoDe(r.rota) === g);
    return l.length ? [`## ${g} · ${l.length} ${l.length === 1 ? 'rota' : 'rotas'}`, '', '| Método | Rota | O que fica no registro de ações |', '|---|---|---|', ...l.map((r) => `| ${r.metodo} | \`${r.rota}\` | ${r.registro || 'Só leitura'} |`), ''] : [];
  });
  return { id, titulo: 'Rotas e registro', texto: ['# Rotas e registro', '', 'Lista montada pelo próprio servidor quando ele sobe. O servidor não sobe se uma rota que muda dados não disser como é registrada.', '', ...partes].join('\n') };
}
