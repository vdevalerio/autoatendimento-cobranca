import { useEffect, useRef, useState } from 'react';
import { cpfValido, soDigitos } from '../../server/dominio/cpf.ts';
import { api, ErroApi } from './api.ts';
import type { Estado } from './chat.tsx';
import { PESSOAS, type CodigoDemo } from './demo.ts';
import { Cena, type Humor } from './mascote.tsx';
import { Link, ir } from './navegar.tsx';
import type { Eu } from './painel/casca.tsx';
import { CampoSenha, Icone } from './pecas.tsx';
import { BotaoTema } from './tema.tsx';

type Reagir = (h: Humor, coberto?: boolean, dica?: string) => void;
const mascara = (v: string) => soDigitos(v).slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
const temLetra = (v: string) => /[^\d.\-\s]/.test(v);
/** Só número é CPF e ganha a máscara. Com a primeira letra ou @ vira e-mail, sem a pontuação que a máscara pôs. */
const arrumar = (v: string, antes: string) => (!temLetra(v) ? mascara(v) : !temLetra(antes) && antes && v.startsWith(antes) ? soDigitos(antes) + v.slice(antes.length) : v.trimStart());
const destino = (eu: Eu) => {
  const pedido = new URLSearchParams(location.search).get('ir') ?? '';
  return /^\/painel\/[a-z]+$/.test(pedido) ? pedido : eu.inicio ? `/painel/${eu.inicio}` : '/painel';
};

/** Uma entrada só. CPF recebe o código e abre a conversa; e-mail pede a senha e abre a área do perfil. Quem decide o acesso é o servidor. */
function Entrar({ demo, reagir }: { demo: boolean; reagir: Reagir }) {
  const [passo, setPasso] = useState<'abrindo' | 'continuar' | 'inicio' | 'codigo'>('abrindo');
  const [conversa, setConversa] = useState<Estado | null>(null);
  const [quem, setQuem] = useState('');
  const [letras, setLetras] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [recebido, setRecebido] = useState<CodigoDemo | null>(null);
  const visto = useRef(0);
  const outraPessoa = useRef(false);
  const campo = useRef<HTMLInputElement>(null);
  const email = temLetra(quem);

  /** A tela só mostra: CPF e código passam pela mesma porta e pelas mesmas regras do chat. */
  const ler = async () => {
    const e = await api<Estado>(`/api/conversa?desde=${visto.current}`);
    visto.current = Math.max(visto.current, e.mensagens.at(-1)?.id ?? 0);
    return { e, resposta: e.mensagens.filter((m) => m.autor === 'assistente').at(-1)?.texto ?? '' };
  };
  const falhou = (m: string) => { setErro(m); reagir('erro'); };

  useEffect(() => {
    api<Eu>('/api/eu').then((eu) => ir(destino(eu), true), () => {
      if (new URLSearchParams(location.search).has('ir')) return setPasso('inicio'); // veio do painel: a sessão venceu
      ler().then(({ e }) => { setConversa(e); setPasso(e.status === 'encerrada' ? 'inicio' : e.esperandoCodigo ? 'codigo' : e.mensagens.length ? 'continuar' : 'inicio'); }, () => setPasso('inicio'));
    });
  }, []);
  useEffect(() => {
    if (passo !== 'codigo') return;
    const passar = async () => {
      try { const { e, resposta } = await ler(); if (!e.esperandoCodigo && !e.identificado) { setPasso('inicio'); falhou(resposta || 'O código venceu. Informe o CPF para receber outro.'); } } catch { /* tenta de novo no próximo ciclo */ }
      if (demo) await api<CodigoDemo[]>('/api/demo/codigos').then((l) => setRecebido(l[0] ?? null), () => {});
    };
    const t = setInterval(passar, 1500);
    return () => clearInterval(t);
  }, [passo, demo]);

  const mandar = async (texto: string) => {
    setErro(''); setOcupado(true);
    try {
      let atual = await api<Estado>('/api/conversa?desde=0').catch((x) => { if (x instanceof ErroApi && x.status === 401) return null; throw x; });
      // a conversa aberta é de outra pessoa: só fecha quando o CPF novo é mandado de verdade
      if (atual && outraPessoa.current) { if (atual.status === 'bot') await api('/api/conversa/encerrar', { corpo: {} }); atual = null; }
      if (!atual || atual.status === 'encerrada') { await api('/api/conversas', { metodo: 'POST' }); visto.current = 0; outraPessoa.current = false; }
      await api('/api/conversa/mensagens', { corpo: { id: crypto.randomUUID(), texto } });
      return await ler();
    } catch (x) { falhou((x as Error).message); return null; } finally { setOcupado(false); }
  };
  const enviarCpf = async () => {
    if (!cpfValido(quem)) return falhou(quem ? 'Confira os 11 números do CPF, ou digite o seu e-mail.' : 'Digite o CPF ou o e-mail.');
    const r = await mandar(quem);
    if (!r) return;
    if (r.e.identificado) return ir('/chat');
    if (r.e.esperandoCodigo) { setCodigo(''); setRecebido(null); setPasso('codigo'); reagir('normal', false, 'O código chega no celular do cadastro.'); } else falhou(r.resposta);
  };
  const enviarSenha = async (senha: string) => {
    if (!/^\S+@\S+$/.test(quem.trim())) return falhou('Confira o e-mail.');
    if (!senha) { document.querySelector<HTMLInputElement>('[name="senha"]')?.focus(); return setErro('Digite a senha.'); }
    setOcupado(true); setErro('');
    try { const eu = await api<Eu>('/api/entrar', { corpo: { email: quem.trim(), senha } }); reagir('feliz'); setTimeout(() => ir(destino(eu), true), 700); }
    catch (x) { falhou((x as Error).message); setOcupado(false); }
  };
  const enviarCodigo = async (c = codigo) => {
    if (ocupado || !/^\d{6}$/.test(c)) return;
    const r = await mandar(c);
    if (!r) return;
    if (r.e.identificado) { reagir('feliz'); setTimeout(() => ir('/chat'), 700); return; }
    setCodigo(''); falhou(r.resposta);
    if (!r.e.esperandoCodigo) setPasso('inicio');
  };
  const escrever = (v: string) => { setQuem(v); setErro(''); reagir('normal', false, temLetra(v) ? '' : cpfValido(v) ? 'CPF certinho. É só continuar.' : v ? 'Isso, estou acompanhando.' : ''); };

  if (passo === 'abrindo') return <p className="menor" role="status">Abrindo…</p>;
  if (passo === 'continuar') return (
    <div className="formulario passo" key="continuar">
      <div><h1>{conversa?.primeiroNome ? `Que bom te ver, ${conversa.primeiroNome}` : 'Você tem uma conversa aberta'}</h1><p>{conversa?.status === 'fila' ? 'Seu lugar na fila está guardado.' : conversa?.status === 'humano' ? 'Um atendente está com a sua conversa.' : 'Ela continua de onde parou.'}</p></div>
      <Link href="/chat" className="botao cheio">Continuar conversa <Icone nome="ir" /></Link>
      <button type="button" className="botao fantasma cheio" onClick={() => { outraPessoa.current = true; setPasso('inicio'); }}>Entrar com outro CPF ou e-mail</button>
    </div>
  );
  if (passo === 'codigo') return (
    <form className="formulario passo" key="codigo" onSubmit={(e) => { e.preventDefault(); void enviarCodigo(); }}>
      <div><h1>Digite o código</h1><p>Se o CPF estiver no cadastro, o contato registrado recebe 6 números. O código vale por 5 minutos.</p></div>
      <label className="campo">Código de 6 números
        <input className="codigo" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={codigo} aria-invalid={!!erro} onChange={(e) => { const c = soDigitos(e.target.value).slice(0, 6); setCodigo(c); if (c.length === 6) void enviarCodigo(c); }} />
      </label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado || codigo.length < 6}>{ocupado ? 'Conferindo…' : 'Entrar'}</button>
      <button type="button" className="discreto" onClick={() => { setErro(''); setPasso('inicio'); }}>Corrigir o CPF ou pedir outro código</button>
      {demo && <div className="demo" role="status"><strong><Icone nome="celular" />Celular de teste</strong>{recebido ? <><p>{recebido.texto}</p><button type="button" className="botao pequeno fantasma" onClick={() => { const c = /\d{6}/.exec(recebido.texto)?.[0] ?? ''; setCodigo(c); void enviarCodigo(c); }}>Usar este código</button></> : <p>Esperando o código chegar…</p>}</div>}
    </form>
  );
  return (
    <form className="formulario passo" key="inicio" noValidate onSubmit={(e) => { e.preventDefault(); if (email) void enviarSenha(String(new FormData(e.currentTarget).get('senha') ?? '')); else void enviarCpf(); }}>
      <div><h1>Entre para continuar</h1><p>Com o CPF, você recebe um código. Com o <span className="sem-quebra">e-mail</span>, usa a sua senha.</p></div>
      <div className="quem-entra">
        <label className="campo">CPF ou e-mail
          <span className="com-botao">
            {/* no celular começa pelo teclado de números, que serve à maioria; o botão troca para letras */}
            <input ref={campo} name="quem" inputMode={letras || email ? 'email' : 'numeric'} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={200} placeholder="000.000.000-00" value={quem} aria-invalid={!!erro} onChange={(e) => escrever(arrumar(e.target.value, quem))} />
            <button type="button" className="icone teclado" aria-label={letras ? 'Usar o teclado de números' : 'Usar o teclado de letras, para e-mail'} onClick={() => { setLetras(!letras); campo.current?.blur(); setTimeout(() => campo.current?.focus(), 60); }}>{letras ? '123' : '@'}</button>
          </span>
        </label>
        {/* sempre na página, para o gerenciador de senhas preencher os dois campos de uma vez */}
        <div className={`abre ${email ? 'aberta' : ''}`} inert={!email}><div><CampoSenha rotulo="Senha" nome="senha" aoFocar={(d) => reagir('normal', d)} /></div></div>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado}>{ocupado ? 'Entrando…' : email ? 'Entrar' : 'Continuar'}</button>
      {email ? <p className="menor centro">Esqueceu a senha? Peça uma nova a quem administra a equipe.</p> : <p className="menor centro">Só quer tirar uma dúvida? <Link href="/chat">Converse sem se identificar</Link></p>}
      {demo && <details className="demo"><summary>Acessos para testar</summary><ul>
        {PESSOAS.map(([n, c, o]) => <li key={c}><button type="button" onClick={() => escrever(c)}><strong>{n}</strong><span>{o}</span></button></li>)}
        {['admin@associacao.local', 'atendente@associacao.local'].map((m) => <li key={m}><button type="button" onClick={() => escrever(m)}><strong>{m}</strong><span>Equipe. A senha aparece com make senhas.</span></button></li>)}
      </ul></details>}
    </form>
  );
}

export function Entrada() {
  const [demo, setDemo] = useState(false);
  const [humor, setHumor] = useState<Humor>('normal');
  const [coberto, setCoberto] = useState(false);
  const [dica, setDica] = useState('');
  const reagir: Reagir = (h, c = false, d = '') => { setHumor(h); setCoberto(c); setDica(d); };
  useEffect(() => { document.title = 'Mensalidades | Atendimento 24 horas'; api<{ demo: boolean }>('/api/demo').then((d) => setDemo(d.demo), () => {}); }, []);
  return (
    <div className="entrada">
      <section className="palco" aria-label="Apresentação">
        <p className="marca"><Escudo />Central de mensalidades</p>
        <p className="chamada">Atendimento a qualquer hora, sem fila.</p>
        <Cena humor={humor} coberto={coberto} dica={dica} />
      </section>
      <main className="acesso">
        <div className="canto"><BotaoTema /></div>
        <Entrar demo={demo} reagir={reagir} />
        <p className="pe-acesso"><Link href="/documentacao">Documentação do projeto</Link></p>
      </main>
    </div>
  );
}

export const Escudo = () => <svg className="escudo" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2l12 4v9c0 8-5 13-12 15C9 28 4 23 4 15V6z" /><path d="M10 16l4 4 8-9" /></svg>;
