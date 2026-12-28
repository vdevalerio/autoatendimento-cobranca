import { useCallback, useEffect, useState } from 'react';
import { api, ErroApi } from './api.ts';
import { Entrar } from './entrar.tsx';

interface Atual { provedor: 'anthropic' | 'openai'; urlBase: string | null; modelo: string; chaveFinal: string; precoEntrada: number; precoSaida: number; atualizadaEm: string }
interface Metricas { conversas: number; resolvidas: number; passadas: number; naFila: number; turnos: number; usd: number; semIa: number; guarda: number; p50: number | null; p95: number | null; custoPorResolvida: number | null; cambio: number }
type Precos = Record<string, { entrada: number; saida: number }>;
const VAZIO = { provedor: 'anthropic' as 'anthropic' | 'openai', urlBase: '', modelo: 'claude-haiku-5-5', chave: '', precoEntrada: '0.1', precoSaida: '0.5' };

export function Admin() {
  const [entrou, setEntrou] = useState<boolean | null>(null);
  const [atual, setAtual] = useState<Atual | null>(null);
  const [precos, setPrecos] = useState<Precos>({});
  const [f, setF] = useState(VAZIO);
  const [m, setM] = useState<Metricas | null>(null);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(async () => {
    try {
      const r = await api<{ atual: Atual | null; precos: Precos }>('/api/admin/ia');
      setAtual(r.atual); setPrecos(r.precos); setEntrou(true);
      if (r.atual) setF({ provedor: r.atual.provedor, urlBase: r.atual.urlBase ?? '', modelo: r.atual.modelo, chave: '', precoEntrada: String(r.atual.precoEntrada), precoSaida: String(r.atual.precoSaida) });
      setM(await api<Metricas>('/api/admin/metricas'));
    } catch (e) { if (e instanceof ErroApi && e.status === 401) setEntrou(false); else setResultado({ ok: false, texto: (e as Error).message }); }
  }, []);
  useEffect(() => { document.title = 'Configuração da IA'; void carregar(); }, [carregar]);
  if (entrou === null) return <p className="carregando" role="status">{resultado?.texto ?? 'Abrindo…'}</p>;
  if (!entrou) return <Entrar papel="admin" aoEntrar={carregar} />;

  const mudar = (campo: keyof typeof VAZIO, valor: string) => setF((a) => {
    const n = { ...a, [campo]: valor };
    if (campo === 'provedor' && !a.urlBase) n.modelo = valor === 'openai' ? 'gpt-6-luna' : 'claude-haiku-5-5';
    const p = precos[n.modelo];
    if (p && (campo === 'modelo' || campo === 'provedor')) { n.precoEntrada = String(p.entrada); n.precoSaida = String(p.saida); }
    return n;
  });
  const corpo = () => ({ ...f, precoEntrada: Number(f.precoEntrada.replace(',', '.')), precoSaida: Number(f.precoSaida.replace(',', '.')) });
  const testar = async () => {
    setOcupado('testar'); setResultado(null);
    try { const r = await api<{ ok: boolean; mensagem: string; ms: number }>('/api/admin/ia/testar', { corpo: corpo(), limiteMs: 45_000 }); setResultado({ ok: r.ok, texto: `${r.mensagem} (${(r.ms / 1000).toFixed(1)} s)` }); }
    catch (e) { setResultado({ ok: false, texto: (e as Error).message }); }
    setOcupado('');
  };
  const salvar = async () => {
    setOcupado('salvar'); setResultado(null);
    try { const r = await api<{ atual: Atual }>('/api/admin/ia', { metodo: 'PUT', corpo: corpo() }); setAtual(r.atual); mudar('chave', ''); setResultado({ ok: true, texto: 'Salvo. As próximas mensagens já usam esta configuração.' }); }
    catch (e) { setResultado({ ok: false, texto: (e as Error).message }); }
    setOcupado('');
  };
  const seg = (ms: number | null) => (ms === null ? 'sem dados' : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`);

  return (
    <main className="admin">
      <header><h1>Configuração da IA</h1><button className="discreto" onClick={() => api('/api/sair', { corpo: {} }).then(() => setEntrou(false))}>Sair</button></header>
      {!atual && <p className="faixa">Nenhuma IA configurada. Até lá, o chat atende no modo reserva: resolve pedidos simples por palavra-chave e passa o resto para atendentes.</p>}
      <form onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
        <fieldset><legend>Provedor</legend>
          {([['anthropic', 'Anthropic'], ['openai', 'OpenAI ou compatível']] as const).map(([v, r]) => <label key={v} className="opcao"><input type="radio" name="provedor" checked={f.provedor === v} onChange={() => mudar('provedor', v)} />{r}</label>)}
        </fieldset>
        <label>URL base <span className="menor">Deixe vazio para usar a oficial. Preencha para Groq, Gemini, OpenRouter, Ollama etc.</span><input value={f.urlBase} placeholder={f.provedor === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com'} onChange={(e) => mudar('urlBase', e.target.value)} /></label>
        <label>Modelo<input value={f.modelo} list="modelos" required onChange={(e) => mudar('modelo', e.target.value)} /></label>
        <datalist id="modelos">{Object.keys(precos).filter((k) => k.startsWith('claude') === (f.provedor === 'anthropic')).map((k) => <option key={k} value={k} />)}</datalist>
        <label>Chave da API <span className="menor">{atual ? `Salva, termina em ${atual.chaveFinal}. Preencha só para trocar.` : 'Fica cifrada no banco e não volta para esta tela.'}</span><input type="password" autoComplete="off" value={f.chave} required={!atual} onChange={(e) => mudar('chave', e.target.value)} /></label>
        <div className="dupla">
          <label>Preço de entrada <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoEntrada} onChange={(e) => mudar('precoEntrada', e.target.value)} /></label>
          <label>Preço de saída <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoSaida} onChange={(e) => mudar('precoSaida', e.target.value)} /></label>
        </div>
        {resultado && <p className={`faixa ${resultado.ok ? 'certo' : 'alerta'}`} role={resultado.ok ? 'status' : 'alert'}>{resultado.texto}</p>}
        <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}</button><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={testar}>{ocupado === 'testar' ? 'Testando…' : 'Testar conexão'}</button></div>
      </form>
      {m && <section><h2>Últimos 7 dias</h2>
        <dl className="metricas">
          <div><dt>Custo por conversa resolvida</dt><dd>{m.custoPorResolvida === null ? 'sem dados' : m.custoPorResolvida.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 })}</dd><span className="menor">meta: até R$ 0,10</span></div>
          <div><dt>Resposta (p95)</dt><dd>{seg(m.p95)}</dd><span className="menor">meta: até 8 s. Mediana: {seg(m.p50)}</span></div>
          <div><dt>Conversas</dt><dd>{m.conversas}</dd><span className="menor">{m.resolvidas} resolvidas pelo assistente, {m.passadas} passadas, {m.naFila} na fila agora</span></div>
          <div><dt>Respostas barradas</dt><dd>{m.guarda}</dd><span className="menor">de {m.turnos} turnos; {m.semIa} no modo reserva</span></div>
        </dl><p className="menor">Resolvida: encerrada sem passar por humano. Câmbio usado: R$ {m.cambio.toLocaleString('pt-BR')}.</p></section>}
    </main>
  );
}
