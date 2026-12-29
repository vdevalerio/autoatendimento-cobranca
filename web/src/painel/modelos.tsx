import { useCallback, useEffect, useRef, useState } from 'react';
import { api, data } from '../api.ts';
import { ir } from '../navegar.tsx';
import { Icone, Modal } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';

type Tipo = 'texto' | 'audio';
interface Modelo { id: string; tipo: Tipo; nome: string; arquivo: string; origem: 'catalogo' | 'link' | 'envio' | 'pasta'; url: string | null; licenca: string | null; bytes: number | null;
  estado: 'baixando' | 'recebendo' | 'pronto' | 'falhou'; erro: string | null; ativo: boolean; criado_em: string; recebidos: number }
interface DoCatalogo { id: string; tipo: Tipo; nome: string; autor: string; licenca: string; bytes: number; url: string; medida: { acerto: number; segundos: number } | null }
interface Motor { ligado: boolean; externo: boolean; estado: 'parado' | 'carregando' | 'pronto' | 'falhou' | 'ausente' }
interface Dados { modelos: Modelo[]; catalogo: DoCatalogo[]; motores: Record<Tipo, Motor>; livre: number; memoria: number }
interface Opcao { url: string; arquivo: string; tipo: Tipo; bytes: number | null; licenca: string | null }

const TIPOS: { id: Tipo; nome: string; uso: string; medida: string }[] = [
  { id: 'texto', nome: 'Texto', uso: 'Entende o pedido quando as regras fixas não bastam.', medida: 'conversas certas nos testes, sem usar API' },
  { id: 'audio', nome: 'Áudio', uso: 'Transforma a gravação em texto.', medida: 'palavras certas em gravações reais em português' },
];
const ORIGEM = { catalogo: 'Do catálogo', link: 'Baixado por link', envio: 'Enviado do computador', pasta: 'Encontrado na pasta de modelos' };
const tamanho = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const segundos = (n: number) => `${n.toFixed(1).replace('.', ',')} s`;

function Progresso({ feito, total, nome }: { feito: number; total: number | null; nome: string }) {
  return <span className="progresso"><progress aria-label={`Progresso de ${nome}`} value={total ? feito : undefined} max={total ?? undefined} />
    <span>{total ? `${Math.floor((feito / total) * 100)}% de ${tamanho(total)}` : `${tamanho(feito)} recebidos`}</span></span>;
}

const ESTADO: Record<Motor['estado'], [string, string]> = {
  pronto: ['certo', 'Pronto para atender'], carregando: ['', 'Carregando o modelo'], parado: ['', 'Nenhum modelo em uso'],
  falhou: ['alerta', 'O modelo não carregou'], ausente: ['alerta', 'O motor está desligado'],
};
function EstadoDoMotor({ m }: { m: Motor }) {
  const [cor, texto] = m.externo ? ['', 'Usando um servidor externo'] : ESTADO[m.estado];
  return <span className={`situacao ${cor}`} role="status">{texto}</span>;
}

export function Modelos({ aoErro }: PropsTela) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [apagar, setApagar] = useState<Modelo | null>(null);
  const carregar = useCallback(async () => { try { setD(await api<Dados>('/api/admin/modelos')); setErro(''); } catch (e) { setErro(aoErro(e)); } }, [aoErro]);
  const mexendo = !!d && (d.modelos.some((m) => m.estado === 'baixando') || Object.values(d.motores).some((m) => m.estado === 'carregando'));
  useEffect(() => { document.title = 'Modelos'; void carregar(); }, [carregar]);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void carregar(); }, mexendo ? 1500 : 8000); return () => clearInterval(t); }, [carregar, mexendo]);

  if (!d) return <main className="pagina"><p role="status">{erro || 'Abrindo…'}</p>{erro && <div className="linha-acoes"><button type="button" className="botao fantasma" onClick={() => void carregar()}>Tentar de novo</button></div>}</main>;

  const fazer = async (chave: string, f: () => Promise<unknown>, certo?: string) => {
    setOcupado(chave); setAviso(null);
    try { await f(); if (certo) setAviso({ ok: true, texto: certo }); } catch (e) { setAviso({ ok: false, texto: aoErro(e) }); }
    await carregar(); setOcupado('');
  };
  const acao = (m: Modelo, rota: string, certo?: string) => fazer(m.id, () => api(`/api/admin/modelos/${m.id}/${rota}`, { corpo: {}, limiteMs: 20_000 }), certo);
  const remover = (m: Modelo, certo: string) => fazer(m.id, () => api(`/api/admin/modelos/${m.id}`, { metodo: 'DELETE', limiteMs: 20_000 }), certo);

  const linha = (m: Modelo | undefined, c: DoCatalogo | undefined, posicao: number | null, medida: string) => {
    const nome = c?.nome ?? m!.nome, chave = m?.id ?? c!.id, bytes = m?.bytes ?? c?.bytes ?? null;
    const pesado = bytes !== null && bytes * 1.3 > d.memoria * 0.7;
    const botao = (rotulo: string, f: () => void, fantasma = true) => <button type="button" className={`botao pequeno ${fantasma ? 'fantasma' : ''}`} disabled={!!ocupado} aria-label={`${rotulo} ${nome}`} onClick={f}>{rotulo}</button>;
    return (
      <li key={chave} className={m?.ativo ? 'em-uso' : ''}>
        <div className="sobre">
          <strong>{posicao !== null && <span className="posicao">{posicao}º </span>}{nome}</strong>
          {m?.ativo && <span className="etiqueta">Em uso</span>}
          {pesado && <span className="etiqueta urgente">Pesado para este servidor</span>}
          {c?.medida && <span className="medida"><b>{Math.round(c.medida.acerto * 100)}%</b> de {medida}, {segundos(c.medida.segundos)} em média</span>}
          <span className="menor">{[c?.autor, m && !c && ORIGEM[m.origem], m && !c && `em ${data(m.criado_em)}`, bytes !== null && tamanho(bytes), c?.licenca ?? m?.licenca ?? (m && 'licença não informada')].filter(Boolean).join(' · ')}</span>
          {m && !c && m.nome !== m.arquivo && <span className="menor arquivo">{m.arquivo}</span>}
          {m?.estado === 'falhou' && <span className="falha">{m.erro}</span>}
          {m?.estado === 'baixando' && <Progresso feito={m.recebidos} total={bytes} nome={nome} />}
        </div>
        <div className="linha-acoes">
          {!m && botao('Baixar', () => void fazer(chave, () => api('/api/admin/modelos', { corpo: { catalogo: c!.id }, limiteMs: 20_000 })))}
          {m?.estado === 'baixando' && botao('Cancelar', () => void remover(m, 'Download cancelado.'))}
          {m?.estado === 'falhou' && m.url && botao('Tentar de novo', () => void acao(m, 'tentar'))}
          {m?.estado === 'pronto' && (m.ativo ? botao('Parar de usar', () => void acao(m, 'parar')) : botao('Usar', () => void acao(m, 'usar', `${nome} em uso. Ele carrega em alguns segundos.`), false))}
          {m && !m.ativo && ['pronto', 'falhou'].includes(m.estado) && <button type="button" className="icone" disabled={!!ocupado} aria-label={`Apagar ${nome}`} title="Apagar" onClick={() => setApagar(m)}><Icone nome="lixo" /></button>}
        </div>
      </li>
    );
  };

  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Modelos</h1><p>Rodam neste servidor, sem custo por uso. {tamanho(d.livre)} livres em disco.</p></div></header>
      {erro && <p className="faixa alerta" role="alert">{erro}</p>}
      {aviso && <p className={`faixa ${aviso.ok ? 'certo' : 'alerta'}`} role={aviso.ok ? 'status' : 'alert'}>{aviso.texto}</p>}
      {TIPOS.map((t) => {
        const motor = d.motores[t.id], doTipo = d.modelos.filter((m) => m.tipo === t.id && m.estado !== 'recebendo');
        const catalogo = d.catalogo.filter((c) => c.tipo === t.id), outros = doTipo.filter((m) => !catalogo.some((c) => c.url === m.url));
        return (
          <section key={t.id} className="bloco" aria-labelledby={`t-${t.id}`}>
            <div className="titulo"><div><h2 id={`t-${t.id}`}>{t.nome}</h2><p className="menor">{t.uso}</p></div><EstadoDoMotor m={motor} /></div>
            {motor.estado === 'ausente' && !motor.externo && <p className="faixa">Rode "make motores" no servidor para ligar o motor. Dá para baixar os modelos antes disso.</p>}
            {motor.estado === 'falhou' && !motor.externo && <p className="faixa alerta">O arquivo pode não ser compatível ou faltou memória. Escolha outro modelo da lista.</p>}
            {motor.externo && <p className="faixa">Esta etapa usa um servidor externo. Ao escolher um modelo aqui, ela volta para o motor da plataforma.</p>}
            {outros.length > 0 && <><h3>Adicionados por você</h3><ul className="modelos">{outros.map((m) => linha(m, undefined, null, t.medida))}</ul></>}
            <h3>Catálogo <span className="menor">do melhor para o pior nos nossos testes</span></h3>
            <ul className="modelos">{catalogo.map((c, i) => linha(doTipo.find((m) => m.url === c.url), c, i + 1, t.medida))}</ul>
          </section>
        );
      })}
      <Adicionar aoErro={aoErro} recarregar={carregar} />
      {apagar && <Modal titulo={`Apagar ${apagar.nome}?`} aoFechar={() => setApagar(null)}>
        <div className="formulario"><p>O arquivo sai do disco{apagar.bytes ? ` e libera ${tamanho(apagar.bytes)}` : ''}. {apagar.url ? 'Dá para baixar de novo depois.' : 'Para usar de novo, será preciso enviar o arquivo outra vez.'}</p>
          <div className="linha-acoes"><button type="button" className="botao perigo" onClick={() => { const m = apagar; setApagar(null); void remover(m, `${m.nome} apagado.`); }}>Apagar</button><button type="button" className="botao fantasma" onClick={() => setApagar(null)}>Cancelar</button></div></div>
      </Modal>}
    </main>
  );
}

/** Por link ou do computador. O tipo é descoberto pelo conteúdo do arquivo, não pelo nome. */
function Adicionar({ aoErro, recarregar }: { aoErro: PropsTela['aoErro']; recarregar: () => Promise<void> }) {
  const [link, setLink] = useState('');
  const [opcoes, setOpcoes] = useState<Opcao[] | null>(null);
  const [escolhida, setEscolhida] = useState('');
  const [envio, setEnvio] = useState<{ nome: string; feito: number; total: number } | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const pedido = useRef<XMLHttpRequest | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!envio) return;
    const segurar = (e: BeforeUnloadEvent) => e.preventDefault(); // fechar a aba perde o envio
    addEventListener('beforeunload', segurar); return () => removeEventListener('beforeunload', segurar);
  }, [!!envio]);
  useEffect(() => () => pedido.current?.abort(), []);

  const baixar = async (url: string) => { await api('/api/admin/modelos', { corpo: { url }, limiteMs: 40_000 }); setLink(''); setOpcoes(null); setAviso({ ok: true, texto: 'Download iniciado. Acompanhe na lista acima.' }); await recarregar(); };
  const procurar = async () => {
    setOcupado('link'); setAviso(null);
    try {
      if (opcoes) await baixar(escolhida);
      else {
        const { opcoes: l } = await api<{ opcoes: Opcao[] }>('/api/admin/modelos/examinar', { corpo: { link }, limiteMs: 40_000 });
        if (l.length === 1) await baixar(l[0]!.url);
        else { setOpcoes(l); setEscolhida((l.find((o) => /q4_k_m/i.test(o.arquivo)) ?? l[0]!).url); }
      }
    } catch (e) { setAviso({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  const enviar = (f: File) => {
    setAviso(null); setEnvio({ nome: f.name, feito: 0, total: f.size });
    const x = new XMLHttpRequest(); pedido.current = x; // fetch não informa o progresso do envio
    const fim = (ok: boolean, texto: string) => { pedido.current = null; setEnvio(null); setAviso({ ok, texto }); void recarregar(); };
    x.upload.onprogress = (e) => setEnvio({ nome: f.name, feito: e.loaded, total: f.size });
    x.onload = () => { let r: { erro?: string } = {}; try { r = JSON.parse(x.responseText); } catch { /* resposta de proxy */ } fim(x.status === 200, x.status === 200 ? `${f.name} recebido. Já dá para usar.` : r.erro ?? 'O envio falhou. Tente de novo.'); };
    x.onerror = () => fim(false, 'O envio caiu. Tente de novo.');
    x.onabort = () => fim(false, 'Envio cancelado.');
    x.open('POST', `/api/admin/modelos/enviar?nome=${encodeURIComponent(f.name.slice(0, 200))}`);
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.send(f);
  };
  return (
    <section className="bloco" aria-labelledby="t-adicionar">
      <div><h2 id="t-adicionar">Adicionar outro modelo</h2><p className="menor">Texto em formato GGUF ou áudio do whisper.cpp (.bin). O tipo é reconhecido sozinho.</p></div>
      <form className="campo" onSubmit={(e) => { e.preventDefault(); void procurar(); }}>
        <label htmlFor="link">Link <span className="menor">Página do modelo no Hugging Face ou endereço https direto do arquivo, de qualquer site.</span></label>
        <span className="com-acao"><input id="link" type="text" inputMode="url" required value={link} placeholder="https://huggingface.co/autor/modelo-GGUF" onChange={(e) => { setLink(e.target.value); setOpcoes(null); }} />
          {!opcoes && <button className="botao fantasma" disabled={!!ocupado || !link.trim()}>{ocupado === 'link' ? 'Procurando…' : 'Procurar'}</button>}</span>
        {opcoes && <><label htmlFor="opcao">Arquivo <span className="menor">Há {opcoes.length} versões. Quanto menor, mais rápida e menos precisa.</span></label>
          <span className="com-acao"><select id="opcao" value={escolhida} onChange={(e) => setEscolhida(e.target.value)}>{opcoes.map((o) => <option key={o.url} value={o.url}>{o.arquivo}{o.bytes ? ` (${tamanho(o.bytes)})` : ''}</option>)}</select>
            <button className="botao fantasma" disabled={!!ocupado}>{ocupado === 'link' ? 'Começando…' : 'Baixar'}</button></span></>}
      </form>
      <div className="campo"><span>Arquivo do seu computador</span>
        <input ref={arquivo} type="file" accept=".gguf,.bin" hidden aria-label="Arquivo do modelo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) enviar(f); }} />
        {envio ? <div className="enviando"><span className="menor arquivo">{envio.nome}</span>
          {envio.feito < envio.total ? <Progresso feito={envio.feito} total={envio.total} nome={envio.nome} /> : <span className="menor" role="status">Conferindo o arquivo…</span>}
          <button type="button" className="botao pequeno fantasma" onClick={() => pedido.current?.abort()}>Cancelar envio</button></div>
          : <div className="linha-acoes"><button type="button" className="botao fantasma" onClick={() => arquivo.current?.click()}>Escolher arquivo</button></div>}
      </div>
      {aviso && <p className={`faixa ${aviso.ok ? 'certo' : 'alerta'}`} role={aviso.ok ? 'status' : 'alert'}>{aviso.texto}</p>}
      <p className="menor">Baixe só de quem você confia. Um modelo ruim não acessa dados nem dá baixa, mas pode entender errado os pedidos. <a href="/ia" onClick={(e) => { e.preventDefault(); ir('/ia'); }}>Ligar e desligar etapas</a></p>
    </section>
  );
}
