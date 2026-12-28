import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cartao } from '../../server/agente/cartoes.ts';
import type { Plano } from '../../server/dominio/parcelamento.ts';
import { api, data, ErroApi, hora, legivel, mes, reais } from './api.ts';
import { CartaoVisual, type EstadoProposta } from './cartoes.tsx';
import { Entrar } from './entrar.tsx';

interface Item { id: string; status: 'fila' | 'humano'; nome: string | null; motivo: string; atendente: string | null; passadaEm: string; ultima: string | null; ultimoAutor: string }
interface Detalhe {
  id: string; status: string; nome: string | null; identificado: boolean; veiculos: { placa: string; modelo: string }[]; motivo: string; resumo: string; passadaEm: string; atendente: string | null;
  mensagens: { id: string; autor: string; texto: string; cartao: Cartao | null; anexoId: string | null; em: string }[];
  propostas: { id: string; estado: EstadoProposta['estado']; plano: Plano; acordoId: string | null }[]; ferramentas: string[]; notaInterna: string | null;
}
interface Debito { competencia: string; veiculo: string; vencimento: string; diasAtraso: number; original: number; total: number | null }

const MOTIVO: Record<string, string> = { pediu_atendente: 'Pediu atendente', comprovante: 'Enviou comprovante', sinistro: 'Sinistro', desconto: 'Pediu desconto', cancelamento: 'Quer cancelar',
  reclamacao: 'Reclamação', contestacao: 'Contesta cobrança', fora_do_escopo: 'Fora do escopo', falha_tecnica: 'Falha técnica', acordo_incerto: 'Acordo em dúvida' };
const FERRAMENTA: Record<string, string> = { solicitar_identificacao: 'pediu identificação', consultar_debitos: 'mostrou débitos', enviar_segunda_via: 'gerou 2ª via', simular_parcelamento: 'simulou parcelamento',
  consultar_pagamentos: 'mostrou pagamentos', transferir_para_atendente: 'transferiu' };
const minutos = (d: string) => { const m = Math.floor((Date.now() - +new Date(d)) / 60_000); return m < 1 ? 'agora' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

function Contexto({ d, meu, agir }: { d: Detalhe; meu: boolean; agir: (acao: string, corpo?: object) => void }) {
  const [debitos, setDebitos] = useState<Debito[] | 'carregando' | 'erro'>('carregando');
  const [numero, setNumero] = useState('');
  useEffect(() => {
    if (!d.identificado) return;
    setDebitos('carregando');
    api<Debito[]>(`/api/painel/conversas/${d.id}/debitos`, { limiteMs: 40_000 }).then(setDebitos, () => setDebitos('erro'));
  }, [d.id, d.identificado]);
  const incerta = d.propostas.find((p) => p.estado === 'incerta');
  return (
    <aside className="contexto" aria-label="Contexto do associado">
      <section><h2>Resumo do assistente</h2><p>{d.resumo || 'Sem resumo.'}</p>
        {d.ferramentas.length > 0 && <p className="menor">O assistente {[...new Set(d.ferramentas)].map((f) => FERRAMENTA[f] ?? f).join(', ')}.</p>}</section>
      {!d.identificado && <section className="nota"><h2>Identidade não confirmada</h2><p>Não informe valores nem dados do cadastro. Peça o CPF aqui no chat: o sistema envia o código e confirma sozinho.</p></section>}
      {incerta && (
        <section className="nota">
          <h2>Confira este acordo no ERP</h2>
          <p>{incerta.plano.vezes}x, entrada de {reais(incerta.plano.entrada)}, total {reais(incerta.plano.total)}. O ERP falhou durante o registro. Só registre outro depois de conferir.</p>
          {meu && <div className="linha-acoes">
            <label>Número do acordo no ERP<input value={numero} onChange={(e) => setNumero(e.target.value)} /></label>
            <button className="botao" disabled={!numero.trim()} onClick={() => agir('acordo', { propostaId: incerta.id, acordoId: numero.trim() })}>Foi registrado</button>
            <button className="botao fantasma" onClick={() => agir('acordo', { propostaId: incerta.id, acordoId: null })}>Não foi registrado</button>
          </div>}
        </section>
      )}
      {d.notaInterna && <section className="nota"><h2>Uso interno, não repassar</h2><p>{d.notaInterna}</p></section>}
      {d.identificado && (
        <section><h2>Débitos agora</h2>
          {debitos === 'carregando' ? <p className="menor" role="status">Consultando o ERP…</p> : debitos === 'erro' ? <p className="erro">O ERP não respondeu.</p> : !debitos.length ? <p>Nada em aberto.</p> : (
            <table><tbody>{debitos.map((b, i) => <tr key={i}><th scope="row">{mes(b.competencia)}<span className="menor">{b.veiculo}<br />venc. {data(b.vencimento)}{b.diasAtraso > 0 && `, ${b.diasAtraso} dias`}</span></th><td className="valor">{b.total === null ? `${reais(b.original)} sem encargos` : reais(b.total)}</td></tr>)}</tbody></table>
          )}</section>
      )}
      {d.propostas.filter((p) => p.estado === 'registrada').map((p) => <section key={p.id}><h2>Acordo {p.acordoId}</h2><p>{p.plano.vezes}x, entrada de {reais(p.plano.entrada)}, total {reais(p.plano.total)}.</p></section>)}
    </aside>
  );
}

export function Atendente() {
  const [entrou, setEntrou] = useState<boolean | null>(null);
  const [eu, setEu] = useState('');
  const [lista, setLista] = useState<Item[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [d, setD] = useState<Detalhe | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const fim = useRef<HTMLDivElement>(null);
  const abertaRef = useRef(aberta);
  abertaRef.current = aberta;

  const atualizar = useCallback(async () => {
    try {
      const r = await api<{ eu: string; conversas: Item[] }>('/api/painel/conversas');
      setEu(r.eu); setLista(r.conversas); setEntrou(true);
      setErro((e) => (e === 'Sem conexão.' ? '' : e));
      if (aberta) { const x = await api<Detalhe>(`/api/painel/conversas/${aberta}`); if (abertaRef.current === x.id) setD(x); }
    } catch (e) { if (e instanceof ErroApi && e.status === 401) setEntrou(false); else setErro((e as Error).message); }
  }, [aberta]);
  useEffect(() => { void atualizar(); const t = setInterval(atualizar, 2500); return () => clearInterval(t); }, [atualizar]);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [d?.id, d?.mensagens.length]);
  useEffect(() => { const n = lista.filter((c) => c.status === 'fila').length; document.title = n ? `(${n}) Atendimento` : 'Atendimento'; }, [lista]);

  if (entrou === null) return <p className="carregando" role="status">{erro || 'Abrindo o painel…'}</p>;
  if (!entrou) return <Entrar papel="atendente" aoEntrar={atualizar} />;

  const agir = async (acao: string, corpo: object = {}): Promise<boolean> => {
    setErro('');
    try { await api(`/api/painel/conversas/${aberta}/${acao}`, { corpo }); await atualizar(); return true; } catch (e) { setErro((e as Error).message); return false; }
  };
  const abrir = (id: string) => { setD(null); setTexto(''); setErro(''); setAberta(id); };
  const meu = d?.status === 'humano' && d.atendente === eu;
  const grupo = (titulo: string, itens: Item[], vazio: string) => (
    <section><h2>{titulo} <span className="menor">{itens.length}</span></h2>
      {itens.length ? <ul>{itens.map((c) => (
        <li key={c.id}><button className={`item ${aberta === c.id ? 'atual' : ''}`} aria-current={aberta === c.id} onClick={() => abrir(c.id)}>
          <span><strong>{c.nome ?? 'Não identificado'}</strong><span className="menor">{minutos(c.passadaEm)}</span></span>
          <span className={`etiqueta ${['sinistro', 'acordo_incerto'].includes(c.motivo) ? 'urgente' : ''}`}>{MOTIVO[c.motivo] ?? c.motivo}{c.status === 'humano' && c.atendente !== eu && ` · ${c.atendente}`}</span>
          <span className="menor previa">{c.ultimoAutor === 'associado' ? '' : 'Resposta: '}{legivel(c.ultima ?? '')}</span>
        </button></li>))}</ul> : <p className="menor">{vazio}</p>}</section>
  );

  return (
    <div className={`painel ${aberta ? 'com-aberta' : ''}`}>
      <nav className="lista" aria-label="Conversas">
        <header><h1>Atendimento</h1><button className="discreto" onClick={() => api('/api/sair', { corpo: {} }).then(() => setEntrou(false))}>Sair ({eu})</button></header>
        {grupo('Na fila', lista.filter((c) => c.status === 'fila'), 'Ninguém esperando.')}
        {grupo('Com você', lista.filter((c) => c.status === 'humano' && c.atendente === eu), 'Assuma uma conversa da fila.')}
        {lista.some((c) => c.status === 'humano' && c.atendente !== eu) && grupo('Com outros', lista.filter((c) => c.status === 'humano' && c.atendente !== eu), '')}
      </nav>
      {!aberta ? <main className="nada"><p>Escolha uma conversa para ver o contexto.</p></main> : !d ? <main className="nada"><p role="status">Abrindo…</p></main> : (
        <main className="atendimento">
          <header>
            <button className="discreto voltar" onClick={() => { setAberta(null); setD(null); }}>Voltar</button>
            <div><h2>{d.nome ?? 'Não identificado'}</h2><p className="menor">{MOTIVO[d.motivo] ?? d.motivo}, esperando desde {hora(d.passadaEm)}{d.identificado && '. Identidade confirmada'}</p></div>
            <div className="acoes-topo">
              {d.status === 'fila' && <button className="botao" onClick={() => agir('assumir')}>Assumir</button>}
              {meu && <><button className="botao fantasma" onClick={async () => { if (await agir('devolver')) setAberta(null); }}>Devolver ao assistente</button><button className="botao fantasma" onClick={async () => { if (await agir('encerrar')) setAberta(null); }}>Encerrar</button></>}
            </div>
          </header>
          {erro && <p className="faixa alerta" role="alert">{erro}</p>}
          <div className="corpo">
            <div className="conversa">
              <div className="mensagens" role="log" aria-live="polite">
                {d.mensagens.map((m, i) => (
                  <div key={m.id} className={`msg ${m.autor} ${d.mensagens[i - 1]?.autor === m.autor ? 'junta' : ''}`}>
                    {m.autor !== 'sistema' && d.mensagens[i - 1]?.autor !== m.autor && <span className="quem">{{ associado: 'Associado', assistente: 'Assistente virtual', atendente: 'Atendente' }[m.autor]}</span>}
                    {m.anexoId && <a href={`/api/anexos/${m.anexoId}`} target="_blank" rel="noreferrer">Abrir arquivo</a>}
                    <p>{legivel(m.texto)}</p>
                    {m.cartao && <CartaoVisual c={m.cartao} propostas={d.propostas as unknown as EstadoProposta[]} />}
                    {m.autor !== 'sistema' && <time>{hora(m.em)}</time>}
                  </div>
                ))}
                <div ref={fim} />
              </div>
              {meu ? (
                <form className="rodape" onSubmit={async (e) => { e.preventDefault(); if (texto.trim() && (await agir('mensagens', { texto }))) setTexto(''); }}>
                  <textarea rows={2} value={texto} maxLength={2000} aria-label="Resposta" placeholder="Escreva para o associado" onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                  <button className="botao" disabled={!texto.trim()}>Enviar</button>
                </form>
              ) : <p className="rodape menor">{d.status === 'fila' ? 'Assuma a conversa para responder.' : d.status === 'humano' ? `${d.atendente} está atendendo.` : 'Esta conversa não está mais com o atendimento.'}</p>}
            </div>
            <Contexto d={d} meu={meu} agir={agir} />
          </div>
        </main>
      )}
    </div>
  );
}
