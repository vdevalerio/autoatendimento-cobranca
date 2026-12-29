import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { usarErroFlutuante } from '../avisos.tsx';
import { Falha, Icone } from '../pecas.tsx';
import { type Coluna, Tabela } from '../tabela.tsx';
import type { PropsTela } from './casca.tsx';

interface Registro { id: string; em: string; acao: string; atorTipo: 'equipe' | 'associado' | 'sistema' | 'desconhecido'; ator: string | null; alvoTipo: string | null; alvo: string | null; resultado: 'ok' | 'recusada' | 'falhou' }
const QUEM = { equipe: 'Equipe', associado: 'Associado', sistema: 'Sistema', desconhecido: 'Sem entrar' } as const;
const RESULTADO = { ok: 'Feito', recusada: 'Recusado', falhou: 'Falhou' } as const;
const ALVO: Record<string, string> = { usuario: 'Pessoa', perfil: 'Perfil', conversa: 'Conversa', modelo: 'Modelo', canal: 'Canal', boleto: 'Boleto' };
const fuso = { timeZone: 'America/Sao_Paulo' } as const;
const quando = new Intl.DateTimeFormat('pt-BR', { ...fuso, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dia = (menos = 0) => new Date(Date.now() - menos * 86_400_000).toLocaleDateString('en-CA', fuso);
const quem = (r: Registro) => r.ator ?? QUEM[r.atorTipo];

const COLUNAS: Coluna<Registro>[] = [
  { id: 'em', titulo: 'Quando', valor: (r) => r.em, celula: (r) => <time className="junto" dateTime={r.em}>{quando.format(new Date(r.em)).replace(',', '')}</time> },
  { id: 'quem', titulo: 'Quem', valor: quem, celula: quem },
  { id: 'origem', titulo: 'Origem', valor: (r) => QUEM[r.atorTipo], filtro: (r) => QUEM[r.atorTipo], celula: (r) => QUEM[r.atorTipo] },
  { id: 'acao', titulo: 'Ação', valor: (r) => r.acao, filtro: (r) => r.acao, celula: (r) => r.acao },
  { id: 'alvo', titulo: 'Em quê', valor: (r) => r.alvo, celula: (r) => (r.alvo ? <>{ALVO[r.alvoTipo!] ?? r.alvoTipo} {r.alvo}</> : <span className="menor">Não se aplica</span>) },
  { id: 'resultado', titulo: 'Resultado', valor: (r) => RESULTADO[r.resultado], filtro: (r) => RESULTADO[r.resultado], celula: (r) => <span className={`resultado ${r.resultado}`}><Icone nome={r.resultado === 'ok' ? 'certo' : r.resultado === 'recusada' ? 'fechar' : 'alerta'} />{RESULTADO[r.resultado]}</span> },
];

export function Registros({ aoErro }: PropsTela) {
  const [periodo, setPeriodo] = useState(() => ({ de: dia(6), ate: dia() }));
  const [r, setR] = useState<{ cortou: boolean; registros: Registro[] } | null>(null);
  const [erro, setErro] = useState('');
  const vez = useRef(0);
  const carregar = useCallback(async () => {
    if (!periodo.de || !periodo.ate) return;
    const minha = ++vez.current;
    try { const x = await api<{ cortou: boolean; registros: Registro[] }>(`/api/registros?${new URLSearchParams(periodo)}`); if (minha === vez.current) { setR(x); setErro(''); } } catch (e) { if (minha === vez.current) setErro(aoErro(e)); }
  }, [periodo, aoErro]);
  usarErroFlutuante(r && erro);
  useEffect(() => { document.title = 'Registro de ações'; void carregar(); }, [carregar]);
  const campo = (q: 'de' | 'ate', nome: string) => <label className="filtro">{nome} <input type="date" value={periodo[q]} min={q === 'ate' ? periodo.de : undefined} max={q === 'de' ? periodo.ate : dia()} onChange={(e) => setPeriodo({ ...periodo, [q]: e.target.value })} /></label>;
  return (
    <main className="pagina larga">
      <header className="cabecalho"><div><h1>Registro de ações</h1><p>Quem fez o quê e quando. O conteúdo das mensagens, o CPF e as senhas nunca entram aqui.</p></div>
        <div className="periodo">{campo('de', 'De')}{campo('ate', 'Até')}<button type="button" className="botao fantasma pequeno" onClick={() => void carregar()}>Atualizar</button></div></header>
      {erro && !r && <Falha texto={erro} tentar={carregar} />}
      {r?.cortou && <p className="faixa">O período tem mais de 2.000 ações. Aqui estão as 2.000 mais recentes; escolha menos dias para ver as outras.</p>}
      {!r ? !erro && <div className="esqueleto" role="status"><span className="oculto">Carregando</span><i /><i /><i /></div> : (
        <section className="bloco sem-margem"><Tabela titulo="Registro de ações" itens={r.registros} colunas={COLUNAS} chave={(x) => x.id} ordem="-em" busca={(x) => `${quem(x)} ${x.acao} ${x.alvo ?? ''}`} dicaBusca="Pessoa, ação ou conversa" vazio="Nenhuma ação neste período." /></section>)}
    </main>
  );
}
