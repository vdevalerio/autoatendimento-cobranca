import { useCallback, useEffect, useState } from 'react';
import { api, data, hora } from '../api.ts';
import { Falha } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';

interface Campo { nome: string; rotulo: string; ajuda?: string; secreto: boolean; valor: string; guardado: boolean; fim: string | null }
interface CanalTela { id: string; nome: string; descricao: string; preparo: string; ativo: boolean; rota: string; falha: { erro: string; em: string } | null; campos: Campo[] }

/** Desenhado a partir dos campos que o servidor declara: serviço novo aparece aqui sem mexer nesta tela. */
function Servico({ c, aoErro, recarregar }: { c: CanalTela; aoErro: PropsTela['aoErro']; recarregar: () => Promise<void> }) {
  const inicial = () => Object.fromEntries(c.campos.map((f) => [f.nome, f.valor]));
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [ativo, setAtivo] = useState(c.ativo);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const endereco = location.origin + c.rota;
  const fazer = async (nome: string, f: () => Promise<string>) => {
    setOcupado(nome); setAviso(null);
    try { setAviso({ ok: true, texto: await f() }); } catch (e) { setAviso({ ok: false, texto: aoErro(e) }); }
    setOcupado('');
  };
  const salvar = () => fazer('salvar', async () => {
    await api(`/api/admin/canais/${c.id}`, { metodo: 'PUT', corpo: { ativo, valores }, limiteMs: 20_000 });
    setValores((v) => Object.fromEntries(c.campos.map((f) => [f.nome, f.secreto ? '' : v[f.nome] ?? ''])));
    await recarregar();
    return ativo ? 'Salvo e ligado. Falta só o webhook, se ainda não cadastrou.' : 'Salvo. O canal está desligado.';
  });
  const testar = () => fazer('testar', async () => `Conectou: ${(await api<{ conta: string }>(`/api/admin/canais/${c.id}/testar`, { corpo: valores, limiteMs: 20_000 })).conta}.`);
  return (
    <form className="bloco" aria-label={c.nome} onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <div className="titulo"><div><h2>{c.nome}</h2><p className="menor">{c.descricao}</p></div><span className="etiqueta">{c.ativo ? 'Ligado' : 'Desligado'}</span></div>
      {c.falha && <p className="faixa alerta">Última falha de envio, {data(c.falha.em)} às {hora(c.falha.em)}: {c.falha.erro}</p>}
      {c.campos.map((f) => (
        <label key={f.nome} className="campo">{f.rotulo} <span className="menor">{f.ajuda}{f.secreto && f.guardado && ` Já salvo${f.fim ? `, termina em ${f.fim}` : ''}. Preencha só para trocar.`}</span>
          <input type={f.secreto ? 'password' : 'text'} autoComplete="off" value={valores[f.nome] ?? ''} onChange={(e) => setValores({ ...valores, [f.nome]: e.target.value })} />
        </label>
      ))}
      <div className="campo">Endereço do webhook <span className="menor">{c.preparo}</span>
        <span className="endereco"><code>{endereco}</code><button type="button" className="botao pequeno fantasma" onClick={() => void fazer('copiar', async () => { await navigator.clipboard.writeText(endereco); return 'Endereço copiado.'; })}>Copiar</button></span>
      </div>
      {location.protocol !== 'https:' && <p className="faixa">O serviço não alcança este endereço. Para receber mensagens, abra o painel por um endereço https público.</p>}
      <label className="escolha"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />Receber e responder por {c.nome}</label>
      {aviso && <p className={`faixa ${aviso.ok ? 'certo' : 'alerta'}`} role={aviso.ok ? 'status' : 'alert'}>{aviso.texto}</p>}
      <div className="linha-acoes"><button className="botao" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}</button><button type="button" className="botao fantasma" disabled={!!ocupado} onClick={testar}>{ocupado === 'testar' ? 'Testando…' : 'Testar conexão'}</button></div>
    </form>
  );
}

export function Canais({ aoErro }: PropsTela) {
  const [lista, setLista] = useState<CanalTela[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => { try { setLista(await api<CanalTela[]>('/api/admin/canais')); setErro(''); } catch (e) { setErro(aoErro(e)); } }, [aoErro]);
  useEffect(() => { document.title = 'Canais'; void carregar(); api<{ demo: boolean }>('/api/demo').then((r) => setDemo(r.demo), () => {}); }, [carregar]);
  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Canais</h1><p>Por onde as pessoas falam com a associação. Tudo chega em Chamados. O site e o painel estão sempre ligados.</p></div></header>
      {demo && <p className="faixa">Modo de demonstração: com o canal desligado, dá para conversar por ele no <a href="/simulador" target="_blank" rel="noreferrer">simulador</a>. O código de identidade é sempre simulado.</p>}
      {erro && <Falha texto={erro} tentar={carregar} />}
      {!lista && !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div>}
      {lista?.map((c) => <Servico key={c.id} c={c} aoErro={aoErro} recarregar={carregar} />)}
    </main>
  );
}
