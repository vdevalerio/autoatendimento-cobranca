import { execFileSync, spawn } from 'node:child_process';

// Liga os motores dos modelos locais em segundo plano: na primeira vez o Docker baixa as imagens, e o sistema não espera por isso.
// Em um servidor sem Docker, aponte MOTOR_TEXTO_URL e MOTOR_AUDIO_URL para onde eles rodam.
if (!process.env.MOTOR_TEXTO_URL) {
  let placa = false;
  try { placa = execFileSync('docker', ['info', '--format', '{{json .Runtimes}}'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000 }).includes('nvidia'); } catch { /* sem Docker: o resto funciona */ }
  const p = spawn('docker', ['compose', '-f', 'docker-compose.yml', ...(placa ? ['-f', 'docker-compose.gpu.yml'] : []), '--profile', 'motores', 'up', '-d', 'motor-texto', 'motor-audio'],
    { detached: true, stdio: 'ignore' });
  p.on('error', () => {});
  p.unref();
}
