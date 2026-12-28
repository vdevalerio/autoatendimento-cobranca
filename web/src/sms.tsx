import { useEffect, useState } from 'react';
import { api, ErroApi, hora } from './api.ts';
import { PESSOAS, type SmsDemo } from './demo.ts';

export function Sms() {
  const [lista, setLista] = useState<SmsDemo[]>([]);
  const [fora, setFora] = useState(false);
  useEffect(() => { document.title = 'SMS de teste'; const f = () => api<SmsDemo[]>('/api/demo/sms').then(setLista, (e) => { if (e instanceof ErroApi && e.status === 404) setFora(true); }); void f(); const t = setInterval(f, 1500); return () => clearInterval(t); }, []);
  if (fora) return <main className="vazio-tela"><h1>O modo de demonstração está desligado</h1></main>;
  return (
    <main className="pagina sms-demo">
      <header className="cabecalho"><div><h1>SMS de teste</h1><p>Faz o papel do celular do associado. Só existe com MODO_DEMO=true.</p></div></header>
      <section className="aparelho" aria-live="polite" aria-label="Mensagens recebidas">{lista.length ? lista.map((s) => <article key={s.id}><span className="menor">Para {s.destino}, {hora(s.em)}</span><p>{s.texto}</p></article>) : <p className="menor centro">Nenhum SMS ainda. Informe um CPF na entrada ou no chat.</p>}</section>
      <section className="bloco"><h2>CPFs fictícios</h2><table><tbody>{PESSOAS.map(([n, c, o]) => <tr key={c}><th scope="row">{n}</th><td className="cpf">{c}</td><td>{o}</td></tr>)}</tbody></table></section>
    </main>
  );
}
