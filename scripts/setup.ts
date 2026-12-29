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
rodar('npm', ['run', 'motores']); // as imagens baixam em segundo plano enquanto o resto termina

const { config } = await import('../server/config.ts');
const { abrirBanco, migrar } = await import('../server/banco.ts');
const { EMAIL_ADMIN, EMAIL_ATENDENTE, semearUsuarios } = await import('../server/acesso/usuarios.ts');
const banco = abrirBanco(config.bancoUrl);
await migrar(banco);
await semearUsuarios(banco, config.senhaAdmin, config.senhaAtendente);
await banco.end();
rodar('npm', ['run', 'build']);

console.log(`
Pronto. Rode: npm start

  Entrada da equipe: http://localhost:${config.porta}/equipe
  Administrador  ${EMAIL_ADMIN}  ${config.senhaAdmin}
  Atendente      ${EMAIL_ATENDENTE}  ${config.senhaAtendente}
  (senhas iniciais, guardadas no .env; valem até alguém trocar no painel)
`);
