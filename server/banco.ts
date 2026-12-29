import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

export type Banco = pg.Pool;
export type Executor = pg.Pool | pg.PoolClient;

/** `esquema` separa os evals dos dados reais: conversa de teste nunca cai na fila do atendente. */
export function abrirBanco(url: string, esquema = 'public', max = 20): Banco {
  return new pg.Pool({ connectionString: url, max, options: `-c search_path=${esquema}` });
}

/** Sem os \r: o Git do Windows troca o fim de linha, e isso não é mudança. */
const somaDe = (sql: string) => createHash('sha256').update(sql.replaceAll('\r', '')).digest('hex');

/**
 * Cada arquivo roda uma vez e tem a assinatura guardada. Se alguém edita um que já rodou, este banco ficaria diferente
 * do código sem ninguém saber: o sistema para e diz o que fazer.
 */
export async function migrar(banco: Banco, esquema = 'public', pasta = new URL('./migrations/', import.meta.url)): Promise<void> {
  const c = await banco.connect();
  try {
    await c.query('SELECT pg_advisory_lock(4200)');
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${pg.escapeIdentifier(esquema)}`);
    await c.query('CREATE TABLE IF NOT EXISTS migracoes (nome text PRIMARY KEY)');
    await c.query('ALTER TABLE migracoes ADD COLUMN IF NOT EXISTS soma text');
    const feitas = new Map<string, string | null>((await c.query('SELECT nome, soma FROM migracoes')).rows.map((r) => [r.nome, r.soma]));
    const arquivos = readdirSync(pasta).sort().map((nome) => { const sql = readFileSync(new URL(nome, pasta), 'utf8'); return { nome, sql, soma: somaDe(sql) }; });
    const mudou = arquivos.filter((a) => feitas.get(a.nome) && feitas.get(a.nome) !== a.soma).map((a) => a.nome);
    if (mudou.length) throw new Error(`Migração alterada depois de aplicada neste banco: ${mudou.join(', ')}. Desfaça a mudança e escreva outra migração. Se os dados são de teste, "make apagar-banco" e "npm run setup" recriam o banco.`);
    for (const { nome, sql, soma } of arquivos) {
      if (feitas.has(nome)) {
        // Banco de antes desta trava: vale o arquivo de hoje como ponto de partida.
        if (!feitas.get(nome)) await c.query('UPDATE migracoes SET soma=$2 WHERE nome=$1', [nome, soma]);
        continue;
      }
      await c.query('BEGIN');
      try {
        await c.query(sql);
        await c.query('INSERT INTO migracoes (nome, soma) VALUES ($1,$2)', [nome, soma]);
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
