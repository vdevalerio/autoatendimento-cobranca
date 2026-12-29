import { useCallback, useEffect, useState } from 'react';
import { type Tela, TELAS } from '../../../server/acesso/permissoes.ts';
import { api } from '../api.ts';
import { usarErroFlutuante } from '../avisos.tsx';
import { Link } from '../navegar.tsx';
import { Falha, Icone } from '../pecas.tsx';
import type { PropsTela } from './casca.tsx';

interface Notificacao { id: string; nivel: 'erro' | 'aviso' | 'info'; titulo: string; texto: string; detalhe: string; tela: Tela | null; vezes: number; criadaEm: string; ultimaEm: string; nova: boolean }
const NIVEL = { erro: 'Erro', aviso: 'Atenção', info: 'Informação' } as const;
const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const relativo = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto', style: 'short' });
function faz(em: string): string {
  const min = Math.round((Date.now() - Date.parse(em)) / 60_000);
  return min < 1 ? 'agora' : min < 60 ? relativo.format(-min, 'minute') : min < 1440 ? relativo.format(-Math.round(min / 60), 'hour') : quando.format(new Date(em));
}

export function Notificacoes({ pode, aoErro, atualizar }: PropsTela) {
  const [lista, setLista] = useState<Notificacao[] | null>(null);
  const [vistas, setVistas] = useState<ReadonlySet<string>>(new Set()); // chegou como nova nesta visita: a etiqueta fica até sair da tela
  const [so, setSo] = useState<'todas' | Notificacao['nivel']>('todas');
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    try {
      const r = await api<{ agora: string; notificacoes: Notificacao[] }>('/api/notificacoes');
      const novas = r.notificacoes.filter((n) => n.nova).map((n) => n.id);
      setLista(r.notificacoes); setErro('');
      if (novas.length) { setVistas((v) => new Set([...v, ...novas])); await api('/api/notificacoes/lidas', { corpo: { ate: r.agora } }); }
      atualizar();
    } catch (e) { setErro(aoErro(e)); }
  }, [aoErro, atualizar]);
  usarErroFlutuante(lista && erro);
  useEffect(() => { document.title = 'Notificações'; void carregar(); const t = setInterval(carregar, 20_000); return () => clearInterval(t); }, [carregar]);
  const mostradas = lista?.filter((n) => so === 'todas' || n.nivel === so) ?? [];
  return (
    <main className="pagina">
      <header className="cabecalho"><div><h1>Notificações</h1><p>Falhas e avisos do sistema. O mesmo problema repetido em menos de uma hora soma na mesma linha.</p></div></header>
      {erro && !lista && <Falha texto={erro} tentar={carregar} />}
      {!lista ? !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div> : (
        <section className="bloco sem-margem">
          {lista.length > 0 && <div className="ferramentas"><label className="filtro">Mostrar <select value={so} onChange={(e) => setSo(e.target.value as typeof so)}><option value="todas">Todas ({lista.length})</option>{(['erro', 'aviso', 'info'] as const).map((n) => <option key={n} value={n}>{NIVEL[n]} ({lista.filter((x) => x.nivel === n).length})</option>)}</select></label></div>}
          {!mostradas.length ? <p className="sem-nada">{lista.length ? 'Nenhuma notificação deste tipo.' : 'Nenhuma notificação. Se algo falhar, aparece aqui.'}</p> : <ul className="notificacoes">{mostradas.map((n) => (
            <li key={n.id} className={`nivel-${n.nivel}`}>
              <Icone nome={n.nivel === 'info' ? 'certo' : 'alerta'} />
              <div><h2>{n.titulo}{vistas.has(n.id) && <span className="nova">Nova</span>}</h2><p>{n.texto}</p>
                <p className="menor">{NIVEL[n.nivel]}{n.detalhe && <> · {n.detalhe}</>}{n.vezes > 1 && <> · {n.vezes} vezes desde {quando.format(new Date(n.criadaEm))}</>}</p></div>
              <div className="lado"><time dateTime={n.ultimaEm} title={quando.format(new Date(n.ultimaEm))}>{faz(n.ultimaEm)}</time>{n.tela && pode(TELAS[n.tela].exige) && <Link href={`/painel/${n.tela}`}>Abrir {TELAS[n.tela].nome}</Link>}</div>
            </li>))}</ul>}
        </section>)}
      {lista?.length === 200 && <p className="menor">Aqui aparecem as 200 mais recentes.</p>}
    </main>
  );
}
