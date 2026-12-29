import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cartao } from '../../../server/agente/cartoes.ts';
import type { Plano } from '../../../server/dominio/parcelamento.ts';
import { api, data, hora, legivel, mes, reais } from '../api.ts';
import { ACEITA, type Anexo, type Arquivo, Conteudo, lerArquivo, LIMITE_ENVIO_MS } from '../midia.tsx';
import { CartaoVisual, type EstadoProposta } from '../cartoes.tsx';
import { Rosto } from '../mascote.tsx';
import { avisar, avisarErro, usarErroFlutuante } from '../avisos.tsx';
import { Avatar, Icone, Modal, usarFimAVista } from '../pecas.tsx';
import { ordenar, Paginador, semAcento } from '../tabela.tsx';
import type { PropsTela } from './casca.tsx';

interface Item { id: string; canal: string; canalNome: string; status: 'fila' | 'humano' | 'encerrada'; nome: string | null; motivo: string; atendente: string | null; atendenteId: string | null; passadaEm: string; ultima: string | null; ultimoAutor: string; encerradaEm?: string; encerradaPor?: string }
interface Historico { total: number; porPagina: number; canais: { id: string; nome: string }[]; conversas: Item[] }
interface Detalhe {
  id: string; canal: string; canalNome: string; contato: string | null; status: string; nome: string | null; identificado: boolean; identificadoPor: 'codigo' | 'telefone' | null; veiculos: { placa: string; modelo: string }[]; motivo: string; resumo: string; passadaEm: string; encerradaEm: string | null; encerradaPor: string | null; atendente: string | null; atendenteId: string | null;
  mensagens: { id: string; autor: string; texto: string; cartao: Cartao | null; anexo: Anexo | null; em: string; entrega: 'falhou' | 'pendente' | null; erro: string | null }[];
  propostas: { id: string; estado: EstadoProposta['estado']; plano: Plano; acordoId: string | null }[]; ferramentas: string[]; notaInterna: string | null; comprovantes: Comprovante[];
}
interface Comprovante { id: string; estado: 'ler' | 'conferir' | 'pronto'; lidoPor: 'pdf' | 'local' | 'api' | null; linha: string | null; valor: number | null; pagoEm: string | null; autenticacao: string | null; resultado: string | null }
interface Debito { competencia: string; veiculo: string; vencimento: string; diasAtraso: number; original: number; total: number | null }

export const MOTIVO: Record<string, string> = { pediu_atendente: 'Pediu atendente', comprovante: 'Enviou comprovante', sinistro: 'Sinistro', desconto: 'Pediu desconto', cancelamento: 'Quer cancelar',
  reclamacao: 'Reclamação', contestacao: 'Contesta cobrança', fora_do_escopo: 'Fora do escopo', falha_tecnica: 'Falha técnica', acordo_incerto: 'Acordo em dúvida', acordo_entrada: 'Enviar boleto da entrada', aberto_pela_equipe: 'Aberto pela equipe', midia: 'Mandou arquivo' };
/** O que a conferência automática achou, e se pede atenção. */
const CONFERENCIA: Record<string, [string, boolean]> = { confere: ['Os dados batem com o boleto. Falta o banco confirmar.', false], ja_consta: ['O pagamento já consta no ERP.', false], agendado: ['É um agendamento, ainda não foi pago.', true], boleto: ['É o próprio boleto, não um comprovante.', true],
  atrasado: ['Pago há mais de 2 dias úteis e ainda não consta no ERP.', true], divergente: ['Não bate com nenhum boleto em aberto deste associado.', true], repetido: ['A mesma autenticação já apareceu em outro comprovante.', true],
  incompleto: ['Faltou ler parte dos dados. Confira no arquivo.', true], ilegivel: ['Não deu para ler. Confira no arquivo.', true], sem_erp: ['O ERP não respondeu. Confira no arquivo.', true] };
const LIDO_POR = { pdf: 'texto do PDF', local: 'leitura local da imagem', api: 'modelo por API' };
const FERRAMENTA: Record<string, string> = { solicitar_identificacao: 'pediu identificação', consultar_debitos: 'mostrou débitos', enviar_segunda_via: 'gerou 2ª via', simular_parcelamento: 'simulou parcelamento',
  consultar_pagamentos: 'mostrou pagamentos', transferir_para_atendente: 'transferiu' };
const URGENTE = ['sinistro', 'acordo_incerto', 'acordo_entrada'];
const demorou = (d: string) => Date.now() - +new Date(d) > 10 * 60_000;
const minutos = (d: string) => { const m = Math.floor((Date.now() - +new Date(d)) / 60_000); return m < 1 ? 'agora' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/** Hoje basta a hora; antes disso, a data. */
const quando = (d: string) => (new Date(d).toDateString() === new Date().toDateString() ? hora(d) : new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }));
const quandoCompleto = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const quemFechou = (c: { encerradaPor?: string | null; atendente: string | null }) => (c.encerradaPor === 'atendente' ? `por ${c.atendente ?? 'atendente'}` : c.encerradaPor === 'associado' ? 'pelo associado' : 'por falta de atividade');

function NovoChamado({ aoAbrir, aoFechar, aoErro }: { aoAbrir: (id: string) => void; aoFechar: () => void; aoErro: PropsTela['aoErro'] }) {
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const id = useRef(''); // tentar de novo com o mesmo texto não abre dois chamados
  return (
    <Modal titulo="Novo chamado" aoFechar={aoFechar}>
      <form className="formulario" onInput={() => { id.current = ''; }} onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setOcupado(true); setErro('');
        id.current ||= crypto.randomUUID();
        try { aoAbrir((await api<{ id: string }>('/api/painel/conversas', { corpo: { id: id.current, nome: f.get('nome'), texto: f.get('texto') } })).id); } catch (x) { setErro(aoErro(x)); setOcupado(false); }
      }}>
        <p>Para registrar quem ligou ou veio ao balcão. Fica só no painel: nada é enviado à pessoa.</p>
        <label className="campo">Nome da pessoa<input name="nome" required minLength={2} maxLength={120} autoComplete="off" /></label>
        <label className="campo">O que ela precisa<textarea name="texto" rows={4} required maxLength={2000} /></label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao cheio" disabled={ocupado}>{ocupado ? 'Abrindo…' : 'Abrir chamado'}</button>
      </form>
    </Modal>
  );
}

function Contexto({ d, meu, agir }: { d: Detalhe; meu: boolean; agir: (acao: string, corpo?: object) => void }) {
  const [debitos, setDebitos] = useState<Debito[] | 'carregando' | 'erro'>('carregando');
  const [numero, setNumero] = useState('');
  const fechado = d.status === 'encerrada'; // no histórico não se consulta o ERP: os débitos de hoje não são os daquele dia
  useEffect(() => {
    if (!d.identificado || fechado) return;
    setDebitos('carregando');
    api<Debito[]>(`/api/painel/conversas/${d.id}/debitos`, { limiteMs: 40_000 }).then(setDebitos, () => setDebitos('erro'));
  }, [d.id, d.identificado, fechado]);
  const interno = d.canal === 'painel';
  const incerta = d.propostas.find((p) => p.estado === 'incerta');
  return (
    <aside className="contexto" aria-label="Contexto do associado">
      <section className="ficha"><Avatar nome={d.nome} /><div><strong>{d.nome ?? 'Não identificado'}</strong>{!interno && <p className={`situacao ${d.identificado ? 'ok' : ''}`}><Icone nome={d.identificado ? 'certo' : 'cadeado'} />{!d.identificado ? 'Identidade não confirmada' : d.identificadoPor === 'telefone' ? `Identidade confirmada pelo número do ${d.canalNome}` : 'Identidade confirmada por código'}</p>}{d.contato && <p className="menor">{d.canalNome}: {d.contato}</p>}{d.veiculos.map((v) => <p key={v.placa} className="menor">{v.modelo}, {v.placa}</p>)}</div></section>
      {!interno && <section><h2>Resumo do assistente</h2><p>{d.resumo || 'Sem resumo.'}</p>
        {d.ferramentas.length > 0 && <p className="menor">O assistente {[...new Set(d.ferramentas)].map((f) => FERRAMENTA[f] ?? f).join(', ')}.</p>}</section>}
      {interno && <section className="nota"><h2>Registro interno</h2><p>Este chamado não tem conversa com a pessoa. {fechado ? 'Só a equipe vê.' : 'O que você escrever aqui só a equipe vê.'}</p></section>}
      {!d.identificado && !interno && !fechado && <section className="nota"><h2>Antes de falar de valores</h2><p>Não informe valores nem dados do cadastro. Peça o CPF nesta conversa: o sistema confere pelo número de quem escreve ou por código, e confirma sozinho.</p></section>}
      {incerta && (
        <section className="nota">
          <h2>Confira este acordo no ERP</h2>
          <p>{incerta.plano.vezes}x, entrada de {reais(incerta.plano.entrada)}, total {reais(incerta.plano.total)}. O ERP falhou durante o registro. Só registre outro depois de conferir.</p>
          {meu && <div className="linha-acoes">
            <label>Número do acordo no ERP<input value={numero} onChange={(e) => setNumero(e.target.value)} /></label>
            <button className="botao" disabled={!numero.trim()} onClick={() => agir('acordo', { propostaId: incerta.id, acordoId: numero.trim() })}>Foi registrado</button>
            <button className="botao fantasma" onClick={() => agir('acordo', { propostaId: incerta.id, acordoId: null })}>Não foi registrado</button>
          </div>}
        </section>
      )}
      {d.propostas.filter((p) => p.estado === 'registrada').map((p) => (
        <section key={p.id} className={fechado ? '' : 'nota'}><h2>Acordo {p.acordoId}</h2>
          {!fechado && <p>O ERP não emite estes boletos. Mande o da entrada por aqui: se ela atrasar, o acordo é cancelado.</p>}
          <table><tbody>{p.plano.parcelas.map((x, i) => <tr key={i}><th scope="row">{i ? `Parcela ${i + 1}` : 'Entrada'}<span className="menor">venc. {data(x.vencimento)}</span></th><td className="valor">{reais(x.valor)}</td></tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td className="valor">{reais(p.plano.total)}</td></tr></tfoot></table></section>))}
      {d.comprovantes.map((c) => { const [frase, atencao] = CONFERENCIA[c.resultado ?? ''] ?? [c.estado === 'ler' ? 'Lendo o arquivo…' : 'Esperando a identidade para conferir.', false]; return (
        <section key={c.id} className={atencao ? 'nota' : ''}><h2>Comprovante</h2><p>{frase}</p>
          {(c.valor !== null || c.pagoEm || c.autenticacao || c.linha) && <table><tbody>
            {c.valor !== null && <tr><th scope="row">Valor</th><td className="valor">{reais(c.valor)}</td></tr>}
            {c.pagoEm && <tr><th scope="row">Data</th><td className="valor">{data(c.pagoEm)}</td></tr>}
            {c.autenticacao && <tr><th scope="row">Autenticação</th><td className="valor quebra">{c.autenticacao}</td></tr>}
            {c.linha && <tr><th scope="row">Código do boleto</th><td className="valor quebra">{c.linha}</td></tr>}
          </tbody></table>}
          {c.lidoPor && <p className="menor">Fonte: {LIDO_POR[c.lidoPor]}. O arquivo pode ter sido editado: a baixa depende do banco.</p>}</section>); })}
      {d.notaInterna && <section className="nota"><h2>Uso interno, não repassar</h2><p>{d.notaInterna}</p></section>}
      {d.identificado && !fechado && (
        <section><h2>Débitos agora</h2>
          {debitos === 'carregando' ? <p className="menor" role="status">Consultando o ERP…</p> : debitos === 'erro' ? <p className="erro">O ERP não respondeu.</p> : !debitos.length ? <p>Nada em aberto.</p> : (
            <table><tbody>{debitos.map((b, i) => <tr key={i}><th scope="row">{mes(b.competencia)}<span className="menor">{b.veiculo}<br />venc. {data(b.vencimento)}{b.diasAtraso > 0 && `, ${b.diasAtraso} dias`}</span></th><td className="valor">{b.total === null ? `${reais(b.original)} sem encargos` : reais(b.total)}</td></tr>)}</tbody></table>
          )}</section>
      )}
    </aside>
  );
}

type Aba = 'fila' | 'minhas' | 'outras' | 'concluidos';
const nomeMotivo = (m: string) => MOTIVO[m] ?? m;
/** O servidor já manda na ordem: acordo esperando a entrada primeiro, depois quem espera há mais tempo. */
const ORDENS = [['', 'Prioridade e espera'], ['-chegada', 'Mais recentes'], ['nome', 'Nome'], ['motivo', 'Motivo']] as const;
const VALOR: Record<string, (c: Item) => string | number | null> = { chegada: (c) => +new Date(c.passadaEm), nome: (c) => c.nome, motivo: (c) => nomeMotivo(c.motivo) };
const ORDENS_CONCLUIDOS = [['', 'Mais recentes'], ['antigos', 'Mais antigos'], ['nome', 'Nome']] as const;
const POR_PAGINA = 25;

export function Chamados({ eu, pode, aoErro }: PropsTela) {
  const [lista, setLista] = useState<Item[] | null>(null);
  const [naFila, setNaFila] = useState(0);
  const [aba, setAba] = useState<Aba>('fila');
  const [historico, setHistorico] = useState<Historico | null>(null);
  const [busca, setBusca] = useState('');
  const [canal, setCanal] = useState('');
  const [motivo, setMotivo] = useState('');
  const [ordem, setOrdem] = useState('');
  const [filtros, setFiltros] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [novo, setNovo] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [d, setD] = useState<Detalhe | null>(null);
  const [ficha, setFicha] = useState(false);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [anexo, setAnexo] = useState<Arquivo | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [pegando, setPegando] = useState(false);
  const envio = useRef(''); // identifica a mensagem: reenviar depois de uma queda de rede não duplica
  const arquivo = useRef<HTMLInputElement>(null);
  const fim = useRef<HTMLDivElement>(null);
  const NOME_CANAL = useRef('');
  const abertaRef = useRef(aberta);
  abertaRef.current = aberta;

  const atualizar = useCallback(async () => {
    try {
      const r = await api<{ naFila: number; conversas: Item[] }>('/api/painel/conversas');
      setLista(r.conversas); setNaFila(r.naFila);
      setErro((e) => (e === 'Sem conexão.' ? '' : e));
      if (aberta) { const x = await api<Detalhe>(`/api/painel/conversas/${aberta}`); if (abertaRef.current === x.id) setD(x); }
    } catch (e) { setErro(aoErro(e)); }
  }, [aberta, aoErro]);
  useEffect(() => { void atualizar(); const t = setInterval(atualizar, 2500); return () => clearInterval(t); }, [atualizar]);
  usarFimAVista(fim, d?.id);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [d?.id, d?.mensagens.length]);
  const abas: Record<Aba, Item[]> = { fila: [], minhas: [], outras: [], concluidos: historico?.conversas ?? [] };
  for (const c of lista ?? []) abas[c.status === 'fila' ? 'fila' : c.atendenteId === eu.id ? 'minhas' : 'outras'].push(c);
  useEffect(() => { document.title = naFila ? `(${naFila}) Chamados` : 'Chamados'; }, [naFila]);

  const concluidos = aba === 'concluidos';
  const termo = semAcento(busca.trim());
  useEffect(() => {
    if (!concluidos) return;
    let vale = true;
    const buscar = async () => {
      const q = new URLSearchParams({ busca: termo, canal, motivo, ordem: ordem || 'recentes', pagina: String(pagina), motivosDaBusca: termo ? Object.keys(MOTIVO).filter((m) => semAcento(nomeMotivo(m)).includes(termo)).join(',') : '' });
      try {
        const h = await api<Historico>(`/api/painel/concluidos?${q}`);
        if (!vale) return;
        setHistorico(h); setErro((e) => (e === 'Sem conexão.' ? '' : e));
        const ultima = Math.max(1, Math.ceil(h.total / h.porPagina));
        if (pagina > ultima) setPagina(ultima);
      } catch (e) { if (vale) setErro(aoErro(e)); }
    };
    const espera = setTimeout(buscar, termo ? 250 : 0), t = setInterval(buscar, 15_000);
    return () => { vale = false; clearTimeout(espera); clearInterval(t); };
  }, [concluidos, termo, canal, motivo, ordem, pagina, aoErro]);
  const trocarAba = (k: Aba) => {
    if ((k === 'concluidos') !== concluidos) { setOrdem(''); setCanal(''); setMotivo(''); setHistorico(null); } // as opções de uma lista não valem na outra
    setAba(k); setPagina(1);
  };

  const agir = async (acao: string, corpo: object = {}): Promise<boolean> => {
    setErro('');
    try { await api(`/api/painel/conversas/${aberta}/${acao}`, { corpo, limiteMs: 'anexo' in corpo && corpo.anexo ? LIMITE_ENVIO_MS : undefined }); await atualizar(); return true; }
    catch (e) { await atualizar(); setErro(aoErro(e)); return false; } // quem chegou depois já vê com quem ficou
  };
  usarErroFlutuante(aberta && erro);
  const abrir = (id: string | null) => { setD(null); setTexto(''); setAnexo(null); envio.current = ''; setErro(''); setFicha(false); setAberta(id); };
  const atende = pode('conversas.atender');
  /** O servidor escolhe: dois atendentes que clicam juntos recebem pessoas diferentes. */
  const proximo = async () => {
    setPegando(true); setErro('');
    try { const { id } = await api<{ id: string }>('/api/painel/proximo', { corpo: {} }); limpar(); trocarAba('minhas'); abrir(id); avisar('A conversa é sua.'); }
    catch (e) { await atualizar(); avisarErro(aoErro(e)); }
    setPegando(false);
  };
  const meu = atende && d?.status === 'humano' && d.atendenteId === eu.id;
  const itens = concluidos ? abas.concluidos : ordenar(abas[aba].filter((c) => (!canal || c.canal === canal) && (!motivo || c.motivo === motivo) && (!termo || semAcento(`${c.nome ?? 'não identificado'} ${nomeMotivo(c.motivo)}`).includes(termo))), ordem, (id) => VALOR[id]);
  const paginas = Math.max(1, Math.ceil(concluidos ? (historico?.total ?? 0) / (historico?.porPagina ?? 1) : itens.length / POR_PAGINA)), naPagina = Math.min(pagina, paginas), visiveis = concluidos ? itens : itens.slice((naPagina - 1) * POR_PAGINA, naPagina * POR_PAGINA);
  const usados = Number(!!canal) + Number(!!motivo) + Number(!!ordem);
  const motivos = [...new Set([...(concluidos ? Object.keys(MOTIVO) : (lista ?? []).map((c) => c.motivo)), ...(motivo ? [motivo] : [])])].sort((a, b) => nomeMotivo(a).localeCompare(nomeMotivo(b), 'pt-BR'));
  const limpar = () => { setBusca(''); setCanal(''); setMotivo(''); setOrdem(''); setPagina(1); };
  const canais = [...new Map(concluidos ? (historico?.canais ?? []).map((c) => [c.id, c.nome] as const) : (lista ?? []).map((c) => [c.canal, c.canalNome] as const))];
  if (canal && !canais.some(([id]) => id === canal)) canais.push([canal, NOME_CANAL.current]);
  const interno = d?.canal === 'painel';
  const visto = { visto: d?.mensagens.at(-1)?.id }; // o servidor recusa sair por cima de mensagem que não apareceu aqui
  const VAZIO: Record<Aba, string> = { fila: 'Ninguém esperando agora.', minhas: 'Assuma uma conversa da fila.', outras: 'Nenhuma conversa com colegas.', concluidos: 'Nenhum chamado concluído ainda.' };

  return (
    <main className={`atendimento ${aberta ? 'com-aberta' : ''}`}>
      <section className="lista" aria-label="Conversas">
        <header><div className="titulo"><h1>Chamados</h1>{atende && <button type="button" className="botao pequeno fantasma" onClick={() => setNovo(true)}><Icone nome="mais" />Novo</button>}</div>
          <div className="busca-filtro"><label className="busca"><Icone nome="busca" /><input type="search" placeholder="Nome ou motivo" aria-label="Buscar conversa" value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} /></label>
            <button type="button" className="icone" aria-label={usados ? `Filtros e ordem, ${usados} em uso` : 'Filtros e ordem'} title="Filtros e ordem" aria-expanded={filtros} aria-controls="filtros-chamados" onClick={() => setFiltros(!filtros)}><Icone nome="filtro" />{usados > 0 && <b className="conta-filtros">{usados}</b>}</button></div>
          <div id="filtros-chamados" className="mais-filtros" hidden={!filtros}>
          {canais.length > 1 && <label className="filtro">Canal<select value={canal} onChange={(e) => { NOME_CANAL.current = e.target.selectedOptions[0]!.text; setCanal(e.target.value); setPagina(1); }}><option value="">Todos</option>{canais.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
            <label className="filtro">Motivo<select value={motivo} onChange={(e) => { setMotivo(e.target.value); setPagina(1); }}><option value="">Todos</option>{motivos.map((x) => <option key={x} value={x}>{nomeMotivo(x)}</option>)}</select></label>
            <label className="filtro">Ordem<select value={ordem} onChange={(e) => { setOrdem(e.target.value); setPagina(1); }}>{(concluidos ? ORDENS_CONCLUIDOS : ORDENS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            {usados > 0 && <button type="button" className="botao pequeno fantasma" onClick={limpar}>Limpar</button>}
          </div>
          <div className="abas quatro" role="group" aria-label="Filtrar conversas">{([['fila', 'Na fila'], ['minhas', 'Comigo'], ['outras', 'Colegas'], ['concluidos', 'Concluídos']] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => trocarAba(k)}>{n}{k !== 'concluidos' && <b>{k === 'fila' ? naFila : abas[k].length}</b>}</button>)}</div>
          {atende && aba === 'fila' && naFila > 0 && <button type="button" className="botao cheio" disabled={pegando} onClick={proximo}>Atender próximo</button>}
        </header>
        {!(concluidos ? historico : lista) ? <div className="esqueleto" role="status"><span className="oculto">Carregando conversas</span><i /><i /><i /></div> : visiveis.length ? <ul key={`${aba}${naPagina}`}>{visiveis.map((c) => (
          <li key={c.id}><button type="button" className="item" aria-current={aberta === c.id} onClick={() => abrir(c.id)}>
            <Avatar nome={c.nome} />
            <span className="linha-1"><strong>{c.nome ?? 'Não identificado'}</strong><span className={`tempo ${c.status === 'fila' && demorou(c.passadaEm) ? 'demorou' : ''}`}>{c.encerradaEm ? <time dateTime={c.encerradaEm} title={quandoCompleto(c.encerradaEm)}>{quando(c.encerradaEm)}</time> : minutos(c.passadaEm)}</span></span>
            <span className="previa">{c.ultimoAutor === 'associado' ? '' : c.canal === 'painel' ? 'Nota: ' : 'Resposta: '}{legivel(c.ultima ?? '')}</span>
            <span><span className={`etiqueta ${!concluidos && URGENTE.includes(c.motivo) ? 'urgente' : ''}`}>{MOTIVO[c.motivo] ?? c.motivo}</span> <span className="etiqueta">{c.canalNome}</span>{aba === 'outras' && <span className="menor"> com {c.atendente}</span>}{concluidos && <span className="menor"> {quemFechou(c)}</span>}</span>
          </button></li>))}</ul> : <div className="vaga centro"><p className="menor">{termo || canal || motivo ? 'Nada encontrado nesta aba.' : VAZIO[aba]}</p>{(termo || canal || motivo) && <button type="button" className="discreto" onClick={limpar}>Limpar busca e filtros</button>}</div>}
        {paginas > 1 && <footer className="pe-lista"><Paginador pagina={naPagina} total={paginas} ir={setPagina} /></footer>}
      </section>

      {!aberta ? <section className="nada"><Rosto /><h2>{naFila ? (naFila === 1 ? '1 pessoa esperando' : `${naFila} pessoas esperando`) : 'Fila em dia'}</h2><p>{erro || (naFila ? 'Abra uma conversa: o resumo do assistente já vem pronto.' : 'Quando alguém pedir ajuda, a conversa aparece aqui.')}</p>{abas.fila.length > 0 && (atende ? aba !== 'fila' && <button type="button" className="botao" disabled={pegando} onClick={proximo}>Atender próximo</button> : <button type="button" className="botao" onClick={() => { trocarAba('fila'); abrir(abas.fila[0]!.id); }}>Abrir quem espera há mais tempo</button>)}</section> : (
        <section className="conversa" aria-label="Conversa aberta">
          <header>
            <button type="button" className="icone voltar" aria-label="Voltar para a lista" onClick={() => abrir(null)}><Icone nome="voltar" /></button>
            <div><h2>{d ? d.nome ?? 'Não identificado' : 'Abrindo…'}</h2>{d && <p className="menor">{d.canalNome}, {(MOTIVO[d.motivo] ?? d.motivo).toLowerCase()}, {d.encerradaEm ? `concluído em ${quandoCompleto(d.encerradaEm)}` : `desde ${hora(d.passadaEm)}`}</p>}</div>
            {d && <div className="acoes-topo">
              <button type="button" className="botao pequeno fantasma ver-ficha" aria-expanded={ficha} onClick={() => setFicha(!ficha)}>{ficha ? 'Ver conversa' : 'Ver ficha'}</button>
              {d.status === 'fila' && atende && <button type="button" className="botao pequeno" onClick={async () => { if (await agir('assumir')) { setAba('minhas'); setPagina(1); avisar('A conversa é sua.'); } }}>Assumir</button>}
              {meu && <>{!interno && <button type="button" className="botao pequeno fantasma" aria-label="Devolver ao assistente" title="Devolver ao assistente" onClick={async () => { if (await agir('devolver', visto)) { abrir(null); avisar('Conversa devolvida ao assistente.'); } }}>Devolver</button>}<button type="button" className="botao pequeno fantasma" onClick={async () => { if (await agir('encerrar', visto)) { abrir(null); avisar('Chamado encerrado. Ele fica em Concluídos.'); } }}>Encerrar</button></>}
            </div>}
          </header>
          {!d ? <div className="esqueleto" role="status"><i /><i /><i /></div> : <div className={`corpo ${ficha ? 'na-ficha' : ''}`}>
            <div className="fio">
              <div className="mensagens" tabIndex={0} role="log" aria-live="polite">
                {d.mensagens.map((m, i) => (
                  <div key={m.id} className={`msg ${m.autor} ${d.mensagens[i - 1]?.autor === m.autor ? 'junta' : ''}`}>
                    {m.autor !== 'sistema' && d.mensagens[i - 1]?.autor !== m.autor && <span className="quem">{{ associado: 'Associado', assistente: 'Assistente virtual', atendente: interno ? 'Nota da equipe' : 'Atendente' }[m.autor]}</span>}
                    <Conteudo texto={m.texto} anexo={m.anexo} />
                    {m.cartao && <CartaoVisual c={m.cartao} propostas={d.propostas as unknown as EstadoProposta[]} />}
                    {m.autor !== 'sistema' && <time dateTime={m.em}>{d.encerradaEm ? quandoCompleto(m.em) : hora(m.em)}{m.entrega === 'pendente' && ', enviando'}</time>}
                    {m.entrega === 'falhou' && <p className="nao-entregue" title={m.erro ?? undefined}>Não entregue. {m.erro}</p>}
                  </div>
                ))}
                <div ref={fim} />
              </div>
              {meu ? (
                <form className="rodape" onSubmit={async (e) => {
                  e.preventDefault();
                  if (enviando || (!texto.trim() && !anexo)) return;
                  setEnviando(true);
                  envio.current ||= crypto.randomUUID();
                  if (await agir('mensagens', { id: envio.current, texto, anexo: anexo ?? undefined })) { setTexto(''); setAnexo(null); envio.current = ''; }
                  setEnviando(false);
                }}>
                  {anexo && <p className="anexado"><Icone nome="clipe" /><span>{anexo.nome}</span><button type="button" className="icone" aria-label="Tirar o arquivo" disabled={enviando} onClick={() => { setAnexo(null); envio.current = ''; }}><Icone nome="lixo" /></button></p>}
                  <input ref={arquivo} type="file" accept={ACEITA} hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; setErro(''); if (f) try { setAnexo(await lerArquivo(f, f.name)); envio.current = ''; } catch (x) { setErro((x as Error).message); } }} />
                  <button type="button" className="icone" aria-label="Anexar arquivo" title="Foto, vídeo, áudio ou PDF" disabled={enviando} onClick={() => arquivo.current?.click()}><Icone nome="clipe" /></button>
                  <textarea rows={2} value={texto} maxLength={2000} aria-label={interno ? 'Nota' : 'Resposta'} placeholder={interno ? 'Anote o andamento' : d.canal === 'web' ? 'Escreva para o associado' : `Responder por ${d.canalNome}`} onChange={(e) => { setTexto(e.target.value); envio.current = ''; }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                  <button className="icone enviar" aria-label={interno ? 'Guardar nota' : 'Enviar'} disabled={enviando || (!texto.trim() && !anexo)}><Icone nome="ir" /></button>
                </form>
              ) : <p className="rodape so-leitura">{d.status === 'fila' ? (atende ? 'Assuma a conversa para responder.' : 'Seu perfil só acompanha as conversas.') : d.status === 'humano' ? `${d.atendente} está atendendo.` : d.encerradaEm ? `Chamado concluído ${quemFechou(d)}. Só leitura.` : 'Esta conversa não está mais com o atendimento.'}</p>}
            </div>
            <Contexto d={d} meu={meu} agir={agir} />
          </div>}
        </section>
      )}
      {novo && <NovoChamado aoErro={aoErro} aoFechar={() => setNovo(false)} aoAbrir={(id) => { setNovo(false); limpar(); avisar('Chamado aberto.'); trocarAba('minhas'); abrir(id); }} />}
    </main>
  );
}
