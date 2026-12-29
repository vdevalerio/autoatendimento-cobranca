import { useEffect, useRef, useState } from 'react';
import { api, data, ErroApi, hora, mes, reais } from './api.ts';
import { type CodigoDemo, PESSOAS } from './demo.ts';
import { ACEITA, type Anexo, type Arquivo, Conteudo, lerArquivo, LIMITE_ENVIO_MS } from './midia.tsx';
import { Icone } from './pecas.tsx';
import { type Coluna, Tabela } from './tabela.tsx';

interface CanalDemo { id: string; nome: string; ativo: boolean; exemplo: string }
interface Fala { id: string; de: 'pessoa' | 'atendimento'; texto: string; em: string; anexo: Anexo | null }

interface Cliente { nome: string; cpf: string; celular: string; veiculos: string[]; boletos: { id: string; competencia: string; vencimento: string; valor: number; pago: boolean }[] }
type Pessoa = Cliente & { caso: string };
const CASOS = new Map<string, string>(PESSOAS.map((p) => [p[1], p[2]]));
/** Sem a base (um ERP de verdade está ligado), sobram as pessoas dos casos de teste. */
const RESERVA: Pessoa[] = PESSOAS.map((p) => ({ nome: p[0], cpf: p[1], caso: p[2], celular: p[3], veiculos: [], boletos: [] }));
function pessoaDe(c: Cliente): Pessoa {
  const cpf = c.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'), hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const vencidos = c.boletos.filter((b) => !b.pago && b.vencimento < hoje).length;
  return { ...c, cpf, caso: CASOS.get(cpf) ?? (vencidos ? `${vencidos} ${vencidos > 1 ? 'boletos vencidos' : 'boleto vencido'}` : 'em dia') };
}
const colunas = (usar?: (celular: string) => void, pagar?: (p: Pessoa, boleto: string, foto: boolean) => void): Coluna<Pessoa>[] => [{ id: 'nome', titulo: 'Nome', valor: (p) => p.nome }, { id: 'cpf', titulo: 'CPF', valor: (p) => p.cpf, celula: (p) => <span className="cpf">{p.cpf}</span> }, { id: 'caso', titulo: 'Caso', valor: (p) => p.caso }, { id: 'veiculos', titulo: 'Veículos', valor: (p) => p.veiculos.join(', ') },
  { id: 'celular', titulo: 'Celular do cadastro', valor: (p) => p.celular, celula: (p) => (usar ? <button type="button" className="ligacao cpf" aria-label={`Escrever do celular de ${p.nome}, ${p.celular}`} onClick={() => usar(p.celular)}>{p.celular}</button> : <span className="cpf">{p.celular}</span>) },
  { id: 'boletos', titulo: 'Boletos em PDF', valor: (p) => p.boletos.length, celula: (p) => (p.boletos.length ? <details className="boletos"><summary aria-label={`${p.boletos.length} boletos de ${p.nome}`}>{p.boletos.length} {p.boletos.length > 1 ? 'boletos' : 'boleto'}</summary>
    <ul>{p.boletos.map((b) => <li key={b.id}><a href={`/api/demo/boletos/${b.id}`} target="_blank" rel="noreferrer noopener">{mes(b.competencia)}, {reais(b.valor)}</a> <span className="menor">{b.pago ? 'pago' : `vence ${data(b.vencimento)}`}</span>{!b.pago && pagar && <span className="menor">. Mandar comprovante em <button type="button" className="ligacao" aria-label={`Mandar comprovante em PDF de ${mes(b.competencia)}, ${p.nome}`} onClick={() => pagar(p, b.id, false)}>PDF</button> ou <button type="button" className="ligacao" aria-label={`Mandar foto do comprovante de ${mes(b.competencia)}, ${p.nome}`} onClick={() => pagar(p, b.id, true)}>foto</button></span>}</li>)}</ul></details> : '') }];

/** Faz o papel do celular do associado: conversa por um canal sem credencial e mostra os códigos. */
export function Simulador() {
  const [canais, setCanais] = useState<CanalDemo[] | null>(null);
  const [fora, setFora] = useState(false);
  const [id, setId] = useState('');
  const [contato, setContato] = useState('');
  const [falas, setFalas] = useState<Fala[]>([]);
  const [pessoas, setPessoas] = useState(RESERVA);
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
  useEffect(() => { api<Cliente[]>('/api/demo/clientes').then((l) => setPessoas(l.map(pessoaDe)), () => {}); }, []);
  useEffect(() => { caixa.current?.scrollTo({ top: caixa.current.scrollHeight }); }, [falas.length]);

  if (fora) return <main className="vazio-tela"><h1>O modo de demonstração está desligado</h1></main>;
  if (!canal) return <main className="vazio-tela"><p role="status">{erro || 'Abrindo…'}</p></main>;
  const enviar = async (extra: { anexo?: Arquivo; avulso?: 'figurinha'; de?: string } = {}) => {
    setErro(''); setEnviando(true);
    try { await api(`/api/demo/canais/${canal.id}`, { corpo: { id: crypto.randomUUID(), contato: extra.de ?? contato.trim(), texto: extra.avulso || extra.de ? '' : texto, anexo: extra.anexo, avulso: extra.avulso }, limiteMs: extra.anexo ? LIMITE_ENVIO_MS : 8000 }); if (!extra.avulso && !extra.de) setTexto(''); } catch (e) { setErro((e as Error).message); }
    setEnviando(false);
  };
  const pagar = async (p: Pessoa, boleto: string, foto: boolean) => {
    setErro(''); setContato(p.celular); caixa.current?.scrollIntoView({ block: 'center' });
    try {
      const r = await fetch(`/api/demo/comprovantes/${boleto}${foto ? '?foto=1' : ''}`);
      if (!r.ok) throw new Error('Não deu para gerar o comprovante.');
      await enviar({ de: p.celular, anexo: await lerArquivo(await r.blob(), foto ? 'comprovante.jpg' : 'comprovante.pdf') });
    } catch (e) { setErro((e as Error).message); }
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
      <section className="bloco sem-margem"><h2>Clientes fictícios</h2><p className="menor">Do celular do cadastro, o CPF basta. De outro número, a pessoa precisa do código. Escolha um celular para escrever dele. Os PDFs são os boletos originais; a 2ª via sai na conversa, com o valor atualizado.</p><Tabela titulo="Clientes fictícios" itens={pessoas} colunas={colunas(canal.ativo ? undefined : (n) => { setContato(n); caixa.current?.scrollIntoView({ block: 'center' }); }, canal.ativo ? undefined : (p, boleto, foto) => void pagar(p, boleto, foto))} chave={(p) => p.cpf} busca={(p) => [p.nome, p.cpf, p.cpf.replace(/\D/g, ''), p.celular, p.caso, ...p.veiculos].join(' ')} dicaBusca="Nome, CPF, celular, veículo ou caso" /></section>
    </main>
  );
}
