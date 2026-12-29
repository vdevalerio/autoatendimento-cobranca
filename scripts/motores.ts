import { execFileSync, spawn } from 'node:child_process';

// Liga os motores dos modelos locais. "npm run motores" baixa as imagens na primeira vez (uns 3 GB; com placa NVIDIA, 13 GB) e mostra o andamento.
// Com --se-baixados, que o "npm start" usa, só liga o que já está na máquina: quem não quer modelo local não baixa nada.
// Em um servidor sem Docker, aponte MOTOR_TEXTO_URL e MOTOR_AUDIO_URL para onde eles rodam.
const soBaixados = process.argv.includes('--se-baixados');
if (!process.env.MOTOR_TEXTO_URL) {
  let placa = false;
  try { placa = execFileSync('docker', ['info', '--format', '{{json .Runtimes}}'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000 }).includes('nvidia'); } catch { /* sem Docker: o resto funciona */ }
  const p = spawn('docker', ['compose', '-f', 'docker-compose.yml', ...(placa ? ['-f', 'docker-compose.gpu.yml'] : []), '--profile', 'motores', 'up', '-d', ...(soBaixados ? ['--pull', 'never'] : []), 'motor-texto', 'motor-audio'],
    soBaixados ? { detached: true, stdio: 'ignore' } : { stdio: 'inherit' });
  if (soBaixados) { p.on('error', () => {}); p.unref(); }
  else {
    p.on('error', () => { console.error('Não encontrei o Docker.'); process.exitCode = 1; });
    p.on('exit', (codigo) => { process.exitCode = codigo ?? 1; });
  }
}
