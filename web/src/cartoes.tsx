import { useState } from 'react';
import type { Cartao } from '../../server/agente/cartoes.ts';
import { api, data, mes, reais } from './api.ts';

export interface EstadoProposta { id: string; estado: 'aberta' | 'enviando' | 'registrada' | 'incerta' | 'recusada' | 'substituida'; expiraEm: string }

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  return (
    <button type="button" className="botao" onClick={async () => {
      try { await navigator.clipboard.writeText(texto.replace(/\D/g, '')); setOk(true); } catch { setOk(false); }
      setTimeout(() => setOk(null), 2500);
    }}><span aria-live="polite">{ok === null ? 'Copiar código do boleto' : ok ? 'Código copiado' : 'Segure o código acima para copiar'}</span></button>
  );
}

function Proposta({ c, estado, aoConfirmar }: { c: Extract<Cartao, { tipo: 'proposta' }>; estado?: EstadoProposta; aoConfirmar?: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const vencida = new Date(c.expiraEm) < new Date();
  const situacao = estado?.estado ?? 'aberta';
  const aviso = { aberta: vencida ? 'Proposta vencida. Peça um novo cálculo.' : '', enviando: 'Registrando o acordo…', registrada: 'Acordo registrado. Um atendente manda o boleto da entrada.',
    incerta: 'Um atendente vai conferir este registro. Não pague ainda.', recusada: 'Proposta não registrada.', substituida: 'Trocada por uma proposta mais nova.' }[situacao];
  return (
    <div className="cartao">
      <h3>Proposta em {c.parcelas.length} vezes</h3>
      <p className="menor">{c.meses.join(', ')}</p>
      <table>
        <tbody>
          {c.parcelas.map((p) => <tr key={p.numero}><th scope="row">{p.entrada ? 'Entrada (hoje)' : `Parcela ${p.numero}`}</th><td>{data(p.vencimento)}</td><td className="valor">{reais(p.valor)}</td></tr>)}
        </tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Total com multa e juros</th><td className="valor">{reais(c.total)}</td></tr></tfoot>
      </table>
      {aviso ? <p className={`selo ${situacao}`} role="status">{aviso}</p> : aoConfirmar && (
        <button type="button" className="botao cheio" disabled={enviando} onClick={async () => {
          setEnviando(true); setErro('');
          try { await api(`/api/conversa/propostas/${c.propostaId}/confirmar`, { corpo: {} }); aoConfirmar(); setTimeout(() => setEnviando(false), 4000); }
          catch (e) { setErro((e as Error).message); setEnviando(false); }
        }}>{enviando ? 'Enviando…' : 'Confirmar acordo'}</button>
      )}
      {erro && <p className="erro" role="alert">{erro} Toque de novo: não registra em dobro.</p>}
    </div>
  );
}

export function CartaoVisual({ c, propostas = [], aoConfirmar }: { c: Cartao; propostas?: EstadoProposta[]; aoConfirmar?: () => void }) {
  switch (c.tipo) {
    case 'debitos':
      return (
        <div className="cartao">
          <h3>Boletos em aberto</h3>
          <ul className="debitos">
            {c.itens.map((i, k) => (
              <li key={k}>
                <div><strong>{mes(i.competencia)}</strong><span className="valor">{reais(i.total ?? i.original)}</span></div>
                <div className="menor"><span>{i.veiculo}, vencimento {data(i.vencimento)}</span>
                  <span>{i.total === null ? 'sem encargos' : i.diasAtraso > 0 ? `${i.diasAtraso} dias de atraso` : 'em dia'}</span></div>
                {!!i.multa && <div className="menor"><span>{reais(i.original)} + multa {reais(i.multa)} + juros {reais(i.juros ?? 0)}</span></div>}
              </li>
            ))}
          </ul>
          {c.total !== null && <p className="total"><span>Total hoje</span><span className="valor">{reais(c.total)}</span></p>}
        </div>
      );
    case 'boleto':
      return (
        <div className="cartao">
          <h3>2ª via de {mes(c.competencia)}</h3>
          <p className="menor">{c.veiculo}</p>
          <p className="total"><span>Vence em {data(c.vencimento)}</span>{c.valor !== null && <span className="valor">{reais(c.valor)}</span>}</p>
          <p className="linha">{c.linhaDigitavel}</p>
          <Copiar texto={c.linhaDigitavel} />
          <a className="botao fantasma" href={c.urlPdf} target="_blank" rel="noreferrer noopener">Abrir PDF</a>
        </div>
      );
    case 'opcoes_parcelamento':
      return (
        <div className="cartao">
          <h3>Opções para {reais(c.total)}</h3>
          <table>
            <thead><tr><th scope="col">Vezes</th><th scope="col">Entrada</th><th scope="col" className="valor">Demais</th></tr></thead>
            <tbody>{c.opcoes.map((o) => <tr key={o.vezes}><th scope="row">{o.vezes}x</th><td>{reais(o.entrada)}</td><td className="valor">{o.vezes - 1} de {reais(o.parcela)}</td></tr>)}</tbody>
          </table>
        </div>
      );
    case 'proposta':
      return <Proposta c={c} estado={propostas.find((p) => p.id === c.propostaId)} aoConfirmar={aoConfirmar} />;
    case 'pagamentos':
      return (
        <div className="cartao">
          <h3>Pagamentos confirmados</h3>
          {c.itens.length ? <table><tbody>{c.itens.map((i, k) => <tr key={k}><th scope="row">{data(i.data)}</th><td className="valor">{reais(i.valor)}</td></tr>)}</tbody></table> : <p>Nenhum pagamento recente.</p>}
          {c.emAberto.length > 0 && <p className="menor">Ainda em aberto: {c.emAberto.join(', ')}</p>}
        </div>
      );
  }
}
