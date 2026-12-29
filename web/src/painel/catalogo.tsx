import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.ts';
import { avisar } from '../avisos.tsx';
import { Modal } from '../pecas.tsx';
import { type Coluna, Tabela } from '../tabela.tsx';
import type { PropsTela } from './casca.tsx';

export interface Servico { id: string; nome: string; provedor: 'anthropic' | 'openai'; urlBase: string | null }
export interface ModeloApi { modelo: string; nome: string; entrada: number | null; saida: number | null; contexto: number | null; lancadoEm: string | null; naConta: boolean }
export interface Catalogo { modelos: ModeloApi[]; origem: string | null; buscadoEm: string | null }
interface Alvo { provedor: string; urlBase: string; chave: string }

const VAZIO: Catalogo = { modelos: [], origem: null, buscadoEm: null };
const dolar = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', currencyDisplay: 'code', minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const usd = (n: number) => dolar.format(n).replace('USD', 'US$');
const milhar = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const tokens = (n: number) => (n >= 1e6 ? `${milhar.format(n / 1e6)} mi` : `${milhar.format(Math.round(n / 1000))} mil`);

/** O que está guardado para o provedor escolhido. Na primeira vez de um provedor conhecido, busca sozinho. */
export function usarCatalogo(alvo: Alvo, conhecido: boolean, aoErro: PropsTela['aoErro']) {
  const [c, setC] = useState(VAZIO);
  const [buscando, setBuscando] = useState(false);
  const [falha, setFalha] = useState('');
  const vez = useRef(0), atual = useRef(alvo);
  atual.current = alvo;
  const buscar = useCallback(async (pedido: boolean) => {
    const minha = ++vez.current;
    setBuscando(true); setFalha('');
    try {
      const { aviso, ...r } = await api<Catalogo & { aviso: string | null }>('/api/admin/ia/catalogo/buscar', { corpo: atual.current, limiteMs: 45_000 });
      if (minha !== vez.current) return;
      setC(r); if (aviso) setFalha(aviso); else if (pedido) avisar(`${r.modelos.length} modelos atualizados.`);
    } catch (e) { if (minha === vez.current) setFalha(aoErro(e)); }
    if (minha === vez.current) setBuscando(false);
  }, [aoErro]);
  useEffect(() => {
    const minha = ++vez.current;
    setC(VAZIO); setFalha(''); setBuscando(false);
    if (!conhecido && !alvo.urlBase.trim()) return; // sem endereço, o servidor responderia com a lista do provedor oficial
    const t = setTimeout(async () => { // espera a pessoa terminar de digitar o endereço
      try {
        const r = await api<Catalogo>('/api/admin/ia/catalogo', { corpo: { provedor: alvo.provedor, urlBase: alvo.urlBase } });
        if (minha !== vez.current) return;
        setC(r); if (!r.buscadoEm && conhecido) void buscar(false);
      } catch (e) { if (minha === vez.current) setFalha(aoErro(e)); }
    }, conhecido ? 0 : 400);
    return () => clearTimeout(t);
  }, [alvo.provedor, alvo.urlBase, conhecido, buscar, aoErro]);
  return { catalogo: c, buscando, falha, buscar: () => void buscar(true) };
}

export function EscolherModelo({ servico, catalogo, emUso, aoEscolher, aoFechar }: { servico: string; catalogo: Catalogo; emUso: string; aoEscolher: (m: ModeloApi) => void; aoFechar: () => void }) {
  const colunas = useMemo((): Coluna<ModeloApi>[] => {
    const preco = (n: number | null) => (n === null ? <span className="menor">não informado</span> : usd(n));
    const l: (Coluna<ModeloApi> | false)[] = [
      { id: 'modelo', titulo: 'Modelo', valor: (m) => m.nome, celula: (m) => <>{m.nome}{m.nome !== m.modelo && <span className="menor">{m.modelo}</span>}</> },
      { id: 'entrada', titulo: 'Entrada', numero: true, valor: (m) => m.entrada, celula: (m) => preco(m.entrada) },
      { id: 'saida', titulo: 'Saída', numero: true, valor: (m) => m.saida, celula: (m) => preco(m.saida) },
      catalogo.modelos.some((m) => m.contexto) && { id: 'contexto', titulo: 'Contexto', numero: true, valor: (m) => m.contexto, celula: (m) => (m.contexto ? tokens(m.contexto) : '') },
      catalogo.modelos.some((m) => m.lancadoEm) && { id: 'lancado', titulo: 'Lançado', valor: (m) => m.lancadoEm, celula: (m) => m.lancadoEm?.split('-').reverse().join('/') ?? '' },
      catalogo.origem === 'models.dev' && catalogo.modelos.some((m) => m.naConta) && { id: 'conta', titulo: 'Na sua conta', filtro: (m) => (m.naConta ? 'Confirmado' : 'Não listado'), valor: (m) => (m.naConta ? 'Confirmado' : 'Não listado') },
      { id: 'acoes', titulo: <span className="oculto">Ações</span>, nome: 'Ações', celula: (m) => (m.modelo === emUso ? <span className="menor">Escolhido</span> : <button type="button" className="botao pequeno fantasma" aria-label={`Usar ${m.nome}`} onClick={() => aoEscolher(m)}>Usar</button>) },
    ];
    return l.filter((x) => x !== false);
  }, [catalogo, emUso, aoEscolher]);
  return (
    <Modal titulo={`Modelos: ${servico}`} aoFechar={aoFechar} largo>
      <p className="menor">Preços em US$ por 1 milhão de tokens. {catalogo.origem === 'models.dev' ? 'Só aparecem modelos que chamam ferramentas, porque o assistente depende disso.' : 'Este endereço não informa preços nem quais modelos chamam ferramentas. Use "Testar conexão" depois de escolher.'}</p>
      <div className="lista-modelos"><Tabela titulo={`Modelos: ${servico}`} itens={catalogo.modelos} colunas={colunas} chave={(m) => m.modelo} busca={(m) => `${m.nome} ${m.modelo}`} dicaBusca="Nome do modelo" apoio /></div>
    </Modal>
  );
}
