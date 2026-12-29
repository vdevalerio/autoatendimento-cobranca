import { useCallback, useEffect, useState } from 'react';
import { CORES, EXCLUSIVAS, normalizar, type Permissao, PERMISSOES, type Tela, TELAS, telaInicial, TODAS } from '../../../server/acesso/permissoes.ts';
import { api } from '../api.ts';
import { avisar, avisarErro, usarErroFlutuante } from '../avisos.tsx';
import { Falha, Icone, Modal, Selo } from '../pecas.tsx';
import { type Coluna, Tabela } from '../tabela.tsx';
import type { PropsTela } from './casca.tsx';

export interface Perfil { id: string; nome: string; descricao: string; cor: string; permissoes: Permissao[]; inicio: string; protegido: boolean; usuarios: number }
type Rascunho = Omit<Perfil, 'id' | 'protegido' | 'usuarios'> & { id?: string };
const NOVO: Rascunho = { nome: '', descricao: '', cor: 'verde', permissoes: ['conversas.ver'], inicio: 'chamados' };
const GRUPOS = [...new Set(TODAS.map((p) => PERMISSOES[p].grupo))];
const NOME_COR: Record<string, string> = { azul: 'Azul', violeta: 'Violeta', verde: 'Verde', ambar: 'Âmbar', rosa: 'Rosa', cinza: 'Cinza' };
const pessoas = (n: number) => (n === 0 ? 'Ninguém usa' : n === 1 ? '1 pessoa' : `${n} pessoas`);

function Editor({ inicial, pode, aoErro, aoFechar, aoSalvar }: Pick<PropsTela, 'pode' | 'aoErro'> & { inicial: Rascunho; aoFechar: () => void; aoSalvar: () => void }) {
  const [r, setR] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const telas = (Object.keys(TELAS) as Tela[]).filter((t) => r.permissoes.includes(TELAS[t].exige));
  const alternar = (p: Permissao) => {
    let l = r.permissoes.includes(p) ? r.permissoes.filter((x) => x !== p) : [...r.permissoes, p];
    if (p === 'conversas.ver' && !l.includes(p)) l = l.filter((x) => x !== 'conversas.atender'); // atender depende de ver
    const permissoes = normalizar(l);
    setR({ ...r, permissoes, inicio: telaInicial(r.inicio, permissoes) ?? r.inicio });
  };
  return (
    <Modal titulo={r.id ? `Editar ${inicial.nome}` : 'Novo perfil'} aoFechar={aoFechar} largo>
      <form className="formulario" onSubmit={async (e) => {
        e.preventDefault(); setOcupado(true);
        const { id, ...corpo } = r;
        try { await api(id ? `/api/perfis/${id}` : '/api/perfis', { metodo: id ? 'PUT' : 'POST', corpo }); aoSalvar(); } catch (x) { avisarErro(aoErro(x)); setOcupado(false); }
      }}>
        <div className="dupla">
          <label className="campo">Nome<input required minLength={2} maxLength={40} autoFocus placeholder="Ex.: Supervisão" value={r.nome} onChange={(e) => setR({ ...r, nome: e.target.value })} /></label>
          <label className="campo">Descrição<input maxLength={200} placeholder="Para que serve" value={r.descricao} onChange={(e) => setR({ ...r, descricao: e.target.value })} /></label>
        </div>
        <fieldset className="cores"><legend>Cor da etiqueta</legend>{CORES.map((c) => <label key={c} className={`cor-${c}`} title={NOME_COR[c]}><input type="radio" name="cor" aria-label={NOME_COR[c]} checked={r.cor === c} onChange={() => setR({ ...r, cor: c })} /></label>)}<Selo cor={r.cor}>{r.nome || 'Prévia'}</Selo></fieldset>
        <div className="grupos">{GRUPOS.map((g) => (
          <fieldset key={g}><legend>{g}</legend>{TODAS.filter((p) => PERMISSOES[p].grupo === g && !EXCLUSIVAS.includes(p)).map((p) => (
            <label key={p} className="chave"><input type="checkbox" role="switch" checked={r.permissoes.includes(p)} disabled={!pode(p)} onChange={() => alternar(p)} /><span>{PERMISSOES[p].nome}<span className="menor">{pode(p) ? PERMISSOES[p].descricao : 'Você não tem esta permissão, então não pode concedê-la.'}</span></span></label>))}</fieldset>))}</div>
        <fieldset className="escolhas"><legend>Tela que abre depois do login</legend>{telas.length ? telas.map((t) => <label key={t} className="escolha"><input type="radio" name="inicio" checked={r.inicio === t} onChange={() => setR({ ...r, inicio: t })} /><Icone nome={t} />{TELAS[t].nome}</label>) : <p className="menor">Ligue uma permissão para escolher.</p>}</fieldset>
        <div className="linha-acoes"><button className="botao" disabled={ocupado || !telas.length}>{ocupado ? 'Salvando…' : r.id ? 'Salvar' : 'Criar perfil'}</button><button type="button" className="botao fantasma" onClick={aoFechar}>Cancelar</button></div>
      </form>
    </Modal>
  );
}

export function Perfis({ eu, pode, aoErro }: PropsTela) {
  const [lista, setLista] = useState<Perfil[] | null>(null);
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [apagar, setApagar] = useState<Perfil | null>(null);
  const carregar = useCallback(() => api<{ perfis: Perfil[] }>('/api/perfis').then((r) => { setLista(r.perfis); setErro(''); }, (e) => setErro(aoErro(e))), [aoErro]);
  usarErroFlutuante(lista && erro);
  useEffect(() => { document.title = 'Perfis de acesso'; void carregar(); }, [carregar]);
  const travado = (p: Perfil) => (p.protegido ? 'Fixo, para nunca faltar quem administre.' : p.id === eu.perfil.id ? 'É o seu perfil. Outra pessoa precisa editar.' : !p.permissoes.every(pode) ? 'Pode mais do que você.' : null);
  const colunas: Coluna<Permissao>[] = [
    { id: 'permissao', titulo: 'Permissão', valor: (x) => PERMISSOES[x].nome },
    { id: 'grupo', titulo: 'Área', valor: (x) => PERMISSOES[x].grupo, filtro: (x) => PERMISSOES[x].grupo },
    ...(lista ?? []).map((p): Coluna<Permissao> => ({ id: p.id, titulo: <Selo cor={p.cor}>{p.nome}</Selo>, nome: p.nome, valor: (x) => (p.permissoes.includes(x) ? 0 : 1),
      celula: (x) => (p.permissoes.includes(x) ? <span className="sim"><Icone nome="certo" /><span className="oculto">Sim</span></span> : <span className="nao">Não</span>) })),
  ];
  return (
    <main className="pagina larga">
      <header className="cabecalho"><div><h1>Perfis de acesso</h1><p>Crie quantos precisar. A mudança vale na hora, até para quem já está no painel.</p></div><button type="button" className="botao" onClick={() => setEditando(NOVO)}><Icone nome="mais" />Novo perfil</button></header>
      {erro && !lista && <Falha texto={erro} tentar={carregar} />}
      {!lista ? !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div> : <>
        <ul className="fichas">{lista.map((p) => { const motivo = travado(p); return (
          <li key={p.id}>
            <header><Selo cor={p.cor}>{p.nome}</Selo><span className="menor">{pessoas(p.usuarios)}</span></header>
            <p>{p.descricao || 'Sem descrição.'}</p>
            <p className="menor">Abre em {TELAS[p.inicio as Tela]?.nome ?? 'nenhuma tela'}</p>
            <footer>{motivo ? <span className="menor">{motivo}</span> : <><button type="button" className="botao pequeno fantasma" onClick={() => setEditando(p)}>Editar</button>
              <button type="button" className="icone" aria-label={`Apagar ${p.nome}`} disabled={p.usuarios > 0} title={p.usuarios ? 'Mude o perfil das pessoas antes de apagar' : undefined} onClick={() => setApagar(p)}><Icone nome="lixo" /></button></>}
              {p.permissoes.every(pode) && <button type="button" className="icone" aria-label={`Duplicar ${p.nome}`} title="Duplicar" onClick={() => setEditando({ nome: `${p.nome} (cópia)`.slice(0, 40), descricao: p.descricao, cor: p.cor, permissoes: normalizar(p.permissoes), inicio: p.inicio })}><Icone nome="copiar" /></button>}</footer>
          </li>); })}</ul>
        <section className="bloco sem-margem"><h2>Quem pode o quê</h2>
          <Tabela titulo="Permissões por perfil" classe="matriz" itens={TODAS} colunas={colunas} chave={(x) => x} busca={(x) => `${PERMISSOES[x].nome} ${PERMISSOES[x].grupo}`} dicaBusca="Buscar permissão" /></section>
      </>}
      {editando && <Editor inicial={editando} pode={pode} aoErro={aoErro} aoFechar={() => setEditando(null)} aoSalvar={() => { avisar(editando.id ? 'Perfil salvo. Já vale para quem está no painel.' : 'Perfil criado.'); setEditando(null); void carregar(); }} />}
      {apagar && <Modal titulo={`Apagar o perfil ${apagar.nome}?`} aoFechar={() => setApagar(null)}><div className="formulario"><p>Ninguém usa este perfil. Não dá para desfazer.</p>
        <div className="linha-acoes"><button type="button" className="botao perigo" onClick={async () => { try { await api(`/api/perfis/${apagar.id}`, { metodo: 'DELETE' }); avisar(`Perfil ${apagar.nome} apagado.`); await carregar(); } catch (e) { avisarErro(aoErro(e)); } setApagar(null); }}>Apagar perfil</button><button type="button" className="botao fantasma" onClick={() => setApagar(null)}>Cancelar</button></div></div></Modal>}
    </main>
  );
}
