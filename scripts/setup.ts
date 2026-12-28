import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const rodar = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
const senha = () => randomBytes(9).toString('base64url');

if (!existsSync('.env')) {
  const modelo = readFileSync('.env.example', 'utf8');
  writeFileSync('.env', modelo
    .replace(/^APP_SECRET=$/m, `APP_SECRET=${randomBytes(32).toString('base64url')}`)
    .replace(/^ADMIN_SENHA=$/m, `ADMIN_SENHA=${senha()}`)
    .replace(/^ATENDENTE_SENHA=$/m, `ATENDENTE_SENHA=${senha()}`), { mode: 0o600 });
  console.log('Criei o .env com senhas e segredo aleatórios.');
}
rodar('docker', ['compose', 'up', '-d', '--wait']);

const { config } = await import('../server/config.ts');
const { abrirBanco, migrar } = await import('../server/banco.ts');
const banco = abrirBanco(config.bancoUrl);
await migrar(banco);
await banco.end();
rodar('npm', ['run', 'build']);

console.log(`\nPronto. Rode: npm start\n\n  Senha do admin:      ${config.senhaAdmin}\n  Senha do atendente:  ${config.senhaAtendente}\n  (ficam no arquivo .env)\n`);
