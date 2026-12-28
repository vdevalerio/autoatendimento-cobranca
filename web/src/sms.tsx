import { useEffect, useState } from 'react';
import { api, ErroApi, hora } from './api.ts';

const PESSOAS = [['Marcos', '123.456.789-09', '1 boleto, 3 dias de atraso'], ['Joana', '987.654.321-00', '3 meses em atraso'], ['Roberto', '111.222.333-96', '2 meses, um acima de 30 dias'],
  ['Carla', '222.333.444-05', 'carro e moto'], ['Patrícia', '333.444.555-08', '40 dias de atraso'], ['Sérgio', '444.555.666-19', 'acima de 90 dias'], ['Lúcia', '666.777.888-30', 'débito baixo demais para parcelar'], ['Antônio', '777.888.999-41', 'nada em aberto']];

export function Sms() {
  const [lista, setLista] = useState<{ id: number; destino: string; texto: string; em: string }[]>([]);
  const [fora, setFora] = useState(false);
  useEffect(() => { document.title = 'SMS de teste'; const f = () => api<typeof lista>('/api/demo/sms').then(setLista, (e) => { if (e instanceof ErroApi && e.status === 404) setFora(true); }); void f(); const t = setInterval(f, 1500); return () => clearInterval(t); }, []);
  if (fora) return <p className="carregando">O modo de demonstração está desligado.</p>;
  return (
    <main className="admin">
      <header><h1>SMS de teste</h1></header>
      <p>Faz o papel do celular do associado. Só existe com MODO_DEMO=true.</p>
      <section aria-live="polite">{lista.length ? <ul className="sms">{lista.map((s) => <li key={s.id}><span className="menor">Para {s.destino}, {hora(s.em)}</span><p>{s.texto}</p></li>)}</ul> : <p className="faixa">Nenhum SMS ainda. Informe um CPF no chat.</p>}</section>
      <section><h2>CPFs fictícios para testar</h2><table><tbody>{PESSOAS.map(([n, c, o]) => <tr key={c}><th scope="row">{n}</th><td className="cpf">{c}</td><td>{o}</td></tr>)}</tbody></table></section>
    </main>
  );
}
