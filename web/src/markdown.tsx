import type { ReactNode } from 'react';

/** O tanto de Markdown que os documentos do projeto usam. Vira elementos do React, nunca HTML solto: nada do texto é executado. */
export const ancora = (t: string) => t.replace(/[`*]/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export type Destino = (endereco: string) => string | null;
const INLINE = /(`+)(.+?)\1|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)<>]*[^\s)<>.,;:])|\*([^*\s][^*]*)\*/;

export function texto(t: string, destino: Destino): ReactNode[] {
  const saida: ReactNode[] = [];
  for (let resto = t, i = 0; resto; i++) {
    const m = INLINE.exec(resto);
    if (!m) { saida.push(resto); break; }
    if (m.index) saida.push(resto.slice(0, m.index));
    if (m[2]) saida.push(<code key={i}>{m[2]}</code>);
    else if (m[3]) saida.push(<strong key={i}>{texto(m[3], destino)}</strong>);
    else if (m[4]) { const para = destino(m[5]!); saida.push(para ? <a key={i} href={para} {...(/^https?:/.test(para) ? { target: '_blank', rel: 'noreferrer' } : {})}>{texto(m[4], destino)}</a> : <span key={i}>{texto(m[4], destino)}</span>); }
    else if (m[6]) saida.push(<a key={i} href={m[6]} target="_blank" rel="noreferrer">{m[6]}</a>);
    else if (m[7]) saida.push(<em key={i}>{texto(m[7], destino)}</em>);
    resto = resto.slice(m.index + m[0].length);
  }
  return saida;
}
const celulas = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/, TITULO = /^(#{1,6})\s+(.*)$/;
const abreBloco = (l: string, seguinte = '') => TITULO.test(l) || ITEM.test(l) || /^\s*```/.test(l) || l.startsWith('>') || /^---+\s*$/.test(l) || (l.trim().startsWith('|') && /^[\s|:-]+$/.test(seguinte));

export const titulos = (md: string) => { let cerca = false; return md.split('\n').flatMap((l) => { if (/^\s*```/.test(l)) cerca = !cerca; const m = !cerca && /^##\s+(.*)$/.exec(l); return m ? [{ id: ancora(m[1]!), texto: m[1]!.replace(/[`*]/g, '') }] : []; }); };

/** Separa o que vem antes do primeiro título de seção e cada seção com o seu texto. */
export function secoes(md: string): { inicio: string; partes: { titulo: string; texto: string }[] } {
  const inicio: string[] = [], partes: { titulo: string; linhas: string[] }[] = []; let cerca = false;
  for (const l of md.split('\n')) {
    if (/^\s*```/.test(l)) cerca = !cerca;
    const m = !cerca && /^##\s+(.*)$/.exec(l);
    if (m) partes.push({ titulo: m[1]!, linhas: [] }); else (partes.at(-1)?.linhas ?? inicio).push(l);
  }
  // a régua que separava as seções sobra: agora cada uma tem a própria borda
  return { inicio: inicio.join('\n').replace(/\n---+\s*$/, ''), partes: partes.map((p) => ({ titulo: p.titulo, texto: p.linhas.join('\n').replace(/\n---+\s*$/, '') })) };
}

export function blocos(md: string, destino: Destino): ReactNode[] {
  const linhas = md.split('\n'), saida: ReactNode[] = [];
  for (let i = 0; i < linhas.length;) {
    const l = linhas[i]!, k = saida.length;
    if (!l.trim()) { i++; continue; }
    const cerca = /^\s*```/.exec(l), t = TITULO.exec(l), item = ITEM.exec(l);
    if (cerca) {
      const f = linhas.findIndex((x, j) => j > i && /^\s*```/.test(x)), fim = f < 0 ? linhas.length : f;
      saida.push(<pre key={k} tabIndex={0}><code>{linhas.slice(i + 1, fim).join('\n')}</code></pre>); i = fim + 1;
    } else if (t) {
      const H = `h${t[1]!.length}` as 'h1';
      saida.push(<H key={k} id={ancora(t[2]!)} tabIndex={-1}>{texto(t[2]!, destino)}</H>); i++;
    } else if (/^---+\s*$/.test(l)) { saida.push(<hr key={k} />); i++; }
    else if (l.startsWith('>')) {
      const d: string[] = []; while (i < linhas.length && linhas[i]!.startsWith('>')) d.push(linhas[i++]!.replace(/^>\s?/, ''));
      saida.push(<blockquote key={k}>{blocos(d.join('\n'), destino)}</blockquote>);
    } else if (item) {
      // tudo o que vem recuado abaixo do marcador pertence ao item, inclusive outra lista
      const recuo = item[1]!.length, numerada = /\d/.test(item[2]!), itens: string[] = [];
      while (i < linhas.length) {
        const m = ITEM.exec(linhas[i]!);
        if (m && m[1]!.length === recuo && /\d/.test(m[2]!) === numerada) {
          const d = [m[3]!], dentro = recuo + m[2]!.length + 1; i++;
          while (i < linhas.length && (linhas[i]!.trim() ? /^\s*/.exec(linhas[i]!)![0].length > recuo : /^\s+\S/.test(linhas[i + 1] ?? '') && /^\s*/.exec(linhas[i + 1]!)![0].length > recuo)) { const x = linhas[i++]!; d.push(x.slice(Math.min(dentro, /^\s*/.exec(x)![0].length))); }
          itens.push(d.join('\n'));
        } else if (!linhas[i]!.trim() && ITEM.exec(linhas[i + 1] ?? '')?.[1]!.length === recuo) i++;
        else break;
      }
      const L = numerada ? 'ol' : 'ul';
      saida.push(<L key={k} {...(numerada ? { start: parseInt(item[2]!) } : {})}>{itens.map((x, j) => { const b = blocos(x, destino), so = b.length && !abreBloco(x.split('\n')[0]!); return <li key={j}>{so ? <>{texto(paragrafo(x), destino)}{b.slice(1)}</> : b}</li>; })}</L>);
    } else if (l.trim().startsWith('|') && /^[\s|:-]+$/.test(linhas[i + 1] ?? '')) {
      const cab = celulas(l), lados = celulas(linhas[i + 1]!).map((c) => (/-:$/.test(c) ? 'num' : undefined)); i += 2;
      const corpo: string[][] = []; while (i < linhas.length && linhas[i]!.trim().startsWith('|')) corpo.push(celulas(linhas[i++]!));
      saida.push(<div key={k} className="rolar" tabIndex={0} role="region" aria-label={`Tabela: ${cab.filter(Boolean).join(', ')}`}><table><thead><tr>{cab.map((c, j) => <th key={j} scope="col" className={lados[j]}>{texto(c, destino)}</th>)}</tr></thead><tbody>{corpo.map((r, j) => <tr key={j}>{r.map((c, n) => <td key={n} className={lados[n]}>{texto(c, destino)}</td>)}</tr>)}</tbody></table></div>);
    } else {
      const p = paragrafo(linhas.slice(i).join('\n')); i += p.split('\n').length;
      saida.push(<p key={k}>{texto(p, destino)}</p>);
    }
  }
  return saida;
}
/** Do começo até a linha em branco ou o próximo bloco. */
function paragrafo(t: string): string {
  const l = t.split('\n'); let n = 1;
  while (n < l.length && l[n]!.trim() && !abreBloco(l[n]!, l[n + 1])) n++;
  return l.slice(0, n).join('\n');
}
