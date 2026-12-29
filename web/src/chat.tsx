import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cartao } from '../../server/agente/cartoes.ts';
import { api, ErroApi, hora } from './api.ts';
import { CartaoVisual, type EstadoProposta } from './cartoes.tsx';
import { BotaoFundo, Ceu } from './ceu.tsx';
import { Escudo } from './entrada.tsx';
import { Rosto } from './mascote.tsx';
import { ACEITA, type Anexo, type Arquivo, Conteudo, Gravando, lerArquivo, LIMITE_ENVIO_MS, usarGravador } from './midia.tsx';
import { Link } from './navegar.tsx';
import { Icone, type NomeIcone, usarFimAVista } from './pecas.tsx';
import { BotaoTema } from './tema.tsx';

interface Msg { id: number; idCliente: string | null; autor: 'associado' | 'assistente' | 'atendente' | 'sistema'; texto: string; cartao: Cartao | null; anexo: Anexo | null; em: string }
export interface Estado { identificado: boolean; esperandoCodigo: boolean; status: 'bot' | 'fila' | 'humano' | 'encerrada'; atendente: string | null; primeiroNome: string | null; digitando: boolean; posicao: number | null; propostas: EstadoProposta[]; mensagens: Msg[]; atualizadas: Pick<Msg, 'id' | 'texto' | 'anexo'>[] }
interface Envio { id: string; texto: string; rotulo: string; anexo?: Arquivo; falha?: string }

const SUGESTOES: [NomeIcone, string][] = [['boleto', 'Quero a 2ª via do boleto'], ['dinheiro', 'Quanto eu devo?'], ['parcelas', 'Quero parcelar'], ['certo', 'Já paguei e o boleto ainda aparece'], ['fone', 'Quero falar com um atendente']];
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Chat() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [mensagens, setMensagens] = useState<Msg[]>([]);
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [semRede, setSemRede] = useState(false);
  const [texto, setTexto] = useState('');
  const [aviso, setAviso] = useState('');
  const [demo, setDemo] = useState(false);
  const cursor = useRef(0);
  const falhas = useRef(0);
  const temConversa = useRef(false);
  const primeira = useRef(true);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const ultimoEnvio = useRef(0);
  const fim = useRef<HTMLDivElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  const buscar = useCallback(async () => {
    try {
      const e = await api<Estado>(`/api/conversa?desde=${cursor.current}`);
      temConversa.current = true;
      falhas.current = 0;
      setSemRede(false);
      if (e.mensagens.length) {
        cursor.current = Math.max(cursor.current, e.mensagens.at(-1)!.id);
        setMensagens((a) => { const vistos = new Set(a.map((m) => m.id)); return [...a, ...e.mensagens.filter((m) => !vistos.has(m.id))]; });
        const chegaram = new Set(e.mensagens.map((m) => m.idCliente));
        setEnvios((a) => a.filter((x) => !chegaram.has(x.id)));
      }
      // O texto do áudio e o arquivo que ainda estava chegando mudam depois de a mensagem aparecer.
      if (e.atualizadas.length) { const novas = new Map(e.atualizadas.map((m) => [m.id, m])); setMensagens((a) => a.map((m) => ({ ...m, ...novas.get(m.id) }))); }
      setEstado(e);
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) temConversa.current = false;
      else if (++falhas.current >= 2) setSemRede(true);
    } finally { setCarregando(false); }
  }, []);

  // Busca curta: 1 s quando há resposta a caminho, 3 s no resto, 15 s com a aba escondida.
  const ativo = !!estado?.digitando || envios.length > 0;
  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setTimeout>;
    const passo = async () => {
      if (primeira.current || temConversa.current) { primeira.current = false; await buscar(); }
      if (!vivo) return;
      const recente = Date.now() - ultimoEnvio.current < 12_000;
      timer = setTimeout(passo, document.hidden ? 15_000 : ativo || recente ? 1000 : 3000);
    };
    void passo();
    const acordar = () => { if (!document.hidden) { clearTimeout(timer); void passo(); } };
    document.addEventListener('visibilitychange', acordar);
    return () => { vivo = false; clearTimeout(timer); document.removeEventListener('visibilitychange', acordar); };
  }, [ativo, buscar]);

  useEffect(() => { document.title = 'Conversa | Mensalidades'; }, []);
  useEffect(() => { api<{ demo: boolean }>('/api/demo').then((d) => setDemo(d.demo)).catch(() => {}); }, []);
  usarFimAVista(fim, !!estado);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [mensagens.length, envios.length, estado?.digitando, estado?.status]);

  /** Mesmo id em toda tentativa: o servidor reconhece o reenvio e não responde duas vezes. */
  const entregar = async (m: Envio) => {
    for (let t = 1; ; t++) {
      try {
        if (!temConversa.current) { await api('/api/conversas', { metodo: 'POST' }); temConversa.current = true; }
        await api('/api/conversa/mensagens', { corpo: { id: m.id, texto: m.texto, anexo: m.anexo }, limiteMs: m.anexo ? LIMITE_ENVIO_MS : 5000 });
        ultimoEnvio.current = Date.now();
        await buscar();
        return;
      } catch (e) {
        const erro = e as ErroApi;
        const definitivo = erro.status >= 400 && erro.status < 500;
        if (definitivo || t >= 3) {
          setEnvios((a) => a.map((x) => (x.id === m.id ? { ...x, falha: definitivo ? erro.message : 'Não enviada. Verifique sua internet.' } : x)));
          return;
        }
        await espera(1000 * t);
      }
    }
  };
  const mandar = (m: Omit<Envio, 'id'>, id: string = crypto.randomUUID()) => {
    const envio = { ...m, id, falha: undefined };
    setEnvios((a) => [...a.filter((x) => x.id !== id), envio]);
    fila.current = fila.current.then(() => entregar(envio)); // em ordem, mesmo com quatro mensagens seguidas
  };
  const enviarTexto = () => {
    const t = texto.trim();
    if (!t) return;
    mandar({ texto: t, rotulo: t });
    setTexto('');
    campo.current?.focus();
  };
  const anexar = async (f?: File) => {
    setAviso('');
    if (!f) return;
    try { mandar({ texto: '', rotulo: f.name, anexo: await lerArquivo(f, f.name) }); } catch (e) { setAviso((e as Error).message); }
  };
  const gravador = usarGravador(async (som) => {
    try { mandar({ texto: '', rotulo: 'Áudio', anexo: await lerArquivo(som, 'gravacao') }); } catch (e) { setAviso((e as Error).message); }
  }, setAviso);
  const nova = async () => {
    await api('/api/conversas', { metodo: 'POST' }).catch(() => setAviso('Sem conexão. Tente de novo.'));
    cursor.current = 0; setMensagens([]); setEnvios([]); setEstado(null); await buscar();
  };

  const status = estado?.status ?? 'bot';
  const vazia = !carregando && !mensagens.length && !envios.length;
  const digitando = status === 'bot' && (estado?.digitando || envios.some((e) => !e.falha));
  // CPF e código não contam: enquanto a pessoa não disse o que quer, as opções ficam à mão
  const semPedido = status === 'bot' && !digitando && !carregando && !envios.length && !mensagens.some((m) => m.autor === 'associado' && !/^\[(CPF informado|código|Áudio enviado|Figurinha enviada)\]$/.test(m.texto));
  const sugestoes = <div className="sugestoes">{SUGESTOES.map(([icone, s]) => <button type="button" key={s} onClick={() => mandar({ texto: s, rotulo: s })}><Icone nome={icone} />{s}</button>)}</div>;
  const encerrar = () => api('/api/conversa/encerrar', { corpo: {} }).then(buscar).catch(() => setAviso('Não consegui encerrar. Tente de novo.'));
  return (
    <div className="area-associado">
      <Ceu />
      <aside className="lateral" aria-label="Sua conta">
        <Link href="/" className="marca"><Escudo />Central de mensalidades</Link>
        <section className={`identidade ${estado?.identificado ? 'ok' : ''}`}>
          <Icone nome={estado?.identificado ? 'certo' : 'cadeado'} />
          {estado?.identificado ? <div><strong>{estado.primeiroNome}</strong><p>Identidade confirmada nesta conversa.</p></div>
            : <div><strong>Sem identificação</strong><p>Tiro dúvidas gerais. Para ver seus boletos, informe o CPF.</p></div>}
        </section>
        <section><h2>Atalhos</h2>{status === 'encerrada' ? <p className="menor">Comece outra conversa para usar.</p> : sugestoes}</section>
        <section className="seguranca"><h2>Sua segurança</h2><p>Ninguém da associação pede o seu código por telefone. O acordo só vale depois que você confirma aqui.</p></section>
      </aside>
      <main className="chat">
        <header className="topo">
          <span className="retrato">{status === 'humano' ? <Icone nome="fone" /> : <Rosto />}</span>
          <div>
            <h1>{status === 'humano' ? estado?.atendente : 'Assistente'}</h1>
            <p>{status === 'humano' ? 'Pessoa da nossa equipe' : status === 'fila' ? 'Na fila do atendimento' : status === 'encerrada' ? 'Conversa encerrada' : <><i className="ponto" />{estado?.identificado ? `Atendendo ${estado.primeiroNome}` : 'Online 24 horas'}</>}</p>
          </div>
          {demo && <a className="discreto" href="/simulador" target="_blank" rel="noreferrer" aria-label="Abrir o simulador de mensagens">Simulador</a>}
          <BotaoFundo /><BotaoTema />
          {status === 'bot' && mensagens.length > 0 && <button type="button" className="botao pequeno fantasma" onClick={encerrar}>Encerrar</button>}
        </header>
        {semRede && <p className="faixa alerta" role="alert">Sem conexão. Tentando de novo; suas mensagens estão guardadas aqui.</p>}
        {status === 'fila' && <p className="faixa" role="status">{estado?.posicao === 1 ? 'Você é a próxima pessoa da fila.' : `Você é a ${estado?.posicao}ª pessoa da fila.`} Pode fechar e voltar: a conversa continua aqui.</p>}

        <div className="mensagens" tabIndex={0} role="log" aria-live="polite" aria-busy={digitando}>
          {carregando && <div className="esqueleto" role="status"><span className="oculto">Abrindo a conversa</span><i /><i /><i /></div>}
          {vazia && (
            <div className="inicio">
              <Rosto />
              <h2>Como posso ajudar com suas mensalidades?</h2>
              <p>Escreva do seu jeito ou escolha uma opção. Para ver seus dados, vou confirmar sua identidade com um código de 6 números.</p>
              {sugestoes}
            </div>
          )}
        {mensagens.map((m, i) => (
          <div key={m.id} className={`msg ${m.autor} ${mensagens[i - 1]?.autor === m.autor ? 'junta' : ''}`}>
            {m.autor === 'atendente' && mensagens[i - 1]?.autor !== 'atendente' && <span className="quem">Atendente</span>}
            <Conteudo texto={m.texto} anexo={m.anexo} />
            {m.cartao && <CartaoVisual c={m.cartao} propostas={estado?.propostas} aoConfirmar={() => { ultimoEnvio.current = Date.now(); void buscar(); }} />}
            {m.autor !== 'sistema' && <time dateTime={m.em}>{hora(m.em)}</time>}
          </div>
        ))}
        {envios.map((e) => (
          <div key={e.id} className={`msg associado ${e.falha ? 'falhou' : 'indo'}`}>
            <p>{e.rotulo}</p>
            {e.falha ? <><span className="erro" role="alert">{e.falha}</span>
              <span className="acoes"><button type="button" onClick={() => mandar(e, e.id)}>Tentar de novo</button><button type="button" onClick={() => setEnvios((a) => a.filter((x) => x.id !== e.id))}>Descartar</button></span></> : <time>Enviando</time>}
          </div>
        ))}
        {digitando && <div className="msg assistente digitando"><span className="oculto">O assistente está digitando</span><i /><i /><i /></div>}
        {semPedido && !vazia && sugestoes}
        <div ref={fim} />
      </div>

      {aviso && <p className="faixa alerta" role="alert">{aviso}</p>}
      {status === 'encerrada' ? (
        <footer className="rodape fechada"><button type="button" className="botao cheio" onClick={nova}>Começar outra conversa</button></footer>
      ) : (
        <form className="rodape" onSubmit={(e) => { e.preventDefault(); enviarTexto(); }}>
          {gravador.segundos !== null ? <Gravando g={gravador} /> : <>
          <input ref={arquivo} type="file" accept={ACEITA} hidden onChange={(e) => { void anexar(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="icone" aria-label="Enviar foto, vídeo, áudio ou PDF" title="Foto, vídeo, áudio ou PDF" onClick={() => arquivo.current?.click()}>
            <Icone nome="clipe" />
          </button>
          <textarea ref={campo} rows={1} value={texto} maxLength={2000} placeholder="Escreva sua mensagem" aria-label="Sua mensagem" onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviarTexto(); } }} />
          {texto.trim() || !gravador.pode ? <button type="submit" className="icone enviar" aria-label="Enviar" disabled={!texto.trim()}><Icone nome="ir" /></button>
            : <button type="button" className="icone enviar" aria-label="Gravar áudio" onClick={() => { setAviso(''); void gravador.iniciar(); }}><Icone nome="microfone" /></button>}
          </>}
        </form>
      )}
      </main>
    </div>
  );
}
