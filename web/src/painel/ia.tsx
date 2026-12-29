import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { ir } from '../navegar.tsx';
import type { PropsTela } from './casca.tsx';

interface Atual { provedor: 'anthropic' | 'openai'; urlBase: string | null; modelo: string; chaveFinal: string; precoEntrada: number; precoSaida: number; atualizadaEm: string }
type Precos = Record<string, { entrada: number; saida: number }>;
interface Etapas { regras: boolean; localAtivo: boolean; localUrl: string | null; localModelo: string | null;
  audioLocalAtivo: boolean; audioLocalUrl: string | null; audioLocalModelo: string | null; audioApiAtivo: boolean; audioApiModelo: string; audioApiPreco: number }
type Ativos = Record<'texto' | 'audio', string | null>;
const VAZIO = { provedor: 'anthropic' as 'anthropic' | 'openai', urlBase: '', modelo: 'claude-haiku-5-5', chave: '', precoEntrada: '0.1', precoSaida: '0.5' };

export function Ia({ aoErro }: PropsTela) {
  const [pronto, setPronto] = useState(false);
  const [atual, setAtual] = useState<Atual | null>(null);
  const [precos, setPrecos] = useState<Precos>({});
  const [f, setF] = useState(VAZIO);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [etapas, setEtapas] = useState<Etapas | null>(null);
  const [ativos, setAtivos] = useState<Ativos>({ texto: null, audio: null });

  const carregar = useCallback(async () => {
    try {
      const r = await api<{ atual: Atual | null; precos: Precos; etapas: Etapas; ativos: Ativos }>('/api/admin/ia');
      setAtual(r.atual); setPrecos(r.precos); setEtapas(r.etapas); setAtivos(r.ativos); setPronto(true);
      if (r.atual) setF({ provedor: r.atual.provedor, urlBase: r.atual.urlBase ?? '', modelo: r.atual.modelo, chave: '', precoEntrada: String(r.atual.precoEntrada), precoSaida: String(r.atual.precoSaida) });
    } catch (e) { setResultado({ ok: false, texto: aoErro(e) }); }
  }, [aoErro]);
  useEffect(() => { document.title = 'Inteligência artificial'; void carregar(); }, [carregar]);
  if (!pronto || !etapas) return <main className="pagina"><p role="status">{resultado?.texto ?? 'Abrindo…'}</p></main>;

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
      <header className="cabecalho"><div><h1>Inteligência artificial</h1><p>Cada pedido começa pela etapa mais barata e só sobe quando ela não resolve.</p></div></header>
      <EtapasDoAtendimento salvas={etapas} ativos={ativos} aoSalvar={setEtapas} api={atual?.modelo ?? null} openai={atual?.provedor === 'openai'} aoErro={aoErro} />
      <h2 className="titulo-secao" id="api">Modelo por API</h2>
      <p className="menor">{atual ? `Em uso: ${atual.modelo}, desde ${new Date(atual.atualizadaEm).toLocaleDateString('pt-BR')}.` : 'Nenhum configurado. Sem ele, o que as etapas anteriores não resolverem é decidido por palavras-chave ou vai para um atendente.'}</p>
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

/** O modelo escolhido na tela Modelos ou, para quem já tem um servidor próprio, o endereço dele. */
function OndeRoda({ nome, url, modelo, aoMudar }: { nome: string | null; url: string | null; modelo: string | null; aoMudar: (url: string | null, modelo: string | null) => void }) {
  const [aberto] = useState(!!url);
  const link = <a href="/modelos" onClick={(e) => { e.preventDefault(); ir('/modelos'); }}>{nome ? 'Trocar' : 'Escolher um modelo'}</a>;
  return <>
    {!url && <p>{nome ? <>Em uso: <strong>{nome}</strong>. </> : 'Nenhum modelo em uso. '}{link}</p>}
    <details className="avancado" open={aberto}><summary>Usar um servidor externo</summary>
      <div className="dupla">
        <label className="campo">Endereço <span className="menor">Compatível com a API da OpenAI. Vazio usa o motor da plataforma.</span><input value={url ?? ''} placeholder="http://servidor:porta/v1" onChange={(x) => aoMudar(x.target.value || null, x.target.value ? modelo : null)} /></label>
        <label className="campo">Nome do modelo <span className="menor">Como o servidor externo o chama.</span><input required={!!url} disabled={!url} value={modelo ?? ''} onChange={(x) => aoMudar(url, x.target.value || null)} /></label>
      </div></details>
  </>;
}

function EtapasDoAtendimento({ salvas, ativos, aoSalvar, api: modeloApi, openai, aoErro }: { salvas: Etapas; ativos: Ativos; aoSalvar: (e: Etapas) => void; api: string | null; openai: boolean; aoErro: PropsTela['aoErro'] }) {
  const [e, setE] = useState(salvas);
  const [ocupado, setOcupado] = useState('');
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const mudar = (n: Partial<Etapas>) => { setE({ ...e, ...n }); setAviso(null); };
  const [preco, setPreco] = useState(String(salvas.audioApiPreco).replace('.', ','));
  const testarAudio = async (qual: 'local' | 'api') => {
    setOcupado(`audio-${qual}`); setAviso(null);
    try { const r = await api<{ ok: boolean; mensagem: string }>('/api/admin/audio/testar', { corpo: { ...e, qual }, limiteMs: 60_000 }); setAviso({ ok: r.ok, texto: r.mensagem }); } catch (x) { setAviso({ ok: false, texto: aoErro(x) }); }
    setOcupado('');
  };
  const agir = async (qual: 'salvar' | 'testar') => {
    setOcupado(qual); setAviso(null);
    try {
      if (qual === 'testar') { const r = await api<{ ok: boolean; mensagem: string }>('/api/admin/etapas/testar', { corpo: e, limiteMs: 130_000 }); setAviso({ ok: r.ok, texto: r.mensagem }); }
      else { const r = await api<{ etapas: Etapas }>('/api/admin/etapas', { metodo: 'PUT', corpo: e }); aoSalvar(r.etapas); setE(r.etapas); setAviso({ ok: true, texto: 'Salvo. As próximas mensagens já passam por estas etapas.' }); }
    } catch (x) { setAviso({ ok: false, texto: aoErro(x) }); }
    setOcupado('');
  };
  return (
    <form className="bloco" onSubmit={(x) => { x.preventDefault(); void agir('salvar'); }}>
      <h2>Etapas do atendimento</h2>
      <ol className="etapas">
        <li className={e.regras ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.regras} onChange={(x) => mudar({ regras: x.target.checked })} /><span>Regras fixas<span className="menor">Respondem na hora e sem custo quando entendem todas as palavras do pedido.</span></span></label>
        </li>
        <li className={e.localAtivo ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.localAtivo} onChange={(x) => mudar({ localAtivo: x.target.checked })} /><span>Modelo local<span className="menor">Roda no seu servidor, sem custo por uso. {modeloApi ? 'Só vale quando a ação escolhida combina com o pedido.' : 'Sem modelo por API, ele dá a última palavra antes do atendente.'}</span></span></label>
          {e.localAtivo && <><OndeRoda nome={ativos.texto} url={e.localUrl} modelo={e.localModelo} aoMudar={(localUrl, localModelo) => mudar({ localUrl, localModelo })} /><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={() => void agir('testar')}>{ocupado === 'testar' ? 'Testando, pode levar um minuto…' : 'Testar modelo local'}</button></>}
        </li>
        <li className={modeloApi ? '' : 'desligada'}><div><strong>Modelo por API</strong><span className="menor">{modeloApi ? `${modeloApi}. Cobrado por uso, só para o que sobrou.` : <>Falta configurar. <a href="#api">Preencher abaixo</a></>}</span></div></li>
        <li><div><strong>Atendente</strong><span className="menor">Recebe a conversa com um resumo quando nenhuma etapa resolve, ou na hora em casos como batida e roubo.</span></div></li>
      </ol>
      <h2>Áudio</h2>
      <p className="menor">A gravação vira texto e segue pelas mesmas etapas. Sem nenhuma opção ligada, o assistente pede para a pessoa escrever.</p>
      <ol className="etapas">
        <li className={e.audioLocalAtivo ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.audioLocalAtivo} onChange={(x) => mudar({ audioLocalAtivo: x.target.checked })} /><span>Transcrição local<span className="menor">Roda no seu servidor, sem custo por uso.</span></span></label>
          {e.audioLocalAtivo && <><OndeRoda nome={ativos.audio} url={e.audioLocalUrl} modelo={e.audioLocalModelo} aoMudar={(audioLocalUrl, audioLocalModelo) => mudar({ audioLocalUrl, audioLocalModelo })} /><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={() => void testarAudio('local')}>{ocupado === 'audio-local' ? 'Testando…' : 'Testar transcrição local'}</button></>}
        </li>
        <li className={e.audioApiAtivo ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.audioApiAtivo} disabled={!openai && !e.audioApiAtivo} onChange={(x) => mudar({ audioApiAtivo: x.target.checked })} /><span>Transcrição por API<span className="menor">{openai ? 'Usa a chave do modelo por API, só quando a local não resolve. Cobrada por minuto.' : 'Precisa de um modelo por API do tipo OpenAI. A Anthropic não transcreve áudio.'}</span></span></label>
          {e.audioApiAtivo && <><div className="dupla">
            <label className="campo">Modelo de transcrição<input required value={e.audioApiModelo} onChange={(x) => mudar({ audioApiModelo: x.target.value })} /></label>
            <label className="campo">Preço por minuto, em US$<input required inputMode="decimal" value={preco} onChange={(x) => { setPreco(x.target.value); mudar({ audioApiPreco: Number(x.target.value.replace(',', '.')) }); }} /></label>
          </div><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={() => void testarAudio('api')}>{ocupado === 'audio-api' ? 'Testando…' : 'Testar transcrição por API'}</button></>}
        </li>
      </ol>
      {aviso && <p className={`faixa ${aviso.ok ? 'certo' : 'alerta'}`} role={aviso.ok ? 'status' : 'alert'}>{aviso.texto}</p>}
      <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar etapas'}</button></div>
    </form>
  );
}
