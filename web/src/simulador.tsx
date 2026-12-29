import { useEffect, useRef, useState } from 'react';
import { api, ErroApi, hora } from './api.ts';
import { type CodigoDemo, PESSOAS } from './demo.ts';
import { ACEITA, type Anexo, type Arquivo, Conteudo, lerArquivo, LIMITE_ENVIO_MS } from './midia.tsx';
import { Icone } from './pecas.tsx';
import { type Coluna, Tabela } from './tabela.tsx';

interface CanalDemo { id: string; nome: string; ativo: boolean; exemplo: string }
interface Fala { id: string; de: 'pessoa' | 'atendimento'; texto: string; em: string; anexo: Anexo | null }

type Pessoa = (typeof PESSOAS)[number];
const colunas = (usar?: (celular: string) => void): Coluna<Pessoa>[] => [{ id: 'nome', titulo: 'Nome', valor: (p) => p[0] }, { id: 'cpf', titulo: 'CPF', valor: (p) => p[1], celula: (p) => <span className="cpf">{p[1]}</span> }, { id: 'caso', titulo: 'Caso', valor: (p) => p[2] },
  { id: 'celular', titulo: 'Celular do cadastro', valor: (p) => p[3], celula: (p) => (usar ? <button type="button" className="ligacao cpf" aria-label={`Escrever do celular de ${p[0]}, ${p[3]}`} onClick={() => usar(p[3])}>{p[3]}</button> : <span className="cpf">{p[3]}</span>) }];

/** Faz o papel do celular do associado: conversa por um canal sem credencial e mostra os códigos. */
export function Simulador() {
  const [canais, setCanais] = useState<CanalDemo[] | null>(null);
  const [fora, setFora] = useState(false);
  const [id, setId] = useState('');
  const [contato, setContato] = useState('');
  const [falas, setFalas] = useState<Fala[]>([]);
  const [codigos, setCodigos] = useState<CodigoDemo[]>([]);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const caixa = useRef<HTMLElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const canal = canais?.find((c) => c.id === id) ?? canais?.[0];

  useEffect(() => {
    document.title = 'Simulador de mensagens';
    api<CanalDemo[]>('/api/demo/canais').then((l) => { setCanais(l); setContato(l[0]?.exemplo ?? ''); }, (e) => { if (e instanceof ErroApi && e.status === 404) setFora(true); else setErro((e as Error).message); });
  }, []);
  const [canalId, ativo] = [canal?.id, canal?.ativo];
  useEffect(() => {
    if (!canalId) return;
    let vale = true;
    const ler = () => {
      api<CodigoDemo[]>('/api/demo/codigos').then((l) => { if (vale) setCodigos(l); }, () => {});
      if (!ativo && contato.trim()) api<Fala[]>(`/api/demo/canais/${canalId}?contato=${encodeURIComponent(contato.trim())}`).then((l) => { if (vale) setFalas(l); }, () => {});
    };
    setFalas([]); ler();
    const t = setInterval(ler, 1200);
    return () => { vale = false; clearInterval(t); };
  }, [canalId, ativo, contato]);
  useEffect(() => { caixa.current?.scrollTo({ top: caixa.current.scrollHeight }); }, [falas.length]);

  if (fora) return <main className="vazio-tela"><h1>O modo de demonstração está desligado</h1></main>;
  if (!canal) return <main className="vazio-tela"><p role="status">{erro || 'Abrindo…'}</p></main>;
  const enviar = async (extra: { anexo?: Arquivo; avulso?: 'figurinha' } = {}) => {
    setErro(''); setEnviando(true);
    try { await api(`/api/demo/canais/${canal.id}`, { corpo: { id: crypto.randomUUID(), contato: contato.trim(), texto: extra.avulso ? '' : texto, ...extra }, limiteMs: extra.anexo ? LIMITE_ENVIO_MS : 8000 }); if (!extra.avulso) setTexto(''); } catch (e) { setErro((e as Error).message); }
    setEnviando(false);
  };
  const semContato = contato.trim().length < 3;
  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Simulador de mensagens</h1><p>Faz o papel do celular do associado. Só existe com MODO_DEMO=true.</p></div></header>
      <div className="lado-a-lado">
      <section className="bloco"><h2>Conversar por {canal.nome}</h2>
        {canais!.length > 1 && <label className="campo">Canal<select value={canal.id} onChange={(e) => { setId(e.target.value); setContato(canais!.find((c) => c.id === e.target.value)!.exemplo); }}>{canais!.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>}
        {canal.ativo ? <p className="faixa">{canal.nome} está ligado de verdade. Mande a mensagem pelo próprio serviço.</p> : <>
          <label className="campo">Número de quem escreve <span className="menor">Troque para ser outra pessoa.</span><input value={contato} maxLength={120} onChange={(e) => setContato(e.target.value)} /></label>
          <section className="aparelho" ref={caixa} tabIndex={0} role="log" aria-live="polite" aria-label={`Conversa por ${canal.nome}`}>{falas.length ? falas.map((f) => <article key={f.id} className={f.de === 'pessoa' ? 'minha' : ''}><Conteudo texto={f.texto} anexo={f.anexo} base="/api/demo/anexos" /><span className="menor">{hora(f.em)}</span></article>) : <p className="menor centro">Escreva "oi" para começar.</p>}</section>
          <form className="envio" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) void enviar(); }}><input ref={arquivo} type="file" accept={ACEITA} hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { await enviar({ anexo: await lerArquivo(f, f.name) }); } catch (x) { setErro((x as Error).message); } }} />
            <button type="button" className="icone" aria-label="Enviar foto, vídeo, áudio ou PDF" title="Foto, vídeo, áudio ou PDF" disabled={enviando || semContato} onClick={() => arquivo.current?.click()}><Icone nome="clipe" /></button>
            <input value={texto} maxLength={2000} aria-label="Mensagem" placeholder="Mensagem" onChange={(e) => setTexto(e.target.value)} /><button className="icone enviar" aria-label="Enviar" disabled={!texto.trim() || enviando || semContato}><Icone nome="ir" /></button></form>
          <p className="menor">{enviando ? 'Enviando…' : <>Também dá para <button type="button" className="ligacao" disabled={semContato} onClick={() => void enviar({ avulso: 'figurinha' })}>mandar uma figurinha</button>.</>}</p>
        </>}
        {erro && <p className="erro" role="alert">{erro}</p>}
      </section>
      <section className="bloco"><h2>Códigos de identidade</h2><p className="menor">Vão para o celular do cadastro, não para quem está escrevendo. Quem já escreve dele não recebe código.</p>
        <div className="aparelho" aria-live="polite">{codigos.length ? codigos.map((s) => <article key={s.id}><span className="menor">Para {s.destino}, {hora(s.em)}</span><p>{s.texto}</p></article>) : <p className="menor centro">Nenhum código ainda. Informe um CPF em qualquer conversa.</p>}</div></section>
      </div>
      <section className="bloco sem-margem"><h2>CPFs fictícios</h2><p className="menor">Do celular do cadastro, o CPF basta. De outro número, a pessoa precisa do código. Escolha um celular para escrever dele.</p><Tabela titulo="CPFs fictícios" itens={PESSOAS as unknown as Pessoa[]} colunas={colunas(canal.ativo ? undefined : (n) => { setContato(n); caixa.current?.scrollIntoView({ block: 'center' }); })} chave={(p) => p[1]} busca={(p) => p.join(' ')} dicaBusca="Nome, CPF, celular ou caso" /></section>
    </main>
  );
}
