import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cpfValido, soDigitos } from '../../server/dominio/cpf.ts';
import { api, ErroApi } from './api.ts';
import type { Estado } from './chat.tsx';
import { PESSOAS, type CodigoDemo } from './demo.ts';
import { Cena, type Humor } from './mascote.tsx';
import { Link, ir } from './navegar.tsx';
import type { Eu } from './painel/casca.tsx';
import { BotaoTema, CampoSenha, Icone } from './pecas.tsx';

type Reagir = (h: Humor, coberto?: boolean, dica?: string) => void;
const mascara = (v: string) => soDigitos(v).slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');

function EntrarAssociado({ demo, reagir }: { demo: boolean; reagir: Reagir }) {
  const [passo, setPasso] = useState<'abrindo' | 'continuar' | 'cpf' | 'codigo'>('abrindo');
  const [conversa, setConversa] = useState<Estado | null>(null);
  const [cpf, setCpf] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [recebido, setRecebido] = useState<CodigoDemo | null>(null);
  const visto = useRef(0);

  /** A tela só mostra: CPF e código passam pela mesma porta e pelas mesmas regras do chat. */
  const ler = async () => {
    const e = await api<Estado>(`/api/conversa?desde=${visto.current}`);
    visto.current = Math.max(visto.current, e.mensagens.at(-1)?.id ?? 0);
    return { e, resposta: e.mensagens.filter((m) => m.autor === 'assistente').at(-1)?.texto ?? '' };
  };
  const falhou = (m: string) => { setErro(m); reagir('erro'); };

  useEffect(() => {
    ler().then(({ e }) => { setConversa(e); setPasso(e.status === 'encerrada' ? 'cpf' : e.esperandoCodigo ? 'codigo' : e.mensagens.length ? 'continuar' : 'cpf'); }, () => setPasso('cpf'));
  }, []);
  useEffect(() => {
    if (passo !== 'codigo') return;
    const passar = async () => {
      try { const { e, resposta } = await ler(); if (!e.esperandoCodigo && !e.identificado) { setPasso('cpf'); falhou(resposta || 'O código venceu. Informe o CPF para receber outro.'); } } catch { /* tenta de novo no próximo ciclo */ }
      if (demo) await api<CodigoDemo[]>('/api/demo/codigos').then((l) => setRecebido(l[0] ?? null), () => {});
    };
    const t = setInterval(passar, 1500);
    return () => clearInterval(t);
  }, [passo, demo]);

  const mandar = async (texto: string) => {
    setErro(''); setOcupado(true);
    try {
      const atual = await api<Estado>('/api/conversa?desde=0').catch((x) => { if (x instanceof ErroApi && x.status === 401) return null; throw x; });
      if (!atual || atual.status === 'encerrada') { await api('/api/conversas', { metodo: 'POST' }); visto.current = 0; }
      await api('/api/conversa/mensagens', { corpo: { id: crypto.randomUUID(), texto } });
      return await ler();
    } catch (x) { falhou((x as Error).message); return null; } finally { setOcupado(false); }
  };
  const enviarCpf = async () => {
    if (!cpfValido(cpf)) return falhou('Confira os 11 números do CPF.');
    const r = await mandar(cpf);
    if (!r) return;
    if (r.e.identificado) return ir('/chat');
    if (r.e.esperandoCodigo) { setCodigo(''); setRecebido(null); setPasso('codigo'); reagir('normal', false, 'O código chega no celular do cadastro.'); } else falhou(r.resposta);
  };
  const enviarCodigo = async (c = codigo) => {
    if (ocupado || !/^\d{6}$/.test(c)) return;
    const r = await mandar(c);
    if (!r) return;
    if (r.e.identificado) { reagir('feliz'); setTimeout(() => ir('/chat'), 700); return; }
    setCodigo(''); falhou(r.resposta);
    if (!r.e.esperandoCodigo) setPasso('cpf');
  };
  const outraPessoa = async () => {
    setOcupado(true);
    try { if (conversa?.status === 'bot') await api('/api/conversa/encerrar', { corpo: {} }); await api('/api/conversas', { metodo: 'POST' }); visto.current = 0; setConversa(null); setPasso('cpf'); }
    catch (x) { falhou((x as Error).message); }
    setOcupado(false);
  };

  if (passo === 'abrindo') return <p className="menor" role="status">Abrindo…</p>;
  if (passo === 'continuar') return (
    <div className="formulario">
      <div><h1>{conversa?.primeiroNome ? `Que bom te ver, ${conversa.primeiroNome}` : 'Você tem uma conversa aberta'}</h1><p>{conversa?.status === 'fila' ? 'Seu lugar na fila está guardado.' : conversa?.status === 'humano' ? 'Um atendente está com a sua conversa.' : 'Ela continua de onde parou.'}</p></div>
      <Link href="/chat" className="botao cheio">Continuar conversa <Icone nome="ir" /></Link>
      <button type="button" className="botao fantasma cheio" disabled={ocupado} onClick={outraPessoa}>Começar outra, com outro CPF</button>
      {erro && <p className="erro" role="alert">{erro}</p>}
    </div>
  );
  if (passo === 'codigo') return (
    <form className="formulario" onSubmit={(e) => { e.preventDefault(); void enviarCodigo(); }}>
      <div><h1>Digite o código</h1><p>Se o CPF estiver no cadastro, o contato registrado recebe 6 números. O código vale por 5 minutos.</p></div>
      <label className="campo">Código de 6 números
        <input className="codigo" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={codigo} aria-invalid={!!erro} onChange={(e) => { const c = soDigitos(e.target.value).slice(0, 6); setCodigo(c); if (c.length === 6) void enviarCodigo(c); }} />
      </label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado || codigo.length < 6}>{ocupado ? 'Conferindo…' : 'Entrar'}</button>
      <button type="button" className="discreto" onClick={() => { setErro(''); setPasso('cpf'); }}>Corrigir o CPF ou pedir outro código</button>
      {demo && <div className="demo" role="status"><strong><Icone nome="celular" />Celular de teste</strong>{recebido ? <><p>{recebido.texto}</p><button type="button" className="botao pequeno fantasma" onClick={() => { const c = /\d{6}/.exec(recebido.texto)?.[0] ?? ''; setCodigo(c); void enviarCodigo(c); }}>Usar este código</button></> : <p>Esperando o código chegar…</p>}</div>}
    </form>
  );
  return (
    <form className="formulario" onSubmit={(e) => { e.preventDefault(); void enviarCpf(); }}>
      <div><h1>Resolva suas mensalidades</h1><p>Informe o CPF do titular. Não precisa de senha nem de cadastro.</p></div>
      <label className="campo">CPF
        <input inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={cpf} aria-invalid={!!erro} onChange={(e) => { const v = mascara(e.target.value); setCpf(v); setErro(''); reagir('normal', false, cpfValido(v) ? 'CPF certinho. É só continuar.' : v ? 'Isso, estou acompanhando.' : ''); }} />
      </label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado || soDigitos(cpf).length < 11}>{ocupado ? 'Enviando…' : 'Continuar'}</button>
      <p className="menor centro">Só quer tirar uma dúvida? <Link href="/chat">Converse sem informar o CPF</Link></p>
      {demo && <details className="demo"><summary>CPFs fictícios para testar</summary><ul>{PESSOAS.map(([n, c, o]) => <li key={c}><button type="button" onClick={() => { setCpf(c); setErro(''); reagir('normal', false, 'CPF certinho. É só continuar.'); }}><strong>{n}</strong><span>{o}</span></button></li>)}</ul></details>}
    </form>
  );
}

const destino = (eu: Eu) => {
  const pedido = new URLSearchParams(location.search).get('ir') ?? '';
  return /^\/painel\/[a-z]+$/.test(pedido) ? pedido : eu.inicio ? `/painel/${eu.inicio}` : '/painel';
};

function EntrarEquipe({ demo, reagir }: { demo: boolean; reagir: Reagir }) {
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { api<Eu>('/api/eu').then((eu) => ir(destino(eu), true), () => {}); }, []);
  return (
    <form className="formulario" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setOcupado(true); setErro('');
      try { const eu = await api<Eu>('/api/entrar', { corpo: { email: f.get('email'), senha: f.get('senha') } }); reagir('feliz'); setTimeout(() => ir(destino(eu), true), 700); }
      catch (x) { setErro((x as Error).message); reagir('erro'); setOcupado(false); }
    }}>
      <div><h1>Entrar no painel</h1><p>Você vai direto para a área do seu perfil.</p></div>
      <label className="campo">E-mail<input name="email" type="email" required autoComplete="username" autoFocus onChange={() => reagir('normal')} /></label>
      <CampoSenha rotulo="Senha" nome="senha" aoFocar={(d) => reagir('normal', d)} />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
      <p className="menor centro">Esqueceu a senha? Peça uma nova a quem administra a equipe.</p>
      {demo && <div className="demo"><strong><Icone nome="chave" />Acessos iniciais</strong><p>admin@associacao.local e atendente@associacao.local. As senhas estão no .env; veja com <code>make senhas</code>.</p></div>}
    </form>
  );
}

export function Entrada({ equipe }: { equipe: boolean }) {
  const [demo, setDemo] = useState(false);
  const [humor, setHumor] = useState<Humor>('normal');
  const [coberto, setCoberto] = useState(false);
  const [dica, setDica] = useState('');
  const reagir: Reagir = (h, c = false, d = '') => { setHumor(h); setCoberto(c); setDica(d); };
  useEffect(() => { api<{ demo: boolean }>('/api/demo').then((d) => setDemo(d.demo), () => {}); }, []);
  useEffect(() => { document.title = equipe ? 'Entrada da equipe' : 'Mensalidades | Atendimento 24 horas'; reagir('normal'); }, [equipe]);
  const porta = (href: string, ativa: boolean, icone: ReactNode, texto: string) => <Link href={href} aria-current={ativa ? 'page' : undefined}>{icone}{texto}</Link>;
  return (
    <div className={`entrada ${equipe ? 'da-equipe' : 'do-associado'}`}>
      <section className="palco" aria-label="Apresentação">
        <p className="marca"><Escudo />Central de mensalidades</p>
        <p className="chamada">{equipe ? 'O simples já está resolvido. O resto é com você.' : 'Atendimento a qualquer hora, sem fila.'}</p>
        <Cena key={equipe ? 'equipe' : 'associado'} humor={humor} coberto={coberto} equipe={equipe} dica={dica} />
      </section>
      <main className="acesso">
        <div className="canto"><BotaoTema /></div>
        <nav className="portas" aria-label="Quem está entrando">
          {porta('/', !equipe, <Icone nome="pessoa" />, 'Sou associado')}
          {porta('/equipe', equipe, <Icone nome="fone" />, 'Sou da equipe')}
        </nav>
        {equipe ? <EntrarEquipe demo={demo} reagir={reagir} /> : <EntrarAssociado demo={demo} reagir={reagir} />}
      </main>
    </div>
  );
}

export const Escudo = () => <svg className="escudo" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2l12 4v9c0 8-5 13-12 15C9 28 4 23 4 15V6z" /><path d="M10 16l4 4 8-9" /></svg>;
