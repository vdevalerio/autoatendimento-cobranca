import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import { abrirBanco, migrar } from '../server/banco.ts';
import { config } from '../server/config.ts';

const esquema = `teste_${randomUUID().slice(0, 8)}`, banco = abrirBanco(config.bancoUrl, esquema, 2);
const dir = mkdtempSync(join(tmpdir(), 'migracoes-')), pasta = pathToFileURL(`${dir}/`);
const gravar = (nome: string, sql: string) => writeFileSync(join(dir, nome), sql);
const rodar = () => migrar(banco, esquema, pasta);
afterAll(async () => { await banco.query(`DROP SCHEMA ${esquema} CASCADE`); await banco.end(); rmSync(dir, { recursive: true, force: true }); });

test('migração editada depois de aplicada para o sistema, em vez de ser ignorada', async () => {
  gravar('001.sql', 'CREATE TABLE coisas (id int);\n');
  await rodar();
  await rodar(); // nada mudou
  gravar('001.sql', 'CREATE TABLE coisas (id int);\r\n');
  await rodar(); // o fim de linha do Windows não conta
  gravar('001.sql', 'CREATE TABLE coisas (id int, nome text);\n');
  gravar('002.sql', 'CREATE TABLE outras (id int);\n');
  await expect(rodar()).rejects.toThrow(/001\.sql/);
  expect((await banco.query(`SELECT to_regclass('outras') AS t`)).rows[0].t).toBeNull(); // parou antes de mexer no banco
  gravar('001.sql', 'CREATE TABLE coisas (id int);\n');
  await rodar();
  expect((await banco.query('SELECT nome FROM migracoes ORDER BY 1')).rows.map((r) => r.nome)).toEqual(['001.sql', '002.sql']);
});

test('banco de antes da trava ganha as assinaturas e segue', async () => {
  await banco.query('UPDATE migracoes SET soma=NULL');
  await rodar();
  expect((await banco.query('SELECT count(soma)::int AS n FROM migracoes')).rows[0].n).toBe(2);
});
