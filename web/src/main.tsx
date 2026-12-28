import '@fontsource-variable/figtree';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Chat } from './chat.tsx';
import { Entrada } from './entrada.tsx';
import './estilo.css';
import { ir, Link, useCaminho } from './navegar.tsx';
import { Painel } from './painel/casca.tsx';
import { aplicarTema } from './pecas.tsx';
import { Rosto } from './mascote.tsx';
import { Simulador } from './simulador.tsx';

const ANTIGOS: Record<string, string> = { '/chamados': '/painel/chamados', '/atendente': '/painel/chamados', '/painel/atendimento': '/painel/chamados', '/admin': '/painel/ia' };

function App() {
  const c = useCaminho();
  const novo = ANTIGOS[c];
  useEffect(() => { if (novo) ir(novo, true); }, [novo]);
  if (novo) return null;
  if (c === '/' || c === '/equipe') return <Entrada equipe={c === '/equipe'} />;
  if (c === '/chat') return <Chat />;
  if (c === '/simulador') return <Simulador />;
  if (c === '/painel' || c.startsWith('/painel/')) return <Painel tela={c.split('/')[2] ?? ''} />;
  return <main className="vazio-tela"><Rosto /><h1>Esta página não existe</h1><Link className="botao" href="/">Ir para o início</Link></main>;
}
aplicarTema();
createRoot(document.getElementById('raiz')!).render(<App />);
