import { readFile } from 'node:fs/promises';
import { ErroPedido } from './conversa/conversa.ts';
import type { RotaDoSistema } from './registro.ts';

/** O texto é lido do arquivo a cada pedido, nunca copiado: a tela mostra sempre o que está no repositório. */
interface Documento { id: string; titulo: string; arquivo: string }
/** Só o Administrador lê. DECISOES.md e CORTES.md ficam de fora de propósito: citam documento interno e pontos fracos. */
const DOCUMENTOS: Documento[] = [
  { id: 'visao-geral', titulo: 'Visão geral', arquivo: 'README.md' },
  { id: 'avaliacao', titulo: 'Avaliação do agente', arquivo: 'EVALS.md' },
  { id: 'uso-de-ia', titulo: 'Uso de IA', arquivo: 'ia-log/README.md' },
  { id: 'operacao', titulo: 'Operação', arquivo: 'documentacao/operacao.md' },
  { id: 'seguranca', titulo: 'Segurança e dados', arquivo: 'documentacao/seguranca.md' },
  { id: 'arquitetura', titulo: 'Arquitetura', arquivo: 'documentacao/arquitetura.md' },
];
const ler = async (d: Documento): Promise<string | null> => readFile(new URL(`../${d.arquivo}`, import.meta.url), 'utf8').catch(() => null);

async function indice() {
  const l = await Promise.all(DOCUMENTOS.map(async (d) => ({ id: d.id, titulo: d.titulo, arquivo: d.arquivo, existe: (await ler(d)) !== null })));
  return l.filter((d) => d.existe).map(({ existe, ...d }) => d);
}
async function abrir(id: string) {
  const d = DOCUMENTOS.find((x) => x.id === id), texto = d && (await ler(d));
  if (!d || !texto) throw new ErroPedido(404, 'Documento não encontrado.');
  return { id, titulo: d.titulo, texto };
}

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
  ['Documentação', ['admin/documentacao']],
  ['Simulador de mensagens', ['demo']],
];
const OUTRAS = 'Outras rotas';
const grupoDe = (rota: string) => GRUPOS.find(([, l]) => l.some((x) => rota === `/api/${x}` || rota.startsWith(`/api/${x}/`)))?.[0] ?? OUTRAS;

export const indiceInterno = async () => [...(await indice()), { id: 'rotas', titulo: 'Rotas e registro', arquivo: '' }];
export async function abrirInterno(id: string, rotas: RotaDoSistema[]) {
  if (id !== 'rotas') return abrir(id);
  const ordem = [...rotas].sort((a, b) => a.rota.localeCompare(b.rota) || a.metodo.localeCompare(b.metodo)), nomes = [...GRUPOS.map(([g]) => g), OUTRAS];
  const partes = nomes.flatMap((g) => {
    const l = ordem.filter((r) => grupoDe(r.rota) === g);
    return l.length ? [`## ${g} · ${l.length} ${l.length === 1 ? 'rota' : 'rotas'}`, '', '| Método | Rota | O que fica no registro de ações |', '|---|---|---|', ...l.map((r) => `| ${r.metodo} | \`${r.rota}\` | ${r.registro || 'Só leitura'} |`), ''] : [];
  });
  return { id, titulo: 'Rotas e registro', texto: ['# Rotas e registro', '', 'Lista montada pelo próprio servidor quando ele sobe. O servidor não sobe se uma rota que muda dados não disser como é registrada.', '', ...partes].join('\n') };
}
