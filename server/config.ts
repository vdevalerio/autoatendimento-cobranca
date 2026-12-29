import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');

function obrigatoria(nome: string): string {
  const v = process.env[nome];
  if (!v) throw new Error(`Variável ${nome} ausente. Rode "npm run setup" para criar o .env.`);
  return v;
}

export const config = {
  porta: Number(process.env.PORTA ?? 4200),
  host: process.env.HOST ?? '127.0.0.1',
  get bancoUrl() { return obrigatoria('DATABASE_URL'); },
  /** Deriva as chaves de cifra, HMAC e cookie. Fica fora do banco: um dump sozinho não revela a chave da IA. */
  get segredo() { return obrigatoria('APP_SECRET'); },
  get senhaAdmin() { return obrigatoria('ADMIN_SENHA'); },
  get senhaAtendente() { return obrigatoria('ATENDENTE_SENHA'); },
  /** Sem ERP_URL, o servidor sobe o simulador junto. */
  erpUrl: process.env.ERP_URL,
  /** Abre o simulador de canais e mostra os códigos nele. Precisa ser false em produção: quem vê o código passa pela identidade. */
  demo: process.env.MODO_DEMO === 'true',
  /** Onde ficam os arquivos de modelo. A mesma pasta é montada nos motores. */
  pastaModelos: resolve(process.env.PASTA_MODELOS || 'modelos'),
  /** Onde ficam os boletos em PDF enquanto não há nuvem (server/arquivos/armazem.ts). */
  pastaArquivos: resolve(process.env.PASTA_ARQUIVOS || 'arquivos'),
  motorTexto: process.env.MOTOR_TEXTO_URL || `http://127.0.0.1:${process.env.MOTOR_TEXTO_PORTA || 4310}`,
  motorAudio: process.env.MOTOR_AUDIO_URL || `http://127.0.0.1:${process.env.MOTOR_AUDIO_PORTA || 4311}`,
  cambio: Number(process.env.CAMBIO_BRL ?? 5.8),
  /** Máximo que uma conversa gasta com IA paga (texto e áudio), em reais. O limite do negócio é R$ 0,10. */
  tetoIaReais: Number(process.env.TETO_IA_REAIS || 0.04),
  /** Nº de proxies confiáveis na frente; sem isso o limite por IP seria burlável por X-Forwarded-For. */
  proxies: Number(process.env.PROXIES_CONFIAVEIS ?? 0),

  /** Silêncio que o assistente espera antes de responder: as pessoas escrevem picado, com pausas de 2 a 4 s. */
  esperaRajadaMs: 4200,
  /** Pedido que já veio inteiro em uma mensagem só (server/agente/completo.ts). */
  esperaCurtaMs: 1200,
  /** Quem não para de escrever é respondido depois disto, contado da primeira mensagem sem resposta. */
  esperaMaximaMs: 12_000,
  /** Contado do fim da espera, quando o assistente deveria começar a trabalhar. */
  avisoLentidaoMs: 5000,
  inatividadeMin: 30,
};
