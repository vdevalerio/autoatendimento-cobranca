import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { PropsTela } from './casca.tsx';

interface Atual { provedor: 'anthropic' | 'openai'; urlBase: string | null; modelo: string; chaveFinal: string; precoEntrada: number; precoSaida: number; atualizadaEm: string }
type Precos = Record<string, { entrada: number; saida: number }>;
const VAZIO = { provedor: 'anthropic' as 'anthropic' | 'openai', urlBase: '', modelo: 'claude-haiku-5-5', chave: '', precoEntrada: '0.1', precoSaida: '0.5' };

export function Ia({ aoErro }: PropsTela) {
  const [pronto, setPronto] = useState(false);
  const [atual, setAtual] = useState<Atual | null>(null);
  const [precos, setPrecos] = useState<Precos>({});
  const [f, setF] = useState(VAZIO);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(async () => {
    try {
      const r = await api<{ atual: Atual | null; precos: Precos }>('/api/admin/ia');
      setAtual(r.atual); setPrecos(r.precos); setPronto(true);
      if (r.atual) setF({ provedor: r.atual.provedor, urlBase: r.atual.urlBase ?? '', modelo: r.atual.modelo, chave: '', precoEntrada: String(r.atual.precoEntrada), precoSaida: String(r.atual.precoSaida) });
    } catch (e) { setResultado({ ok: false, texto: aoErro(e) }); }
  }, [aoErro]);
  useEffect(() => { document.title = 'Inteligência artificial'; void carregar(); }, [carregar]);
  if (!pronto) return <main className="pagina"><p role="status">{resultado?.texto ?? 'Abrindo…'}</p></main>;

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
    catch (e) { setResultado({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  const salvar = async () => {
    setOcupado('salvar'); setResultado(null);
    try { const r = await api<{ atual: Atual }>('/api/admin/ia', { metodo: 'PUT', corpo: corpo() }); setAtual(r.atual); mudar('chave', ''); setResultado({ ok: true, texto: 'Salvo. As próximas mensagens já usam esta configuração.' }); }
    catch (e) { setResultado({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Inteligência artificial</h1><p>{atual ? `Em uso: ${atual.modelo}, desde ${new Date(atual.atualizadaEm).toLocaleDateString('pt-BR')}.` : 'O assistente ainda não tem um modelo.'}</p></div></header>
      {!atual && <p className="faixa">Nenhuma IA configurada. Até lá, o chat atende no modo reserva: resolve pedidos simples por palavra-chave e passa o resto para atendentes.</p>}
      <form className="bloco" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
        <fieldset className="escolhas"><legend>Provedor</legend>
          {([['anthropic', 'Anthropic'], ['openai', 'OpenAI ou compatível']] as const).map(([v, r]) => <label key={v} className="escolha"><input type="radio" name="provedor" checked={f.provedor === v} onChange={() => mudar('provedor', v)} />{r}</label>)}
        </fieldset>
        <label className="campo">URL base <span className="menor">Deixe vazio para usar a oficial. Preencha para Groq, Gemini, OpenRouter, Ollama etc.</span><input value={f.urlBase} placeholder={f.provedor === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com'} onChange={(e) => mudar('urlBase', e.target.value)} /></label>
        <label className="campo">Modelo<input value={f.modelo} list="modelos" required onChange={(e) => mudar('modelo', e.target.value)} /></label>
        <datalist id="modelos">{Object.keys(precos).filter((k) => k.startsWith('claude') === (f.provedor === 'anthropic')).map((k) => <option key={k} value={k} />)}</datalist>
        <label className="campo">Chave da API <span className="menor">{atual ? `Salva, termina em ${atual.chaveFinal}. Preencha só para trocar.` : 'Fica cifrada no banco e não volta para esta tela.'}</span><input type="password" autoComplete="off" value={f.chave} required={!atual} onChange={(e) => mudar('chave', e.target.value)} /></label>
        <div className="dupla">
          <label className="campo">Preço de entrada <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoEntrada} onChange={(e) => mudar('precoEntrada', e.target.value)} /></label>
          <label className="campo">Preço de saída <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoSaida} onChange={(e) => mudar('precoSaida', e.target.value)} /></label>
        </div>
        {resultado && <p className={`faixa ${resultado.ok ? 'certo' : 'alerta'}`} role={resultado.ok ? 'status' : 'alert'}>{resultado.texto}</p>}
        <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}</button><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={testar}>{ocupado === 'testar' ? 'Testando…' : 'Testar conexão'}</button></div>
      </form>
    </main>
  );
}
