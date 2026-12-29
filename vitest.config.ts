import { defineConfig } from 'vitest/config';

// Cada arquivo de teste abre as próprias conexões. Um processo por núcleo passaria das 100 que o PostgreSQL aceita.
// O limite de 20 s é para máquina ocupada: os testes de login fazem muitos hashes de senha e passavam dos 5 s padrão.
export default defineConfig({ test: { maxWorkers: 4, testTimeout: 20_000 } });
