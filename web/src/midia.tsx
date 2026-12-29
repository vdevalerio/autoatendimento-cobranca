import { useEffect, useRef, useState } from 'react';
import { classeDe, LIMITES, NOME_DA_CLASSE } from '../../server/dominio/midia.ts';
import { legivel } from './api.ts';
import { Icone } from './pecas.tsx';

export interface Anexo { id: string; tipo: string; nome: string | null; estado: 'baixar' | 'transcrever' | 'pronto' | 'falhou' | 'apagado'; aberto: boolean }
export interface Arquivo { tipo: string; nome: string; base64: string }

export const ACEITA = 'image/jpeg,image/png,image/webp,application/pdf,audio/*,video/mp4,video/quicktime,video/3gpp,video/webm';
export const LIMITE_ENVIO_MS = 120_000;

/** O servidor confere tudo de novo pelo conteúdo; aqui é só para avisar antes de subir um arquivo grande. */
export async function lerArquivo(f: Blob, nome: string): Promise<Arquivo> {
  const tipo = f.type.split(';')[0] || 'application/octet-stream', classe = classeDe(tipo);
  if (f.size > LIMITES[classe]) throw new Error(`O limite para ${NOME_DA_CLASSE[classe]} é ${LIMITES[classe] / 1_000_000} MB.`);
  if (!f.size) throw new Error('O arquivo está vazio.');
  const base64 = await new Promise<string>((ok, ruim) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] ?? ''); l.onerror = () => ruim(new Error('Não consegui ler o arquivo.')); l.readAsDataURL(f); });
  return { tipo, nome, base64 };
}

const SITUACAO: Partial<Record<Anexo['estado'], string>> = { baixar: 'Recebendo o arquivo…', falhou: 'O arquivo não chegou.', apagado: 'Áudio apagado: continha CPF ou código.' };

/** Arquivo e texto de uma mensagem. O marcador interno só aparece quando não há o que mostrar no lugar. */
export function Conteudo({ texto, anexo, base = '/api/anexos' }: { texto: string; anexo?: Anexo | null; base?: string }) {
  const visto = anexo ? texto.replace(/^\[[^\]]*(enviad[oa]|atendente)[^\]]*\]\s*/, '') : legivel(texto);
  return <>{anexo && <Midia a={anexo} url={`${base}/${anexo.id}`} />}{visto && <p>{anexo ? legivel(visto) : visto}</p>}</>;
}

function Midia({ a, url }: { a: Anexo; url: string }) {
  const [quebrou, setQuebrou] = useState(false);
  const classe = classeDe(a.tipo), nome = a.nome ?? NOME_DA_CLASSE[classe];
  if (!a.aberto) return <p className="midia-nota" role="status"><Icone nome={classe === 'audio' ? 'microfone' : 'clipe'} />{SITUACAO[a.estado] ?? 'Arquivo indisponível.'}</p>;
  if (classe === 'documento' || quebrou) return <a className="midia-arquivo" href={url} target="_blank" rel="noreferrer"><Icone nome="clipe" /><span>{nome}</span></a>;
  if (classe === 'imagem') return <a className="midia-foto" href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Foto enviada: ${nome}`} onError={() => setQuebrou(true)} /></a>;
  if (classe === 'video') return <video className="midia-video" src={url} controls playsInline preload="metadata" aria-label={nome} onError={() => setQuebrou(true)} />;
  return <div className="midia-audio"><audio src={url} controls preload="metadata" aria-label={nome} onError={() => setQuebrou(true)} />{a.estado === 'transcrever' && <span className="menor" role="status">Ouvindo o áudio…</span>}</div>;
}

const MAIOR_GRAVACAO_S = 120;
const FORMATOS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

/** Grava pelo microfone. Para sozinho em 2 minutos e solta o microfone ao sair da tela. */
export function usarGravador(aoPronto: (som: Blob) => void, aoErro: (msg: string) => void) {
  const [segundos, setSegundos] = useState<number | null>(null);
  const atual = useRef<{ gravador: MediaRecorder; valeu: boolean } | null>(null);
  const abrindo = useRef(false), vivo = useRef(true);
  const parar = (valeu: boolean) => { const g = atual.current; if (!g || g.gravador.state === 'inactive') return; g.valeu = valeu; g.gravador.stop(); };
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; parar(false); }; }, []);
  const gravando = segundos !== null;
  useEffect(() => {
    if (!gravando) return;
    const inicio = Date.now();
    const t = setInterval(() => { const s = Math.floor((Date.now() - inicio) / 1000); setSegundos(s); if (s >= MAIOR_GRAVACAO_S) parar(true); }, 250);
    return () => clearInterval(t);
  }, [gravando]);
  const iniciar = async () => {
    if (abrindo.current || atual.current) return;
    abrindo.current = true;
    let som: MediaStream | undefined;
    try {
      som = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!vivo.current) { som.getTracks().forEach((t) => t.stop()); return; }
      const gravador = new MediaRecorder(som, { mimeType: FORMATOS.find((f) => MediaRecorder.isTypeSupported(f)), audioBitsPerSecond: 32_000 });
      const partes: Blob[] = [], esta = { gravador, valeu: false }, inicio = Date.now(), faixa = som;
      gravador.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      gravador.onstop = () => {
        faixa.getTracks().forEach((t) => t.stop());
        atual.current = null;
        if (!vivo.current) return;
        setSegundos(null);
        if (!esta.valeu) return;
        if (Date.now() - inicio < 700 || !partes.length) aoErro('A gravação ficou curta demais. Tente de novo.');
        else aoPronto(new Blob(partes, { type: gravador.mimeType }));
      };
      atual.current = esta;
      gravador.start();
      setSegundos(0);
    } catch (e) {
      som?.getTracks().forEach((t) => t.stop());
      aoErro((e as Error).name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere o acesso ou escreva a mensagem.' : 'Não consegui usar o microfone. Escreva a mensagem ou envie um arquivo de áudio.');
    } finally { abrindo.current = false; }
  };
  return { segundos, iniciar, enviar: () => parar(true), cancelar: () => parar(false), pode: typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices };
}

export function Gravando({ g }: { g: ReturnType<typeof usarGravador> }) {
  const s = g.segundos ?? 0, campo = useRef<HTMLButtonElement>(null);
  useEffect(() => { campo.current?.focus(); }, []);
  return <>
    <button type="button" className="icone" aria-label="Descartar gravação" onClick={g.cancelar}><Icone nome="lixo" /></button>
    <p className="gravando"><i /><span role="status">Gravando</span><time>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</time></p>
    <button ref={campo} type="button" className="icone enviar" aria-label="Enviar gravação" onClick={g.enviar}><Icone nome="ir" /></button>
  </>;
}
