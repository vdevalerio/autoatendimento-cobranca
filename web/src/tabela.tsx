import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { podeAnimar } from './movimento.ts';
import { Icone } from './pecas.tsx';

type Valor = string | number | null;
export interface Coluna<T> {
  id: string;
  titulo: ReactNode;
  /** Nome em texto, para o celular, o filtro e o leitor de tela, quando o título não é texto. */
  nome?: string;
  /** Valor bruto, nunca o texto formatado. Sem ele, a coluna não ordena. */
  valor?: (x: T) => Valor;
  /** Categoria da linha. Com ela, a coluna ganha um filtro. */
  filtro?: (x: T) => string;
  celula?: (x: T) => ReactNode;
  numero?: boolean;
}
interface Props<T> {
  titulo: string; itens: T[]; colunas: Coluna<T>[]; chave: (x: T) => string;
  /** Texto em que a busca procura. Sem ele, não há campo de busca. */
  busca?: (x: T) => string;
  dicaBusca?: string; ordem?: string; classe?: string; classeLinha?: (x: T) => string; vazio?: string;
  /** Tabela de apoio: não mexe no endereço, que é da tabela principal da tela. */
  apoio?: boolean;
}

const comparar = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' }).compare;
export const semAcento = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** `-coluna` é decrescente. Vazio vai sempre para o fim. */
export function ordenar<T>(l: T[], ordem: string, valorDe: (id: string) => ((x: T) => Valor) | undefined): T[] {
  const desce = ordem.startsWith('-'), v = valorDe(desce ? ordem.slice(1) : ordem);
  if (!v) return l;
  return [...l].sort((a, b) => {
    const x = v(a), y = v(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : comparar(String(x), String(y));
    return desce ? -r : r;
  });
}
/** 1 … 4 5 6 … 20: as pontas, a atual e as vizinhas. O zero marca o salto. */
export function paginasVisiveis(atual: number, total: number): number[] {
  const l = [...new Set([1, atual - 1, atual, atual + 1, total])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return l.flatMap((p, i) => { const antes = l[i - 1] ?? p; return p - antes === 2 ? [p - 1, p] : p - antes > 2 ? [0, p] : [p]; });
}

export function Paginador({ pagina, total, ir }: { pagina: number; total: number; ir: (p: number) => void }) {
  if (total < 2) return null;
  return (
    <nav className="paginador" aria-label="Páginas">
      <button type="button" className="icone" aria-label="Página anterior" disabled={pagina === 1} onClick={() => ir(pagina - 1)}><Icone nome="voltar" /></button>
      {paginasVisiveis(pagina, total).map((p, i) => (p ? <button key={p} type="button" className="numero" aria-label={`Página ${p}`} aria-current={p === pagina ? 'page' : undefined} onClick={() => ir(p)}>{p}</button> : <span key={`salto${i}`} aria-hidden="true">…</span>))}
      <button type="button" className="icone virado" aria-label="Próxima página" disabled={pagina === total} onClick={() => ir(pagina + 1)}><Icone nome="voltar" /></button>
    </nav>
  );
}

const TAMANHOS = [10, 25, 50, 100];
const SEM_PAGINAS = 10; // lista curta aparece inteira: partir dez linhas em duas páginas só atrapalha

/** Tabela do sistema: busca, filtro, ordem e páginas, tudo guardado no endereço. Uma por tela. */
export function Tabela<T>({ titulo, itens, colunas, chave, busca, dicaBusca = 'Buscar', ordem: inicial = '', classe = '', classeLinha, vazio = 'Nada por aqui ainda.', apoio = false }: Props<T>) {
  const [q0] = useState(() => new URLSearchParams(apoio ? '' : location.search));
  const [termo, setTermo] = useState(q0.get('busca') ?? '');
  const [ordem, setOrdem] = useState(q0.get('ordem') ?? inicial);
  const [filtros, setFiltros] = useState<Record<string, string>>(() => Object.fromEntries(colunas.flatMap((c) => { const v = c.filtro && q0.get(c.id); return v ? [[c.id, v]] : []; })));
  const [por, setPor] = useState(() => { const n = Number(q0.get('por')); return TAMANHOS.includes(n) ? n : 0; }); // 0: o que couber na tela
  const [cabe, setCabe] = useState(10);
  const [pedida, setPedida] = useState(() => Math.max(1, Math.trunc(Number(q0.get('pagina'))) || 1));
  const corpo = useRef<HTMLTableSectionElement>(null), rodape = useRef<HTMLElement>(null);

  const opcoes = useMemo(() => colunas.filter((c) => c.filtro).map((c) => ({ c, valores: [...new Set(itens.map(c.filtro!))].sort(comparar) })), [itens, colunas]);
  const lista = useMemo(() => {
    const t = semAcento(termo.trim());
    const l = itens.filter((x) => (!t || !busca || semAcento(busca(x)).includes(t)) && colunas.every((c) => !filtros[c.id] || !c.filtro || c.filtro(x) === filtros[c.id]));
    return ordenar(l, ordem, (id) => colunas.find((c) => c.id === id)?.valor);
  }, [itens, colunas, termo, filtros, ordem, busca]);
  const tamanho = por || (lista.length <= SEM_PAGINAS ? SEM_PAGINAS : cabe);
  const paginas = Math.max(1, Math.ceil(lista.length / tamanho)), pagina = Math.min(pedida, paginas), de = (pagina - 1) * tamanho;
  const visiveis = lista.slice(de, de + tamanho);
  const filtrado = !!termo.trim() || Object.values(filtros).some(Boolean);

  useEffect(() => {
    if (apoio) return;
    const q = new URLSearchParams(location.search);
    const por_ = (k: string, v: string) => { if (v) q.set(k, v); else q.delete(k); };
    por_('busca', termo.trim()); por_('ordem', ordem === inicial ? '' : ordem); por_('por', por ? String(por) : ''); por_('pagina', pagina > 1 ? String(pagina) : '');
    for (const c of colunas) if (c.filtro) por_(c.id, filtros[c.id] ?? '');
    const novo = q.size ? `?${q}` : '';
    if (novo !== location.search) history.replaceState(null, '', location.pathname + novo);
  }, [termo, ordem, por, pagina, filtros, colunas, inicial, apoio]);

  // quantas linhas cabem sem rolar: mede uma linha e o espaço até o fim da área
  const temLinha = visiveis.length > 0;
  useLayoutEffect(() => {
    if (corpo.current?.closest('dialog')) return setCabe(10); // na janela quem rola é o miolo
    const area = corpo.current?.closest('main');
    if (por || !area || !temLinha) return;
    const medir = () => {
      const linha = corpo.current?.rows[0]?.offsetHeight;
      if (!linha) return;
      if (innerWidth < 720) return setCabe(10); // no celular a linha vira ficha e rolar é o gesto natural
      const alto = Math.min(area.clientHeight, innerHeight);
      const topo = corpo.current!.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop;
      const sobra = alto - topo - (rodape.current?.offsetHeight ?? 60) - parseFloat(getComputedStyle(area).paddingBottom);
      // tabela que começa no fim da tela usa a altura que terá depois de rolar até ela
      const livre = sobra < linha * 5 ? alto - 220 : sobra;
      setCabe(Math.min(100, Math.max(5, Math.floor(livre / linha))));
    };
    medir();
    const o = new ResizeObserver(medir); o.observe(area);
    return () => o.disconnect();
  }, [por, temLinha]);

  // a linha desliza do lugar antigo para o novo: dá para seguir com os olhos o que a ordem mudou
  const lugares = useRef(new Map<string, number>()), marca = useRef('');
  const vista = [ordem, pagina, tamanho, termo, ...Object.values(filtros)].join('|');
  useLayoutEffect(() => {
    const novos = new Map<string, number>(), mudou = marca.current !== '' && marca.current !== vista && podeAnimar();
    for (const l of corpo.current?.rows ?? []) {
      const k = l.dataset.k!, y = l.offsetTop, antes = lugares.current.get(k);
      novos.set(k, y);
      if (!mudou || antes === y) continue;
      l.animate(antes === undefined ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${antes - y}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    lugares.current = novos; marca.current = vista;
  });

  const nome = (c: Coluna<T>) => c.nome ?? String(c.titulo);
  const alternar = (id: string) => { setOrdem(ordem === id ? `-${id}` : ordem === `-${id}` ? '' : id); setPedida(1); };
  const limpar = () => { setTermo(''); setFiltros({}); setPedida(1); };
  return (
    <>
      {(busca || opcoes.length > 0) && <div className="ferramentas" role="search" aria-label={`Filtrar: ${titulo}`}>
        {busca && <label className="busca"><Icone nome="busca" /><input type="search" placeholder={dicaBusca} aria-label={dicaBusca} value={termo} onChange={(e) => { setTermo(e.target.value); setPedida(1); }} /></label>}
        {opcoes.map(({ c, valores }) => <label key={c.id} className="filtro">{nome(c)}<select value={filtros[c.id] ?? ''} onChange={(e) => { setFiltros({ ...filtros, [c.id]: e.target.value }); setPedida(1); }}><option value="">Todos</option>{filtros[c.id] && !valores.includes(filtros[c.id]!) && <option>{filtros[c.id]}</option>}{valores.map((v) => <option key={v}>{v}</option>)}</select></label>)}
        <label className="filtro so-celular">Ordem<select value={ordem} onChange={(e) => { setOrdem(e.target.value); setPedida(1); }}><option value="">Original</option>{colunas.filter((c) => c.valor).flatMap((c) => [<option key={c.id} value={c.id}>{nome(c)}, crescente</option>, <option key={`-${c.id}`} value={`-${c.id}`}>{nome(c)}, decrescente</option>])}</select></label>
        {filtrado && <button type="button" className="botao pequeno fantasma" onClick={limpar}>Limpar</button>}
      </div>}
      <div className="rolagem" tabIndex={0} role="region" aria-label={titulo}>
        <table className={`dados ${classe}`}>
          <caption className="oculto">{titulo}</caption>
          <thead><tr>{colunas.map((c) => { const ativa = ordem === c.id || ordem === `-${c.id}`; return (
            <th key={c.id} scope="col" className={c.numero ? 'valor' : ''} aria-sort={ativa ? (ordem[0] === '-' ? 'descending' : 'ascending') : undefined}>
              {c.valor ? <button type="button" className="ordenar" onClick={() => alternar(c.id)}>{c.titulo}<svg className="ic seta" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14 M6 11l6-6 6 6" /></svg></button> : c.titulo}
            </th>); })}</tr></thead>
          <tbody ref={corpo}>{visiveis.map((x) => (
            <tr key={chave(x)} data-k={chave(x)} className={classeLinha?.(x)}>{colunas.map((c, i) => {
              const dentro = c.celula ? c.celula(x) : c.valor?.(x);
              return i === 0 ? <th key={c.id} scope="row">{dentro}</th> : <td key={c.id} className={c.numero ? 'valor' : c.id === 'acoes' ? 'fim' : ''} data-rotulo={c.id === 'acoes' ? undefined : nome(c)}>{dentro}</td>;
            })}</tr>))}</tbody>
        </table>
      </div>
      {!visiveis.length && <div className="vaga centro"><p className="menor">{filtrado ? 'Nada encontrado com estes filtros.' : vazio}</p>{filtrado && <button type="button" className="discreto" onClick={limpar}>Limpar filtros</button>}</div>}
      <footer className="pe-tabela" ref={rodape}>
        <p className="menor" role="status">{lista.length ? `${de + 1} a ${de + visiveis.length} de ${lista.length}` : '0 resultados'}{filtrado && `, filtrado de ${itens.length}`}</p>
        <Paginador pagina={pagina} total={paginas} ir={setPedida} />
        {itens.length > SEM_PAGINAS && <label className="filtro">Por página<select value={por} onChange={(e) => { const n = Number(e.target.value); setPor(n); setPedida(Math.floor(de / (n || cabe)) + 1); }}><option value={0}>O que couber</option>{TAMANHOS.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
      </footer>
    </>
  );
}
