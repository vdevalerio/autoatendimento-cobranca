/** No máximo `n` chamadas simultâneas ao ERP por processo: num pico, quem espera é a fila, não o ERP. */
export function limitador(n: number) {
  let ativos = 0;
  const fila: (() => void)[] = [];
  return async function executar<T>(f: () => Promise<T>): Promise<T> {
    if (ativos >= n) await new Promise<void>((r) => fila.push(r));
    else ativos++;
    try { return await f(); } finally {
      const proximo = fila.shift();
      if (proximo) proximo(); else ativos--;
    }
  };
}
