import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cartao } from '../../server/agente/cartoes.ts';
import { api, ErroApi, hora, legivel } from './api.ts';
import { CartaoVisual, type EstadoProposta } from './cartoes.tsx';

interface Msg { id: number; idCliente: string | null; autor: 'associado' | 'assistente' | 'atendente' | 'sistema'; texto: string; cartao: Cartao | null; anexoId: string | null; em: string }
interface Estado { status: 'bot' | 'fila' | 'humano' | 'encerrada'; atendente: string | null; primeiroNome: string | null; digitando: boolean; posicao: number | null; propostas: EstadoProposta[]; mensagens: Msg[] }
interface Envio { id: string; texto: string; rotulo: string; anexo?: { tipo: string; base64: string }; falha?: string }

const SUGESTOES = ['Quero a 2ª via do boleto', 'Quanto eu devo?', 'Quero parcelar', 'Já paguei e o boleto ainda aparece'];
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

  useEffect(() => { api<{ demo: boolean }>('/api/demo').then((d) => setDemo(d.demo)).catch(() => {}); }, []);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [mensagens.length, envios.length, estado?.digitando, estado?.status]);

  /** Mesmo id em toda tentativa: o servidor reconhece o reenvio e não responde duas vezes. */
  const entregar = async (m: Envio) => {
    for (let t = 1; ; t++) {
      try {
        if (!temConversa.current) { await api('/api/conversas', { metodo: 'POST' }); temConversa.current = true; }
        await api('/api/conversa/mensagens', { corpo: { id: m.id, texto: m.texto, anexo: m.anexo }, limiteMs: m.anexo ? 40_000 : 5000 });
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
    if (f.size > 5_000_000) { setAviso('O arquivo passa de 5 MB. Envie um menor.'); return; }
    const base64 = await new Promise<string>((ok, ruim) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] ?? ''); l.onerror = ruim; l.readAsDataURL(f); });
    mandar({ texto: '', rotulo: f.name, anexo: { tipo: f.type || 'application/octet-stream', base64 } });
  };
  const nova = async () => {
    await api('/api/conversas', { metodo: 'POST' }).catch(() => setAviso('Sem conexão. Tente de novo.'));
    cursor.current = 0; setMensagens([]); setEnvios([]); setEstado(null); await buscar();
  };

  const status = estado?.status ?? 'bot';
  const vazia = !carregando && !mensagens.length && !envios.length;
  const digitando = status === 'bot' && (estado?.digitando || envios.some((e) => !e.falha));
  return (
    <div className="chat">
      <header className="topo">
        <div>
          <h1>Mensalidades</h1>
          <p>{status === 'humano' ? `Você está falando com ${estado?.atendente}` : status === 'fila' ? 'Esperando um atendente' : status === 'encerrada' ? 'Conversa encerrada' : 'Assistente virtual da associação'}</p>
        </div>
        {demo && <a href="/sms" target="_blank" rel="noreferrer">Ver SMS (teste)</a>}
        {status === 'bot' && mensagens.length > 0 && <button type="button" className="discreto" onClick={() => api('/api/conversa/encerrar', { corpo: {} }).then(buscar).catch(() => setAviso('Não consegui encerrar. Tente de novo.'))}>Encerrar</button>}
      </header>
      {semRede && <p className="faixa alerta" role="alert">Sem conexão. Tentando de novo; suas mensagens estão guardadas aqui.</p>}
      {status === 'fila' && <p className="faixa" role="status">{estado?.posicao === 1 ? 'Você é a próxima pessoa da fila.' : `Você é a ${estado?.posicao}ª pessoa da fila.`} Pode fechar e voltar: a conversa continua aqui.</p>}

      <main className="mensagens" role="log" aria-live="polite" aria-busy={digitando}>
        {vazia && (
          <div className="inicio">
            <h2>Como posso ajudar com suas mensalidades?</h2>
            <p>Escreva do seu jeito ou escolha uma opção. Para ver seus dados, vou confirmar sua identidade com um código por SMS.</p>
            <div className="sugestoes">{SUGESTOES.map((s) => <button type="button" key={s} onClick={() => mandar({ texto: s, rotulo: s })}>{s}</button>)}</div>
          </div>
        )}
        {mensagens.map((m, i) => (
          <div key={m.id} className={`msg ${m.autor} ${mensagens[i - 1]?.autor === m.autor ? 'junta' : ''}`}>
            {m.autor === 'atendente' && mensagens[i - 1]?.autor !== 'atendente' && <span className="quem">Atendente</span>}
            {m.anexoId && <a href={`/api/anexos/${m.anexoId}`} target="_blank" rel="noreferrer">Ver arquivo enviado</a>}
            <p>{legivel(m.texto)}</p>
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
        <div ref={fim} />
      </main>

      {aviso && <p className="faixa alerta" role="alert">{aviso}</p>}
      {status === 'encerrada' ? (
        <footer className="rodape fechada"><button type="button" className="botao cheio" onClick={nova}>Começar outra conversa</button></footer>
      ) : (
        <form className="rodape" onSubmit={(e) => { e.preventDefault(); enviarTexto(); }}>
          <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp,application/pdf,audio/*" hidden onChange={(e) => { void anexar(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="icone" aria-label="Enviar foto ou PDF" onClick={() => arquivo.current?.click()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7L9.8 17a1.7 1.7 0 01-2.4-2.4l7.4-7.4" /></svg>
          </button>
          <textarea ref={campo} rows={1} value={texto} maxLength={2000} placeholder="Escreva sua mensagem" aria-label="Sua mensagem" onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviarTexto(); } }} />
          <button type="submit" className="icone enviar" aria-label="Enviar" disabled={!texto.trim()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg></button>
        </form>
      )}
    </div>
  );
}
