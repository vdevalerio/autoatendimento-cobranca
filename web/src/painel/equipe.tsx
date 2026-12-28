import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Avatar, Icone, Modal, Selo } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';
import type { Perfil } from './perfis.tsx';

interface Usuario { id: string; nome: string; email: string; ativo: boolean; trocarSenha: boolean; ultimoAcesso: string | null; perfil: { id: string; nome: string; cor: string } }
const quando = (d: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca entrou');

export function Equipe({ eu, pode, aoErro }: PropsTela) {
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState<Usuario | 'novo' | null>(null);
  const [erroForm, setErroForm] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [senha, setSenha] = useState<{ nome: string; email: string; senha: string } | null>(null);
  const [copiou, setCopiou] = useState(false);
  const [redefinir, setRedefinir] = useState<Usuario | null>(null);
  const [busca, setBusca] = useState('');

  const carregar = useCallback(async () => {
    try { const [u, p] = await Promise.all([api<Usuario[]>('/api/usuarios'), api<{ perfis: Perfil[] }>('/api/perfis')]); setLista(u); setPerfis(p.perfis); setErro(''); } catch (e) { setErro(aoErro(e)); }
  }, [aoErro]);
  useEffect(() => { document.title = 'Equipe'; void carregar(); }, [carregar]);

  // o servidor recusa de qualquer jeito; aqui só evita oferecer o que não vai funcionar
  const alcanca = (id: string) => perfis.find((p) => p.id === id)?.permissoes.every(pode) ?? false;
  const abrir = (u: Usuario | 'novo') => { setErroForm(''); setEditando(u); };
  const mostrarSenha = (s: { nome: string; email: string; senha: string }) => { setCopiou(false); setSenha(s); };
  const termo = busca.trim().toLowerCase();
  const visiveis = lista?.filter((u) => !termo || `${u.nome} ${u.email} ${u.perfil.nome}`.toLowerCase().includes(termo));
  const u = editando === 'novo' ? null : editando;
  const souEu = u?.id === eu.id;

  return (
    <main className="pagina larga">
      <header className="cabecalho"><div><h1>Equipe</h1><p>Cada pessoa entra com o próprio e-mail. O perfil define o que ela vê e faz.</p></div><button type="button" className="botao" onClick={() => abrir('novo')}><Icone nome="mais" />Adicionar pessoa</button></header>
      {erro && <p className="faixa alerta" role="alert">{erro}</p>}
      {!visiveis ? !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div> : (
        <section className="bloco sem-margem">
          <div className="ferramentas"><label className="busca"><Icone nome="busca" /><input type="search" placeholder="Nome, e-mail ou perfil" aria-label="Buscar pessoa" value={busca} onChange={(e) => setBusca(e.target.value)} /></label></div>
          <table className="dados">
            <thead><tr><th scope="col">Pessoa</th><th scope="col">Perfil</th><th scope="col">Situação</th><th scope="col">Último acesso</th><th scope="col"><span className="oculto">Ações</span></th></tr></thead>
            <tbody>{visiveis.map((x) => (
              <tr key={x.id} className={x.ativo ? '' : 'inativa'}>
                <th scope="row"><span className="pessoa"><Avatar nome={x.nome} cor={x.perfil.cor} /><span><strong>{x.nome}{x.id === eu.id && ' (você)'}</strong><span className="menor">{x.email}</span></span></span></th>
                <td data-rotulo="Perfil"><Selo cor={x.perfil.cor}>{x.perfil.nome}</Selo></td>
                <td data-rotulo="Situação">{!x.ativo ? 'Desativada' : x.trocarSenha ? 'Falta criar a senha' : 'Ativa'}</td>
                <td data-rotulo="Último acesso">{quando(x.ultimoAcesso)}</td>
                <td className="fim">{alcanca(x.perfil.id) && <><button type="button" className="icone" aria-label={`Editar ${x.nome}`} onClick={() => abrir(x)}><Icone nome="editar" /></button>{x.id !== eu.id && <button type="button" className="icone" aria-label={`Gerar nova senha para ${x.nome}`} onClick={() => { setErroForm(''); setRedefinir(x); }}><Icone nome="chave" /></button>}</>}</td>
              </tr>))}</tbody>
          </table>
          {!visiveis.length && <p className="menor centro vaga">Ninguém encontrado.</p>}
        </section>
      )}

      {editando && <Modal titulo={u ? `Editar ${u.nome}` : 'Adicionar pessoa'} aoFechar={() => setEditando(null)}>
        <form className="formulario" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const corpo = { nome: f.get('nome'), email: f.get('email'), perfilId: souEu ? eu.perfil.id : f.get('perfil'), ativo: u ? souEu || f.get('ativo') === 'on' : true };
          setOcupado(true); setErroForm('');
          try {
            if (u) await api(`/api/usuarios/${u.id}`, { metodo: 'PUT', corpo });
            else mostrarSenha({ nome: String(corpo.nome), email: String(corpo.email), senha: (await api<{ senha: string }>('/api/usuarios', { corpo })).senha });
            setEditando(null); await carregar();
          } catch (x) { setErroForm(aoErro(x)); }
          setOcupado(false);
        }}>
          <label className="campo">Nome <span className="menor">O associado vê este nome quando a pessoa atende.</span><input name="nome" required minLength={2} maxLength={60} defaultValue={u?.nome} autoFocus /></label>
          <label className="campo">E-mail<input name="email" type="email" required maxLength={200} defaultValue={u?.email} /></label>
          {souEu ? <p className="menor">Seu perfil é {eu.perfil.nome}. Outra pessoa com acesso precisa mudar isso por você.</p> : <>
            <fieldset className="escolhas empilhadas"><legend>Perfil</legend>{perfis.filter((p) => alcanca(p.id)).map((p, i) => <label key={p.id} className="escolha"><input type="radio" name="perfil" value={p.id} required defaultChecked={u ? u.perfil.id === p.id : i === 0 && !p.protegido} /><span><Selo cor={p.cor}>{p.nome}</Selo><span className="menor">{p.descricao || 'Sem descrição.'}</span></span></label>)}</fieldset>
            {u && <label className="chave"><input type="checkbox" name="ativo" role="switch" defaultChecked={u.ativo} /><span>Pode entrar no painel<span className="menor">Ao desligar, a pessoa sai na hora e as conversas dela voltam para a fila.</span></span></label>}
          </>}
          {erroForm && <p className="erro" role="alert">{erroForm}</p>}
          <div className="linha-acoes"><button className="botao" disabled={ocupado}>{ocupado ? 'Salvando…' : u ? 'Salvar' : 'Adicionar e gerar senha'}</button><button type="button" className="botao fantasma" onClick={() => setEditando(null)}>Cancelar</button></div>
        </form>
      </Modal>}

      {redefinir && <Modal titulo={`Gerar nova senha para ${redefinir.nome}?`} aoFechar={() => setRedefinir(null)}>
        <div className="formulario"><p>A senha atual deixa de valer e a pessoa sai do painel.</p>{erroForm && <p className="erro" role="alert">{erroForm}</p>}
          <div className="linha-acoes"><button type="button" className="botao" onClick={async () => { try { const r = await api<{ senha: string }>(`/api/usuarios/${redefinir.id}/senha`, { corpo: {} }); mostrarSenha({ ...redefinir, senha: r.senha }); setRedefinir(null); await carregar(); } catch (x) { setErroForm(aoErro(x)); } }}>Gerar nova senha</button><button type="button" className="botao fantasma" onClick={() => setRedefinir(null)}>Cancelar</button></div></div>
      </Modal>}

      {senha && <Modal titulo="Senha temporária" aoFechar={() => setSenha(null)}>
        <div className="formulario"><p>Entregue a {senha.nome}. Ela aparece só agora e precisa ser trocada na primeira entrada.</p>
          <p className="linha">{senha.email}<br /><strong>{senha.senha}</strong></p>
          <div className="linha-acoes"><button type="button" className="botao" onClick={() => navigator.clipboard.writeText(senha.senha).then(() => setCopiou(true), () => {})}><Icone nome={copiou ? 'certo' : 'copiar'} />{copiou ? 'Senha copiada' : 'Copiar senha'}</button><button type="button" className="botao fantasma" onClick={() => setSenha(null)}>Já anotei</button></div></div>
      </Modal>}
    </main>
  );
}
