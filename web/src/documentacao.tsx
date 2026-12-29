import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.ts';
import { Escudo } from './entrada.tsx';
import { ancora, blocos, secoes, texto, titulos } from './markdown.tsx';
import { ir, Link, useCaminho } from './navegar.tsx';
import type { PropsTela } from './painel/casca.tsx';
import { Falha } from './pecas.tsx';
import { BotaoTema } from './tema.tsx';

interface Item { id: string; titulo: string; arquivo: string }
interface Aberto { id: string; titulo: string; texto: string }
/** Com menos seções que isto, recolher só esconderia texto curto. */
const MIN_SECOES = 3;
/** A partir daqui o documento é de consulta: abre recolhido, para a lista de seções caber na tela. */
const MUITAS = 8;
const abrirAte = (id: string) => { const e = id && document.getElementById(decodeURIComponent(id)); for (let d = e && e.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; return e; };
const mensagem = (e: unknown) => (e as Error).message;

/** Índice à esquerda, texto à direita. A mesma peça serve à página pública e à do administrador. */
function Leitor({ fonte, base, id, aoErro = mensagem }: { fonte: string; base: string; id: string; aoErro?: (e: unknown) => string }) {
  const [lista, setLista] = useState<Item[] | null>(null);
  const [doc, setDoc] = useState<Aberto | null>(null);
  const [erro, setErro] = useState('');
  const escolhido = id || lista?.[0]?.id;
  const carregar = useCallback(async () => {
    setErro('');
    try { const l = await api<Item[]>(fonte), qual = id || l[0]?.id; setLista(l); setDoc(qual ? await api<Aberto>(`${fonte}/${encodeURIComponent(qual)}`) : null); } catch (e) { setErro(aoErro(e)); }
  }, [fonte, id, aoErro]);
  useEffect(() => { void carregar(); }, [carregar]);
  const [todas, setTodas] = useState(false);
  const artigo = useRef<HTMLElement>(null);
  const abas = () => [...(artigo.current?.querySelectorAll<HTMLDetailsElement>('.secoes > details') ?? [])];
  const contar = useCallback(() => setTodas(abas().every((d) => d.open)), []);
  const pronto = doc && doc.id === escolhido ? doc : null;
  useEffect(() => {
    if (!pronto) return;
    document.title = `${pronto.titulo} · Documentação`;
    const alvo = abrirAte(location.hash.slice(1));
    if (alvo) alvo.scrollIntoView(); else { scrollTo(0, 0); document.querySelector('.texto-doc')?.closest('main')?.scrollTo(0, 0); }
  }, [pronto]);
  // link entre documentos abre aqui mesmo; arquivo que não faz parte da lista vira texto comum
  const destino = useCallback((e: string) => {
    if (/^(https?:|#)/.test(e)) return e;
    const [arquivo, secao] = e.replace(/^\.?\//, '').split('#'), d = lista?.find((x) => x.arquivo && x.arquivo === arquivo);
    return d ? `${base}/${d.id}${secao ? `#${secao}` : ''}` : null;
  }, [lista, base]);
  const { inicio, partes: grupos } = useMemo(() => secoes(pronto?.texto ?? ''), [pronto]);
  const recolhe = grupos.length >= MIN_SECOES;
  const corpo = useMemo(() => pronto && (!recolhe ? blocos(pronto.texto, destino) : <>
    {blocos(inicio, destino)}
    <div className="secoes" key={pronto.id}>{grupos.map((g) => (
      <details key={g.titulo} open={grupos.length < MUITAS} onToggle={contar}><summary><h2 id={ancora(g.titulo)}>{texto(g.titulo, destino)}</h2></summary><div>{blocos(g.texto, destino)}</div></details>))}</div>
  </>), [pronto, destino, inicio, grupos, recolhe]);
  const partes = useMemo(() => (pronto ? titulos(pronto.texto) : []), [pronto]);
  if (erro) return <Falha texto={erro} tentar={carregar} />;
  return (
    <div className="documentacao">
      <nav aria-label="Documentos">
        <ul>{lista?.map((d) => <li key={d.id}><Link href={`${base}/${d.id}`} aria-current={d.id === escolhido ? 'page' : undefined}>{d.titulo}</Link></li>)}</ul>
        {partes.length > 1 && <details className="partes" open={innerWidth >= 900}><summary>Neste documento</summary><ul>{partes.map((p) => <li key={p.id}><a href={`#${p.id}`} onClick={() => abrirAte(p.id)}>{p.texto}</a></li>)}</ul></details>}
      </nav>
      <article ref={artigo} className="texto-doc" onClick={(e) => { const a = (e.target as Element).closest('a'), h = a?.getAttribute('href'); if (h?.startsWith('#')) abrirAte(h.slice(1)); if (h?.startsWith(`${base}/`) && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); ir(h); } }}>
        {recolhe && <button type="button" className="botao fantasma pequeno abre-tudo" onClick={() => abas().forEach((d) => { d.open = !todas; })}>{todas ? 'Recolher tudo' : 'Abrir tudo'}</button>}
        {corpo ?? <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div>}
      </article>
    </div>
  );
}

const idDe = (caminho: string, base: string) => { try { return decodeURIComponent(caminho.slice(base.length + 1)); } catch { return ''; } };
export function DocumentacaoPublica() {
  const id = idDe(useCaminho(), '/documentacao');
  return (
    <div className="pagina-publica">
      <header><Link href="/" className="marca"><Escudo /><span>Documentação do projeto</span></Link><span className="lado"><BotaoTema /><Link className="botao pequeno fantasma" href="/">Entrar</Link></span></header>
      <main className="pagina larga"><Leitor fonte="/api/documentacao" base="/documentacao" id={id} /></main>
    </div>
  );
}
export function DocumentacaoInterna({ aoErro }: PropsTela) {
  const id = idDe(useCaminho(), '/painel/documentacao');
  return (
    <main className="pagina larga">
      <header className="cabecalho"><div><p>Documentação interna: só o perfil Administrador abre esta área. A parte aberta a todos está em <Link href="/documentacao">Documentação do projeto</Link>.</p></div></header>
      <Leitor fonte="/api/admin/documentacao" base="/painel/documentacao" id={id} aoErro={aoErro} />
    </main>
  );
}
