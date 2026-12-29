import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { avisar, avisarResultado } from '../avisos.tsx';
import { Falha } from '../pecas.tsx';
import { Link } from '../navegar.tsx';
import type { PropsTela } from './casca.tsx';
import { EscolherModelo, type ModeloApi, type Servico, usarCatalogo, usd } from './catalogo.tsx';

interface Atual { provedor: 'anthropic' | 'openai'; urlBase: string | null; modelo: string; chaveFinal: string; precoEntrada: number; precoSaida: number; atualizadaEm: string }
type Precos = Record<string, { entrada: number; saida: number }>;
interface Etapas { regras: boolean; localAtivo: boolean; localUrl: string | null; localModelo: string | null;
  audioLocalAtivo: boolean; audioLocalUrl: string | null; audioLocalModelo: string | null; audioApiAtivo: boolean; audioApiModelo: string; audioApiPreco: number; comprovanteLocalAtivo: boolean; comprovanteApiAtivo: boolean }
type Ativos = Record<'texto' | 'audio', string | null>;
/** Modelo sugerido ao escolher o provedor pela primeira vez. Nos outros, a pessoa escolhe da lista. */
const SUGERIDO: Record<string, string> = { anthropic: 'claude-haiku-5-5', openai: 'gpt-6-luna' };
const semBarra = (u: string | null) => (u ?? '').replace(/\/+$/, '');
const numero = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : NaN);
const escrito = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
const VAZIO = { provedor: 'anthropic' as 'anthropic' | 'openai', urlBase: '', modelo: 'claude-haiku-5-5', chave: '', precoEntrada: '0,1', precoSaida: '0,5' };

export function Ia({ aoErro }: PropsTela) {
  const [pronto, setPronto] = useState(false);
  const [atual, setAtual] = useState<Atual | null>(null);
  const [precos, setPrecos] = useState<Precos>({});
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [proprio, setProprio] = useState(false); // "Outro endereço", mesmo com o campo ainda vazio
  const [escolhendo, setEscolhendo] = useState(false);
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [etapas, setEtapas] = useState<Etapas | null>(null);
  const [ativos, setAtivos] = useState<Ativos>({ texto: null, audio: null });

  const carregar = useCallback(async () => {
    setErro('');
    try {
      const r = await api<{ atual: Atual | null; precos: Precos; servicos: Servico[]; etapas: Etapas; ativos: Ativos }>('/api/admin/ia');
      setAtual(r.atual); setPrecos(r.precos); setServicos(r.servicos); setEtapas(r.etapas); setAtivos(r.ativos); setPronto(true);
      if (r.atual) setF({ provedor: r.atual.provedor, urlBase: r.atual.urlBase ?? '', modelo: r.atual.modelo, chave: '', precoEntrada: escrito(r.atual.precoEntrada), precoSaida: escrito(r.atual.precoSaida) });
      setProprio(!!r.atual && !r.servicos.some((x) => x.provedor === r.atual!.provedor && semBarra(x.urlBase) === semBarra(r.atual!.urlBase)));
    } catch (e) { setErro(aoErro(e)); }
  }, [aoErro]);
  useEffect(() => { document.title = 'Inteligência artificial'; void carregar(); }, [carregar]);
  const servico = proprio ? undefined : servicos.find((x) => x.provedor === f.provedor && semBarra(x.urlBase) === semBarra(f.urlBase));
  const { catalogo, buscando, buscar } = usarCatalogo({ provedor: f.provedor, urlBase: f.urlBase, chave: f.chave }, !!servico, aoErro);
  const escolher = useCallback((m: ModeloApi) => { setF((a) => ({ ...a, modelo: m.modelo, precoEntrada: escrito(m.entrada), precoSaida: escrito(m.saida) })); setEscolhendo(false); }, []);
  if (!pronto || !etapas) return <main className="pagina">{erro ? <Falha texto={erro} tentar={carregar} /> : <p role="status">Abrindo…</p>}</main>;

  const precoDe = (modelo: string) => { const m = catalogo.modelos.find((x) => x.modelo === modelo); return m ? (m.entrada === null || m.saida === null ? null : { entrada: m.entrada, saida: m.saida }) : (servico && !servico.urlBase && precos[modelo]) || null; };
  const mudar = (campo: keyof typeof VAZIO, valor: string) => setF((a) => {
    const n = { ...a, [campo]: valor }, p = campo === 'modelo' && precoDe(valor);
    if (p) { n.precoEntrada = escrito(p.entrada); n.precoSaida = escrito(p.saida); }
    return n;
  });
  /** Volta ao que está salvo quando é o provedor em uso; senão começa sem preço de outro modelo. */
  const trocar = (x: Servico | null) => {
    setProprio(!x);
    if (x && atual && atual.provedor === x.provedor && semBarra(atual.urlBase) === semBarra(x.urlBase)) return setF({ provedor: x.provedor, urlBase: atual.urlBase ?? '', modelo: atual.modelo, chave: '', precoEntrada: escrito(atual.precoEntrada), precoSaida: escrito(atual.precoSaida) });
    const modelo = (x && SUGERIDO[x.id]) ?? '', p = precos[modelo];
    setF({ provedor: x?.provedor ?? 'openai', urlBase: x?.urlBase ?? '', modelo, chave: '', precoEntrada: escrito(p?.entrada ?? null), precoSaida: escrito(p?.saida ?? null) });
  };
  const outroEndereco = !atual || atual.provedor !== f.provedor || (atual.urlBase ?? '') !== f.urlBase.trim();
  const publicado = precoDe(f.modelo), difere = publicado && (publicado.entrada !== numero(f.precoEntrada) || publicado.saida !== numero(f.precoSaida));
  const corpo = () => ({ ...f, precoEntrada: numero(f.precoEntrada), precoSaida: numero(f.precoSaida) });
  const testar = async () => {
    setOcupado('testar');
    try { const r = await api<{ ok: boolean; mensagem: string; ms: number }>('/api/admin/ia/testar', { corpo: corpo(), limiteMs: 45_000 }); avisarResultado({ ok: r.ok, texto: `${r.mensagem} (${(r.ms / 1000).toFixed(1)} s)` }); }
    catch (e) { avisarResultado({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  const salvar = async () => {
    setOcupado('salvar');
    try { const r = await api<{ atual: Atual }>('/api/admin/ia', { metodo: 'PUT', corpo: corpo() }); setAtual(r.atual); mudar('chave', ''); avisarResultado({ ok: true, texto: 'Salvo. As próximas mensagens já usam esta configuração.' }); }
    catch (e) { avisarResultado({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Inteligência artificial</h1><p>Cada pedido começa pela etapa mais barata e só sobe quando ela não resolve.</p></div></header>
      <div className="lado-a-lado">
      <EtapasDoAtendimento salvas={etapas} ativos={ativos} aoSalvar={setEtapas} api={atual?.modelo ?? null} openai={atual?.provedor === 'openai'} aoErro={aoErro} />
      <form className="bloco" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
        <div><h2 id="api">Modelo por API</h2><p className="menor">{atual ? `Em uso: ${atual.modelo}, desde ${new Date(atual.atualizadaEm).toLocaleDateString('pt-BR')}.` : 'Nenhum configurado. Sem ele, o que as etapas anteriores não resolverem é decidido por palavras-chave ou vai para um atendente.'}</p></div>
        <fieldset className="escolhas"><legend>Provedor</legend>
          {servicos.map((x) => <label key={x.id} className="escolha"><input type="radio" name="provedor" checked={servico?.id === x.id} onChange={() => trocar(x)} />{x.nome}</label>)}
          <label className="escolha"><input type="radio" name="provedor" checked={!servico} onChange={() => trocar(null)} />Outro endereço</label>
        </fieldset>
        {!servico && <label className="campo">URL base <span className="menor">{f.provedor === 'anthropic' ? 'Compatível com a API da Anthropic.' : 'Compatível com a API da OpenAI, como vLLM ou Ollama.'}</span><input value={f.urlBase} required placeholder="https://servidor/v1" onChange={(e) => mudar('urlBase', e.target.value)} /></label>}
        <div className="campo"><label htmlFor="modelo-api">Modelo</label>
          <div className="com-acao"><input id="modelo-api" value={f.modelo} list="modelos" required onChange={(e) => mudar('modelo', e.target.value)} /><button type="button" className="botao fantasma" disabled={!catalogo.modelos.length} onClick={() => setEscolhendo(true)}>Ver modelos e preços</button></div>
          <datalist id="modelos">{catalogo.modelos.map((m) => <option key={m.modelo} value={m.modelo}>{m.nome}</option>)}</datalist>
          <div className="origem"><p className="menor" role="status">{buscando ? 'Buscando modelos e preços…' : catalogo.buscadoEm ? `${catalogo.modelos.length} modelos. Origem: ${catalogo.origem}, em ${new Date(catalogo.buscadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.` : 'Nenhuma lista guardada. Dá para digitar o modelo.'}</p>
            <button type="button" className="discreto" disabled={buscando || (!servico && !f.urlBase.trim())} onClick={buscar}>{catalogo.buscadoEm ? 'Buscar de novo' : 'Buscar modelos'}</button></div>
        </div>
        <label className="campo">Chave da API <span className="menor">{!outroEndereco ? `Salva, termina em ${atual!.chaveFinal}. Preencha só para trocar.` : atual ? 'Informe a chave deste provedor. Ela substitui a que está salva.' : 'Fica cifrada no banco e não volta para esta tela.'}</span><input type="password" autoComplete="off" value={f.chave} required={outroEndereco} onChange={(e) => mudar('chave', e.target.value)} /></label>
        <div className="dupla">
          <label className="campo">Preço de entrada <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoEntrada} onChange={(e) => mudar('precoEntrada', e.target.value)} /></label>
          <label className="campo">Preço de saída <span className="menor">US$ por 1 milhão de tokens</span><input inputMode="decimal" required value={f.precoSaida} onChange={(e) => mudar('precoSaida', e.target.value)} /></label>
        </div>
        {difere && <div className="faixa com-saida"><p>Preço publicado para este modelo: {usd(publicado.entrada)} de entrada e {usd(publicado.saida)} de saída.</p><button type="button" className="botao pequeno fantasma" onClick={() => setF({ ...f, precoEntrada: escrito(publicado.entrada), precoSaida: escrito(publicado.saida) })}>Usar este preço</button></div>}
        <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}</button><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={testar}>{ocupado === 'testar' ? 'Testando…' : 'Testar conexão'}</button></div>
      </form>
      </div>
      {escolhendo && <EscolherModelo servico={servico?.nome ?? 'outro endereço'} catalogo={catalogo} emUso={f.modelo} aoEscolher={escolher} aoFechar={() => setEscolhendo(false)} />}
    </main>
  );
}

/** O modelo escolhido na tela Modelos ou, para quem já tem um servidor próprio, o endereço dele. */
function OndeRoda({ nome, url, modelo, aoMudar }: { nome: string | null; url: string | null; modelo: string | null; aoMudar: (url: string | null, modelo: string | null) => void }) {
  const [aberto] = useState(!!url);
  const link = <Link href="/painel/modelos">{nome ? 'Trocar' : 'Escolher um modelo'}</Link>;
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
  const mudar = (n: Partial<Etapas>) => { setE({ ...e, ...n }); };
  const [preco, setPreco] = useState(String(salvas.audioApiPreco).replace('.', ','));
  const testarAudio = async (qual: 'local' | 'api') => {
    setOcupado(`audio-${qual}`);
    try { const r = await api<{ ok: boolean; mensagem: string }>('/api/admin/audio/testar', { corpo: { ...e, qual }, limiteMs: 60_000 }); avisarResultado({ ok: r.ok, texto: r.mensagem }); } catch (x) { avisarResultado({ ok: false, texto: aoErro(x) }); }
    setOcupado('');
  };
  const testarComprovante = async () => {
    setOcupado('comprovante');
    try { const r = await api<{ ok: boolean; mensagem: string }>('/api/admin/comprovante/testar', { corpo: {}, limiteMs: 130_000 }); avisarResultado({ ok: r.ok, texto: r.mensagem }); } catch (x) { avisarResultado({ ok: false, texto: aoErro(x) }); }
    setOcupado('');
  };
  const agir = async (qual: 'salvar' | 'testar') => {
    setOcupado(qual);
    try {
      if (qual === 'testar') { const r = await api<{ ok: boolean; mensagem: string }>('/api/admin/etapas/testar', { corpo: e, limiteMs: 130_000 }); avisarResultado({ ok: r.ok, texto: r.mensagem }); }
      else { const r = await api<{ etapas: Etapas }>('/api/admin/etapas', { metodo: 'PUT', corpo: e }); aoSalvar(r.etapas); setE(r.etapas); avisar('Salvo. As próximas mensagens já passam por estas etapas.'); }
    } catch (x) { avisarResultado({ ok: false, texto: aoErro(x) }); }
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
        <li className={modeloApi ? '' : 'desligada'}><div><strong>Modelo por API</strong><span className="menor">{modeloApi ? `${modeloApi}. Cobrado por uso, só para o que sobrou.` : <>Falta configurar. <a href="#api">Preencher os dados</a></>}</span></div></li>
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
      <h2>Comprovantes</h2>
      <p className="menor">O sistema lê o comprovante e compara com os boletos do associado. Nada recebe baixa: quem confirma o pagamento é o banco. O que não bate vai para um atendente.</p>
      <ol className="etapas">
        <li className={e.comprovanteLocalAtivo ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.comprovanteLocalAtivo} onChange={(x) => mudar({ comprovanteLocalAtivo: x.target.checked })} /><span>Leitura local<span className="menor">Lê PDF e foto no seu servidor, sem custo por uso. Desligada, todo comprovante vai para um atendente.</span></span></label>
          {e.comprovanteLocalAtivo && <button type="button" className="botao fantasma" disabled={!!ocupado} onClick={() => void testarComprovante()}>{ocupado === 'comprovante' ? 'Testando…' : 'Testar leitura local'}</button>}
        </li>
        <li className={e.comprovanteLocalAtivo && e.comprovanteApiAtivo && modeloApi ? '' : 'desligada'}>
          <label className="chave"><input type="checkbox" role="switch" checked={e.comprovanteApiAtivo} disabled={!e.comprovanteLocalAtivo} onChange={(x) => mudar({ comprovanteApiAtivo: x.target.checked })} /><span>Modelo por API<span className="menor">{modeloApi ? 'Só quando a leitura local não basta. Se a foto está ruim, a imagem vai para o provedor, com os dados de quem pagou. O modelo precisa aceitar imagens.' : 'Só vale com um modelo por API configurado.'}</span></span></label>
        </li>
        <li><div><strong>Atendente</strong><span className="menor">Recebe o que não bate, o que foi pago há mais de 2 dias úteis e ainda não consta, e o que não deu para ler.</span></div></li>
      </ol>
      <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar etapas'}</button></div>
    </form>
  );
}
