import { useCallback, useEffect, useState } from 'react';
import { type Permissao, type Tela, TELAS } from '../../../server/acesso/permissoes.ts';
import { api, ErroApi } from '../api.ts';
import { Escudo } from '../entrada.tsx';
import { Rosto } from '../mascote.tsx';
import { ir, Link } from '../navegar.tsx';
import { Avatar, BotaoTema, CampoSenha, Icone, Modal, Selo } from '../pecas.tsx';
import { Canais } from './canais.tsx';
import { Modelos } from './modelos.tsx';
import { Chamados } from './chamados.tsx';
import { Equipe } from './equipe.tsx';
import { Ia } from './ia.tsx';
import { Indicadores } from './indicadores.tsx';
import { Perfis } from './perfis.tsx';

export interface Eu { id: string; nome: string; email: string; perfil: { id: string; nome: string; cor: string }; permissoes: Permissao[]; inicio: Tela | null; trocarSenha: boolean }
export interface PropsTela { eu: Eu; pode: (p: Permissao) => boolean; aoErro: (e: unknown) => string }
const PAGINA: Record<Tela, (p: PropsTela) => React.JSX.Element> = { chamados: Chamados, indicadores: Indicadores, canais: Canais, ia: Ia, modelos: Modelos, equipe: Equipe, perfis: Perfis };

function TrocarSenha({ obrigatoria, aoTrocar }: { obrigatoria?: boolean; aoTrocar: () => void }) {
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <form className="formulario" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (f.get('nova') !== f.get('repetida')) return setErro('As duas senhas novas estão diferentes.');
      setOcupado(true); setErro('');
      try { await api('/api/eu/senha', { metodo: 'PUT', corpo: { atual: f.get('atual'), nova: f.get('nova') } }); aoTrocar(); } catch (x) { setErro((x as Error).message); setOcupado(false); }
    }}>
      <CampoSenha rotulo={obrigatoria ? 'Senha temporária' : 'Senha atual'} nome="atual" />
      <CampoSenha rotulo="Nova senha, com 10 caracteres ou mais" nome="nova" novo />
      <CampoSenha rotulo="Repita a nova senha" nome="repetida" novo />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao cheio" disabled={ocupado}>{ocupado ? 'Trocando…' : 'Trocar senha'}</button>
    </form>
  );
}

export function Painel({ tela }: { tela: string }) {
  const [eu, setEu] = useState<Eu | null>(null);
  const [erro, setErro] = useState('');
  const [senha, setSenha] = useState(false);
  const carregar = useCallback(() => api<Eu>('/api/eu').then((x) => { setEu(x); setErro(''); }, (e: ErroApi) => {
    if (e.status === 401) ir(`/equipe?ir=${encodeURIComponent(location.pathname)}`, true); else setErro(e.message);
  }), []);
  // de tempos em tempos: se mudarem o perfil da pessoa, o menu acompanha sem ela sair
  useEffect(() => { void carregar(); const t = setInterval(carregar, 30_000); return () => clearInterval(t); }, [carregar]);
  const aoErro = useCallback((e: unknown) => { if (e instanceof ErroApi && (e.status === 401 || e.status === 403)) void carregar(); return (e as Error).message; }, [carregar]);
  const inicio = eu?.inicio;
  useEffect(() => { if (!tela && inicio) ir(`/painel/${inicio}`, true); }, [tela, inicio]);
  // No celular o menu rola de lado: a área aberta fica sempre à vista.
  useEffect(() => { document.querySelector('.menu nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tela, eu]);

  if (!eu) return <main className="vazio-tela"><Rosto /><p role="status">{erro || 'Abrindo o painel…'}</p>{erro && <button className="botao" onClick={carregar}>Tentar de novo</button>}</main>;
  const sair = () => api('/api/sair', { corpo: {} }).then(() => ir('/equipe', true), (e) => setErro((e as Error).message));
  if (eu.trocarSenha) return <main className="vazio-tela"><Rosto /><h1>Crie a sua senha, {eu.nome.split(' ')[0]}</h1><p>A senha que você recebeu é temporária.</p><TrocarSenha obrigatoria aoTrocar={carregar} /><button className="discreto" onClick={sair}>Sair</button></main>;

  const pode = (p: Permissao) => eu.permissoes.includes(p);
  const menu = (Object.keys(TELAS) as Tela[]).filter((t) => pode(TELAS[t].exige));
  const atual = menu.find((t) => t === tela);
  const Pagina = atual && PAGINA[atual];
  return (
    <div className="painel">
      <aside className="menu">
        <Link href="/painel" className="marca"><Escudo /><span>Painel da equipe</span></Link>
        <nav aria-label="Áreas do painel">{menu.map((t) => <Link key={t} href={`/painel/${t}`} aria-current={t === atual ? 'page' : undefined}><Icone nome={t} /><span>{TELAS[t].nome}</span></Link>)}</nav>
        <div className="conta">
          <div className="quem-sou"><Avatar nome={eu.nome} cor={eu.perfil.cor} /><div><strong>{eu.nome}</strong><Selo cor={eu.perfil.cor}>{eu.perfil.nome}</Selo></div></div>
          <div className="botoes"><BotaoTema /><button type="button" className="icone" aria-label="Minha senha" onClick={() => setSenha(true)}><Icone nome="chave" /></button><button type="button" className="icone" aria-label="Sair" onClick={sair}><Icone nome="sair" /></button></div>
        </div>
      </aside>
      {Pagina ? <Pagina eu={eu} pode={pode} aoErro={aoErro} /> : (
        <main className="vazio-tela"><Rosto /><h1>{menu.length ? 'Seu perfil não abre esta área' : 'Seu perfil ainda não abre nenhuma área'}</h1><p>Você está como {eu.perfil.nome}. Se precisa deste acesso, fale com quem administra os perfis.</p>{eu.inicio && <Link className="botao" href={`/painel/${eu.inicio}`}>Ir para {TELAS[eu.inicio].nome}</Link>}</main>
      )}
      {senha && <Modal titulo="Minha senha" aoFechar={() => setSenha(false)}><TrocarSenha aoTrocar={() => setSenha(false)} /></Modal>}
    </div>
  );
}
