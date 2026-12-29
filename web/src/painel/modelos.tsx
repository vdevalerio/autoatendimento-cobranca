import { useCallback, useEffect, useRef, useState } from 'react';
import { api, data } from '../api.ts';
import { avisar, avisarErro, usarErroFlutuante } from '../avisos.tsx';
import { Link } from '../navegar.tsx';
import { Icone, Modal } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';

type Tipo = 'texto' | 'audio';
interface Modelo { id: string; tipo: Tipo; nome: string; arquivo: string; origem: 'catalogo' | 'link' | 'envio' | 'pasta'; url: string | null; licenca: string | null; bytes: number | null;
  estado: 'baixando' | 'recebendo' | 'pronto' | 'falhou'; erro: string | null; ativo: boolean; criado_em: string; recebidos: number; conferindo: boolean }
interface Medida { acerto: number; segundos: number; memoria: number }
interface DoCatalogo { id: string; tipo: Tipo; nome: string; autor: string; licenca: string; bytes: number; url: string; medida: Medida | null }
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

/** Custo computacional: memória da placa ocupada × tempo por resposta. É o que limita quantos atendimentos cabem na máquina. */
const rendimento = (m: Medida) => m.acerto / (m.memoria * m.segundos);
type Ordem = 'custo' | 'acerto' | 'tempo';
const ORDENS: Record<Ordem, { nome: string; explica: string; nota: (m: Medida) => number }> = {
  custo: { nome: 'Melhor custo-benefício', explica: 'mais acerto para cada GB de memória e segundo gastos. Quem acerta bem menos que o melhor fica depois', nota: rendimento },
  acerto: { nome: 'Mais acertos', explica: 'do que mais acerta para o que menos acerta', nota: (m) => m.acerto },
  tempo: { nome: 'Mais rápido', explica: 'do mais rápido para o mais lento', nota: (m) => -m.segundos },
};
/** Só a conta premiaria o menor modelo, que é o que mais erra: quem fica mais de 5 pontos abaixo do melhor não disputa o topo. */
const FOLGA = 0.05;
/** Recebe modelos de um tipo só. Sem medida vai para o fim. No empate, vale o acerto e depois o arquivo menor. */
const ordenar = (l: DoCatalogo[], o: Ordem) => {
  const minimo = Math.max(...l.map((c) => c.medida?.acerto ?? 0)) - FOLGA - 1e-9;
  const faixa = (c: DoCatalogo) => (!c.medida ? 2 : o === 'custo' && c.medida.acerto < minimo ? 1 : 0);
  const nota = (c: DoCatalogo) => (c.medida ? ORDENS[o].nota(c.medida) : 0);
  return [...l].sort((a, b) => faixa(a) - faixa(b) || nota(b) - nota(a) || (b.medida?.acerto ?? 0) - (a.medida?.acerto ?? 0) || a.bytes - b.bytes);
};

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
  const [ordem, setOrdem] = useState<Ordem>('custo');
  const [ocupado, setOcupado] = useState('');
  const [apagar, setApagar] = useState<Modelo | null>(null);
  const carregar = useCallback(async () => { try { setD(await api<Dados>('/api/admin/modelos')); setErro(''); } catch (e) { setErro(aoErro(e)); } }, [aoErro]);
  const mexendo = !!d && (d.modelos.some((m) => m.estado === 'baixando') || Object.values(d.motores).some((m) => m.estado === 'carregando'));
  useEffect(() => { document.title = 'Modelos'; void carregar(); }, [carregar]);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void carregar(); }, mexendo ? 1500 : 8000); return () => clearInterval(t); }, [carregar, mexendo]);

  usarErroFlutuante(d && erro);
  if (!d) return <main className="pagina"><p role="status">{erro || 'Abrindo…'}</p>{erro && <div className="linha-acoes"><button type="button" className="botao fantasma" onClick={() => void carregar()}>Tentar de novo</button></div>}</main>;

  const fazer = async (chave: string, f: () => Promise<unknown>, certo?: string) => {
    setOcupado(chave);
    try { await f(); if (certo) avisar(certo); } catch (e) { avisarErro(aoErro(e)); }
    await carregar(); setOcupado('');
  };
  const acao = (m: Modelo, rota: string, certo?: string) => fazer(m.id, () => api(`/api/admin/modelos/${m.id}/${rota}`, { corpo: {}, limiteMs: 20_000 }), certo);
  const remover = (m: Modelo, certo: string) => fazer(m.id, async () => {
    if (m.ativo) await api(`/api/admin/modelos/${m.id}/parar`, { corpo: {}, limiteMs: 20_000 }); // o servidor recusa apagar o que está em uso
    await api(`/api/admin/modelos/${m.id}`, { metodo: 'DELETE', limiteMs: 20_000 });
  }, certo);

  const linha = (m: Modelo | undefined, c: DoCatalogo | undefined, posicao: number | null, medida: string) => {
    const nome = c?.nome ?? m!.nome, chave = m?.id ?? c!.id, bytes = m?.bytes ?? c?.bytes ?? null;
    const pesado = bytes !== null && bytes * 1.3 > d.memoria * 0.7;
    const botao = (rotulo: string, f: () => void, fantasma = true) => <button type="button" className={`botao pequeno ${fantasma ? 'fantasma' : ''}`} disabled={!!ocupado} aria-label={`${rotulo} ${nome}`} onClick={f}>{rotulo}</button>;
    return (
      <li key={chave} className={m?.estado === 'pronto' ? 'baixado' : ''}>
        <div className="sobre">
          <strong>{posicao !== null && <span className="posicao">{posicao}º </span>}{nome}</strong>
          {m?.estado === 'pronto' && <span className="etiqueta certa"><Icone nome="certo" />{m.ativo ? 'Em uso' : 'Baixado'}</span>}
          {m?.conferindo && <span className="etiqueta">Conferindo o arquivo…</span>}
          {pesado && <span className="etiqueta urgente">Pesado para este servidor</span>}
          {c?.medida && <span className="medida"><b>{Math.round(c.medida.acerto * 100)}%</b> de {medida}, {segundos(c.medida.segundos)} em média, {c.medida.memoria.toFixed(1).replace('.', ',')} GB da placa de vídeo</span>}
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
          {m && ['pronto', 'falhou'].includes(m.estado) && <button type="button" className="botao pequeno fantasma apagar" disabled={!!ocupado} aria-label={`Apagar ${nome}`} onClick={() => setApagar(m)}><Icone nome="lixo" />Apagar</button>}
        </div>
      </li>
    );
  };

  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Modelos</h1><p>Rodam neste servidor, sem custo por uso. {tamanho(d.livre)} livres em disco.</p></div>
        <label className="filtro">Ordem do catálogo<select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>{Object.entries(ORDENS).map(([k, o]) => <option key={k} value={k}>{o.nome}</option>)}</select></label></header>
      <div className="lado-a-lado">{TIPOS.map((t) => {
        const motor = d.motores[t.id], doTipo = d.modelos.filter((m) => m.tipo === t.id && m.estado !== 'recebendo');
        const catalogo = ordenar(d.catalogo.filter((c) => c.tipo === t.id), ordem), achar = (c: DoCatalogo) => doTipo.find((m) => m.url === c.url) ?? doTipo.find((m) => m.conferindo && m.bytes === c.bytes);
        const posto = catalogo.map((c, i) => ({ c, m: achar(c), lugar: i + 1 })), daqui = posto.filter((x) => x.m), faltam = posto.filter((x) => !x.m);
        const outros = doTipo.filter((m) => !daqui.some((x) => x.m === m)), prontos = doTipo.filter((m) => m.estado === 'pronto');
        return (
          <section key={t.id} className="bloco" aria-labelledby={`t-${t.id}`}>
            <div className="titulo"><div><h2 id={`t-${t.id}`}>{t.nome}</h2><p className="menor">{t.uso}</p></div><EstadoDoMotor m={motor} /></div>
            {motor.estado === 'ausente' && !motor.externo && <p className="faixa">Para usar modelos locais, rode "npm run motores" no servidor. Na primeira vez, ele baixa os motores. Dá para baixar os modelos antes disso.</p>}
            {motor.estado === 'falhou' && !motor.externo && <p className="faixa alerta">O arquivo pode não ser compatível ou faltou memória. Escolha outro modelo da lista.</p>}
            {motor.externo && <p className="faixa">Esta etapa usa um servidor externo. Ao escolher um modelo aqui, ela volta para o motor da plataforma.</p>}
            <p className="menor">Posição nos nossos testes: {ORDENS[ordem].explica}.</p>
            {doTipo.length > 0 && <><h3>Neste servidor <span className="menor">{prontos.length === 1 ? '1 modelo' : `${prontos.length} modelos`}, {tamanho(prontos.reduce((n, m) => n + (m.bytes ?? 0), 0))}. Não precisa baixar de novo.</span></h3>
              <ul className="modelos">{daqui.map((x) => linha(x.m, x.c, x.lugar, t.medida))}{outros.map((m) => linha(m, undefined, null, t.medida))}</ul></>}
            {faltam.length > 0 && <><h3>Para baixar</h3><ul className="modelos">{faltam.map((x) => linha(undefined, x.c, x.lugar, t.medida))}</ul></>}
          </section>
        );
      })}</div>
      <Adicionar aoErro={aoErro} recarregar={carregar} />
      {apagar && <Modal titulo={`Apagar ${apagar.nome}?`} aoFechar={() => setApagar(null)}>
        <div className="formulario">{apagar.ativo && <p className="faixa alerta">Ele está em uso. Ao apagar, a etapa {apagar.tipo === 'texto' ? 'de modelo local' : 'de transcrição local'} desliga até você escolher outro.</p>}<p>O arquivo sai do disco{apagar.bytes ? ` e libera ${tamanho(apagar.bytes)}` : ''}. {apagar.url ? 'Dá para baixar de novo depois.' : 'Para usar de novo, será preciso enviar o arquivo outra vez.'}</p>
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
  const [ocupado, setOcupado] = useState('');
  const pedido = useRef<XMLHttpRequest | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!envio) return;
    const segurar = (e: BeforeUnloadEvent) => e.preventDefault(); // fechar a aba perde o envio
    addEventListener('beforeunload', segurar); return () => removeEventListener('beforeunload', segurar);
  }, [!!envio]);
  useEffect(() => () => pedido.current?.abort(), []);

  const baixar = async (url: string) => { await api('/api/admin/modelos', { corpo: { url }, limiteMs: 40_000 }); setLink(''); setOpcoes(null); avisar('Download iniciado. Acompanhe na lista acima.'); await recarregar(); };
  const procurar = async () => {
    setOcupado('link');
    try {
      if (opcoes) await baixar(escolhida);
      else {
        const { opcoes: l } = await api<{ opcoes: Opcao[] }>('/api/admin/modelos/examinar', { corpo: { link }, limiteMs: 40_000 });
        if (l.length === 1) await baixar(l[0]!.url);
        else { setOpcoes(l); setEscolhida((l.find((o) => /q4_k_m/i.test(o.arquivo)) ?? l[0]!).url); }
      }
    } catch (e) { avisarErro(aoErro(e)); }
    setOcupado('');
  };
  const enviar = (f: File) => {
    setEnvio({ nome: f.name, feito: 0, total: f.size });
    const x = new XMLHttpRequest(); pedido.current = x; // fetch não informa o progresso do envio
    const fim = (ok: boolean, texto: string) => { pedido.current = null; setEnvio(null); if (ok) avisar(texto); else avisarErro(texto); void recarregar(); };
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
      <div className="lado-a-lado">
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
      </div>
      <p className="menor">Baixe só de quem você confia. Um modelo ruim não acessa dados nem dá baixa, mas pode entender errado os pedidos. <Link href="/painel/ia">Ligar e desligar etapas</Link></p>
    </section>
  );
}
