import { defineConfig } from 'vitest/config';

// Cada arquivo de teste abre as próprias conexões. Um processo por núcleo passaria das 100 que o PostgreSQL aceita.
export default defineConfig({ test: { maxWorkers: 4 } });
