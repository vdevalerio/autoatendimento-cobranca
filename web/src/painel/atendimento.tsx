import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cartao } from '../../../server/agente/cartoes.ts';
import type { Plano } from '../../../server/dominio/parcelamento.ts';
import { api, data, hora, legivel, mes, reais } from '../api.ts';
import { CartaoVisual, type EstadoProposta } from '../cartoes.tsx';
import { Rosto } from '../mascote.tsx';
import { Avatar, Icone, usarFimAVista } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';

interface Item { id: string; status: 'fila' | 'humano'; nome: string | null; motivo: string; atendente: string | null; atendenteId: string | null; passadaEm: string; ultima: string | null; ultimoAutor: string }
interface Detalhe {
  id: string; status: string; nome: string | null; identificado: boolean; veiculos: { placa: string; modelo: string }[]; motivo: string; resumo: string; passadaEm: string; atendente: string | null; atendenteId: string | null;
  mensagens: { id: string; autor: string; texto: string; cartao: Cartao | null; anexoId: string | null; em: string }[];
  propostas: { id: string; estado: EstadoProposta['estado']; plano: Plano; acordoId: string | null }[]; ferramentas: string[]; notaInterna: string | null;
}
interface Debito { competencia: string; veiculo: string; vencimento: string; diasAtraso: number; original: number; total: number | null }

export const MOTIVO: Record<string, string> = { pediu_atendente: 'Pediu atendente', comprovante: 'Enviou comprovante', sinistro: 'Sinistro', desconto: 'Pediu desconto', cancelamento: 'Quer cancelar',
  reclamacao: 'Reclamação', contestacao: 'Contesta cobrança', fora_do_escopo: 'Fora do escopo', falha_tecnica: 'Falha técnica', acordo_incerto: 'Acordo em dúvida' };
const FERRAMENTA: Record<string, string> = { solicitar_identificacao: 'pediu identificação', consultar_debitos: 'mostrou débitos', enviar_segunda_via: 'gerou 2ª via', simular_parcelamento: 'simulou parcelamento',
  consultar_pagamentos: 'mostrou pagamentos', transferir_para_atendente: 'transferiu' };
const URGENTE = ['sinistro', 'acordo_incerto'];
const demorou = (d: string) => Date.now() - +new Date(d) > 10 * 60_000;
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
      <section className="ficha"><Avatar nome={d.nome} /><div><strong>{d.nome ?? 'Não identificado'}</strong><p className={`situacao ${d.identificado ? 'ok' : ''}`}><Icone nome={d.identificado ? 'certo' : 'cadeado'} />{d.identificado ? 'Identidade confirmada' : 'Identidade não confirmada'}</p>{d.veiculos.map((v) => <p key={v.placa} className="menor">{v.modelo}, {v.placa}</p>)}</div></section>
      <section><h2>Resumo do assistente</h2><p>{d.resumo || 'Sem resumo.'}</p>
        {d.ferramentas.length > 0 && <p className="menor">O assistente {[...new Set(d.ferramentas)].map((f) => FERRAMENTA[f] ?? f).join(', ')}.</p>}</section>
      {!d.identificado && <section className="nota"><h2>Antes de falar de valores</h2><p>Não informe valores nem dados do cadastro. Peça o CPF aqui no chat: o sistema envia o código e confirma sozinho.</p></section>}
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

type Aba = 'fila' | 'minhas' | 'outras';

export function Atendimento({ eu, pode, aoErro }: PropsTela) {
  const [lista, setLista] = useState<Item[] | null>(null);
  const [aba, setAba] = useState<Aba>('fila');
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState<string | null>(null);
  const [d, setD] = useState<Detalhe | null>(null);
  const [ficha, setFicha] = useState(false);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const fim = useRef<HTMLDivElement>(null);
  const abertaRef = useRef(aberta);
  abertaRef.current = aberta;

  const atualizar = useCallback(async () => {
    try {
      setLista((await api<{ conversas: Item[] }>('/api/painel/conversas')).conversas);
      setErro((e) => (e === 'Sem conexão.' ? '' : e));
      if (aberta) { const x = await api<Detalhe>(`/api/painel/conversas/${aberta}`); if (abertaRef.current === x.id) setD(x); }
    } catch (e) { setErro(aoErro(e)); }
  }, [aberta, aoErro]);
  useEffect(() => { void atualizar(); const t = setInterval(atualizar, 2500); return () => clearInterval(t); }, [atualizar]);
  usarFimAVista(fim, d?.id);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [d?.id, d?.mensagens.length]);
  const abas: Record<Aba, Item[]> = { fila: [], minhas: [], outras: [] };
  for (const c of lista ?? []) abas[c.status === 'fila' ? 'fila' : c.atendenteId === eu.id ? 'minhas' : 'outras'].push(c);
  const naFila = abas.fila.length;
  useEffect(() => { document.title = naFila ? `(${naFila}) Atendimento` : 'Atendimento'; }, [naFila]);

  const agir = async (acao: string, corpo: object = {}): Promise<boolean> => {
    setErro('');
    try { await api(`/api/painel/conversas/${aberta}/${acao}`, { corpo }); await atualizar(); return true; } catch (e) { setErro(aoErro(e)); return false; }
  };
  const abrir = (id: string | null) => { setD(null); setTexto(''); setErro(''); setFicha(false); setAberta(id); };
  const atende = pode('conversas.atender');
  const meu = atende && d?.status === 'humano' && d.atendenteId === eu.id;
  const termo = busca.trim().toLowerCase();
  const itens = abas[aba].filter((c) => !termo || `${c.nome ?? 'não identificado'} ${MOTIVO[c.motivo] ?? c.motivo}`.toLowerCase().includes(termo));
  const VAZIO: Record<Aba, string> = { fila: 'Ninguém esperando agora.', minhas: 'Assuma uma conversa da fila.', outras: 'Nenhuma conversa com colegas.' };

  return (
    <main className={`atendimento ${aberta ? 'com-aberta' : ''}`}>
      <section className="lista" aria-label="Conversas">
        <header><h1>Atendimento</h1>
          <label className="busca"><Icone nome="busca" /><input type="search" placeholder="Nome ou motivo" aria-label="Buscar conversa" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
          <div className="abas" role="group" aria-label="Filtrar conversas">{([['fila', 'Na fila'], ['minhas', 'Comigo'], ['outras', 'Colegas']] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)}>{n}<b>{abas[k].length}</b></button>)}</div>
        </header>
        {!lista ? <div className="esqueleto" role="status"><span className="oculto">Carregando conversas</span><i /><i /><i /></div> : itens.length ? <ul>{itens.map((c) => (
          <li key={c.id}><button type="button" className="item" aria-current={aberta === c.id} onClick={() => abrir(c.id)}>
            <Avatar nome={c.nome} />
            <span className="linha-1"><strong>{c.nome ?? 'Não identificado'}</strong><span className={`tempo ${c.status === 'fila' && demorou(c.passadaEm) ? 'demorou' : ''}`}>{minutos(c.passadaEm)}</span></span>
            <span className="previa">{c.ultimoAutor === 'associado' ? '' : 'Resposta: '}{legivel(c.ultima ?? '')}</span>
            <span><span className={`etiqueta ${URGENTE.includes(c.motivo) ? 'urgente' : ''}`}>{MOTIVO[c.motivo] ?? c.motivo}</span>{aba === 'outras' && <span className="menor"> com {c.atendente}</span>}</span>
          </button></li>))}</ul> : <p className="menor centro vaga">{termo ? 'Nada encontrado nesta aba.' : VAZIO[aba]}</p>}
      </section>

      {!aberta ? <section className="nada"><Rosto /><h2>{naFila ? (naFila === 1 ? '1 pessoa esperando' : `${naFila} pessoas esperando`) : 'Fila em dia'}</h2><p>{erro || (naFila ? 'Abra uma conversa: o resumo do assistente já vem pronto.' : 'Quando alguém pedir ajuda, a conversa aparece aqui.')}</p>{naFila > 0 && <button type="button" className="botao" onClick={() => { setAba('fila'); abrir(abas.fila[0]!.id); }}>Abrir quem espera há mais tempo</button>}</section> : (
        <section className="conversa" aria-label="Conversa aberta">
          <header>
            <button type="button" className="icone voltar" aria-label="Voltar para a lista" onClick={() => abrir(null)}><Icone nome="voltar" /></button>
            <div><h2>{d ? d.nome ?? 'Não identificado' : 'Abrindo…'}</h2>{d && <p className="menor">{MOTIVO[d.motivo] ?? d.motivo}, desde {hora(d.passadaEm)}</p>}</div>
            {d && <div className="acoes-topo">
              <button type="button" className="botao pequeno fantasma ver-ficha" aria-expanded={ficha} onClick={() => setFicha(!ficha)}>{ficha ? 'Ver conversa' : 'Ver ficha'}</button>
              {d.status === 'fila' && atende && <button type="button" className="botao pequeno" onClick={async () => { if (await agir('assumir')) setAba('minhas'); }}>Assumir</button>}
              {meu && <><button type="button" className="botao pequeno fantasma" aria-label="Devolver ao assistente" title="Devolver ao assistente" onClick={async () => { if (await agir('devolver')) abrir(null); }}>Devolver</button><button type="button" className="botao pequeno fantasma" onClick={async () => { if (await agir('encerrar')) abrir(null); }}>Encerrar</button></>}
            </div>}
          </header>
          {erro && <p className="faixa alerta" role="alert">{erro}</p>}
          {!d ? <div className="esqueleto" role="status"><i /><i /><i /></div> : <div className={`corpo ${ficha ? 'na-ficha' : ''}`}>
            <div className="fio">
              <div className="mensagens" tabIndex={0} role="log" aria-live="polite">
                {d.mensagens.map((m, i) => (
                  <div key={m.id} className={`msg ${m.autor} ${d.mensagens[i - 1]?.autor === m.autor ? 'junta' : ''}`}>
                    {m.autor !== 'sistema' && d.mensagens[i - 1]?.autor !== m.autor && <span className="quem">{{ associado: 'Associado', assistente: 'Assistente virtual', atendente: 'Atendente' }[m.autor]}</span>}
                    {m.anexoId && <a href={`/api/anexos/${m.anexoId}`} target="_blank" rel="noreferrer">Abrir arquivo</a>}
                    <p>{legivel(m.texto)}</p>
                    {m.cartao && <CartaoVisual c={m.cartao} propostas={d.propostas as unknown as EstadoProposta[]} />}
                    {m.autor !== 'sistema' && <time dateTime={m.em}>{hora(m.em)}</time>}
                  </div>
                ))}
                <div ref={fim} />
              </div>
              {meu ? (
                <form className="rodape" onSubmit={async (e) => { e.preventDefault(); if (texto.trim() && (await agir('mensagens', { texto }))) setTexto(''); }}>
                  <textarea rows={2} value={texto} maxLength={2000} aria-label="Resposta" placeholder="Escreva para o associado" onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                  <button className="icone enviar" aria-label="Enviar" disabled={!texto.trim()}><Icone nome="ir" /></button>
                </form>
              ) : <p className="rodape so-leitura">{d.status === 'fila' ? (atende ? 'Assuma a conversa para responder.' : 'Seu perfil só acompanha as conversas.') : d.status === 'humano' ? `${d.atendente} está atendendo.` : 'Esta conversa não está mais com o atendimento.'}</p>}
            </div>
            <Contexto d={d} meu={meu} agir={agir} />
          </div>}
        </section>
      )}
    </main>
  );
}
