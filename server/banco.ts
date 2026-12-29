import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

export type Banco = pg.Pool;
export type Executor = pg.Pool | pg.PoolClient;

/** `esquema` separa os evals dos dados reais: conversa de teste nunca cai na fila do atendente. */
export function abrirBanco(url: string, esquema = 'public', max = 20): Banco {
  return new pg.Pool({ connectionString: url, max, options: `-c search_path=${esquema}` });
}

export async function migrar(banco: Banco, esquema = 'public'): Promise<void> {
  const c = await banco.connect();
  try {
    await c.query('SELECT pg_advisory_lock(4200)');
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${pg.escapeIdentifier(esquema)}`);
    await c.query('CREATE TABLE IF NOT EXISTS migracoes (nome text PRIMARY KEY)');
    const feitas = new Set((await c.query('SELECT nome FROM migracoes')).rows.map((r) => r.nome));
    const pasta = new URL('./migrations/', import.meta.url);
    for (const nome of readdirSync(pasta).sort()) {
      if (feitas.has(nome)) continue;
      await c.query('BEGIN');
      try {
        await c.query(readFileSync(new URL(nome, pasta), 'utf8'));
        await c.query('INSERT INTO migracoes VALUES ($1)', [nome]);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK'); throw e; }
    }
  } finally {
    await c.query('SELECT pg_advisory_unlock(4200)').catch(() => {});
    c.release();
  }
}

export async function transacao<T>(banco: Banco, f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await banco.connect();
  try {
    await c.query('BEGIN');
    const r = await f(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}
