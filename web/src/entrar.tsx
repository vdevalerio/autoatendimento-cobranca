import { useState } from 'react';
import { api } from './api.ts';

export function Entrar({ papel, aoEntrar }: { papel: 'admin' | 'atendente'; aoEntrar: () => void }) {
  const [erro, setErro] = useState('');
  return (
    <main className="entrar">
      <form onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try { await api('/api/entrar', { corpo: { papel, nome: f.get('nome') ?? '', senha: f.get('senha') } }); aoEntrar(); } catch (x) { setErro((x as Error).message); }
      }}>
        <h1>{papel === 'admin' ? 'Configuração da IA' : 'Painel do atendente'}</h1>
        {papel === 'atendente' && <label>Seu nome<input name="nome" required minLength={2} maxLength={60} autoComplete="name" /></label>}
        <label>Senha<input name="senha" type="password" required autoComplete="current-password" /></label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao cheio">Entrar</button>
        <p className="menor">A senha foi criada pelo setup e está no arquivo .env.</p>
      </form>
    </main>
  );
}
