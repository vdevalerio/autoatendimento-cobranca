import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { usarErroFlutuante } from '../avisos.tsx';
import { Falha, Numero } from '../pecas.tsx';
import { type Coluna, Tabela } from '../tabela.tsx';
import { MOTIVO } from './chamados.tsx';
import type { PropsTela } from './casca.tsx';

type Etapa = 'regras' | 'local' | 'api' | 'reserva';
const ETAPAS: [Etapa, string][] = [['regras', 'Regras fixas'], ['local', 'Modelo local'], ['api', 'Modelo por API'], ['reserva', 'Palavras-chave, sem modelo']];
interface Metricas { conversas: number; resolvidas: number; passadas: number; naFila: number; turnos: number; semIa: number; guarda: number; p50: number | null; p95: number | null; custoPorResolvida: number | null; cambio: number; economia: number | null; etapas: { etapa: Etapa; n: number; p50: number | null }[];
  porDia: { dia: string; conversas: number; passadas: number }[]; motivos: { motivo: string; n: number }[] }
const real4 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 });
const seg = (ms: number | null) => (ms === null ? 'sem dados' : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`);
const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }).replace('.', '');

const COL_DIAS: Coluna<Metricas['porDia'][number]>[] = [
  { id: 'dia', titulo: 'Dia', valor: (d) => d.dia, celula: (d) => <time dateTime={d.dia}>{dia(d.dia)}</time> }, { id: 'total', titulo: 'Total', numero: true, valor: (d) => d.conversas },
  { id: 'ia', titulo: 'Assistente', numero: true, valor: (d) => d.conversas - d.passadas }, { id: 'equipe', titulo: 'Equipe', numero: true, valor: (d) => d.passadas },
];

export function Indicadores({ aoErro }: PropsTela) {
  const [m, setM] = useState<Metricas | null>(null);
  const [erro, setErro] = useState('');
  const carregar = useCallback(() => api<Metricas>('/api/admin/metricas').then((x) => { setM(x); setErro(''); }, (e) => setErro(aoErro(e))), [aoErro]);
  usarErroFlutuante(m && erro);
  useEffect(() => { document.title = 'Indicadores'; void carregar(); const t = setInterval(carregar, 30_000); return () => clearInterval(t); }, [carregar]);
  const topo = Math.max(1, ...(m?.porDia.map((d) => d.conversas) ?? []));
  const maior = m?.motivos[0]?.n ?? 1;
  const respostas = m?.etapas.reduce((s, x) => s + x.n, 0) ?? 0;
  const meta = (ok: boolean | null, texto: string) => <dd className={`meta ${ok === null ? '' : ok ? 'ok' : 'fora'}`}>{ok === null ? '' : ok ? 'Dentro da meta. ' : 'Fora da meta. '}{texto}</dd>;
  return (
    <main className="pagina" tabIndex={0}>
      <header className="cabecalho"><div><h1>Indicadores</h1><p>Últimos 7 dias.</p></div></header>
      {erro && !m && <Falha texto={erro} tentar={carregar} />}
      {!m ? !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div> : <>
        <dl className="numeros">
          <div><dt>Conversas</dt><dd><Numero valor={m.conversas} /></dd><dd className="meta">{m.naFila === 0 ? 'Ninguém na fila agora' : m.naFila === 1 ? '1 pessoa na fila agora' : `${m.naFila} pessoas na fila agora`}</dd></div>
          <div><dt>Resolvidas sem humano</dt><dd><Numero valor={m.resolvidas} /></dd><dd className="meta">{m.passadas === 1 ? '1 passou' : `${m.passadas} passaram`} para a equipe</dd></div>
          <div><dt>Tempo de resposta (p95)</dt><dd>{m.p95 === null ? 'sem dados' : <Numero valor={m.p95} formatar={seg} />}</dd>{meta(m.p95 === null ? null : m.p95 <= 8000, m.p50 === null ? 'Limite de 8 s' : `Limite de 8 s; mediana de ${seg(m.p50)}`)}</div>
          <div><dt>Custo por resolvida</dt><dd>{m.custoPorResolvida === null ? 'sem dados' : <Numero valor={m.custoPorResolvida} formatar={real4.format} />}</dd>{meta(m.custoPorResolvida === null ? null : m.custoPorResolvida <= 0.1, 'Limite de R$ 0,10')}</div>
        </dl>
        <div className="graficos">
          <section className="bloco"><h2>Conversas por dia</h2>
            <p className="legenda"><span><i className="so-ia" />Só com o assistente</span><span><i className="com-gente" />Passaram para a equipe</span></p>
            <ol className="colunas">{m.porDia.map((d, i) => (
              <li key={d.dia} tabIndex={0} style={{ '--i': i } as CSSProperties}><b>{d.conversas}</b><span className="oculto">conversas, {d.passadas} para a equipe,</span>
                <span className="dica-grafico" aria-hidden="true"><strong>{dia(d.dia)}</strong><span><i className="so-ia" />Só com o assistente<b>{d.conversas - d.passadas}</b></span><span><i className="com-gente" />Para a equipe<b>{d.passadas}</b></span></span>
                <span className="coluna" aria-hidden="true">{d.conversas > d.passadas && <i className="so-ia" style={{ height: `${((d.conversas - d.passadas) / topo) * 100}%` }} />}{d.passadas > 0 && <i className="com-gente" style={{ height: `${(d.passadas / topo) * 100}%` }} />}</span>
                <span className="menor dia">{dia(d.dia).split(', ').map((x) => <span key={x}>{x} </span>)}</span></li>))}</ol>
            <details className="avancado"><summary>Ver em tabela</summary><Tabela apoio titulo="Conversas por dia" itens={m.porDia} colunas={COL_DIAS} chave={(d) => d.dia} /></details>
          </section>
          <section className="bloco"><h2>Por que passam para a equipe</h2>
            {m.motivos.length ? <ul className="barras">{m.motivos.map((x, i) => <li key={x.motivo} style={{ '--i': i } as CSSProperties}><span>{MOTIVO[x.motivo] ?? x.motivo}</span><b>{x.n}</b><i aria-hidden="true" style={{ width: `${(x.n / maior) * 100}%` }} /></li>)}</ul> : <p className="menor">Nenhuma conversa passou para a equipe no período.</p>}
          </section>
          <section className="bloco"><h2>Quem respondeu</h2>
            {respostas ? <ul className="barras">{ETAPAS.map(([id, rotulo], i) => { const x = m.etapas.find((y) => y.etapa === id); const parte = Math.round(((x?.n ?? 0) / respostas) * 100);
              return <li key={id} style={{ '--i': i } as CSSProperties}><span>{rotulo}{x && <span className="menor"> mediana de {seg(x.p50)}</span>}</span><b>{x?.n ?? 0} ({parte}%)</b><i aria-hidden="true" style={{ width: `${parte}%` }} /></li>; })}</ul> : <p className="menor">Nenhuma resposta no período.</p>}
            {m.economia !== null && <p className="menor">Economia estimada com as etapas sem custo: {real4.format(m.economia)}.</p>}
          </section>
        </div>
        <p className="menor">Resolvida: encerrada sem passar por humano. {m.guarda} de {m.turnos} respostas foram barradas pela conferência e {m.semIa} saíram só por palavras-chave. Câmbio usado: R$ {m.cambio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.</p>
      </>}
    </main>
  );
}
