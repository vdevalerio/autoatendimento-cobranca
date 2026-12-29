import { semearUsuarios } from './acesso/usuarios.ts';
import { armazem } from './arquivos/armazem.ts';
import { abrirBanco, migrar } from './banco.ts';
import { Entregador } from './canais/entregador.ts';
import { config } from './config.ts';
import { Leitor } from './conversa/comprovantes.ts';
import { Midias } from './conversa/midias.ts';
import { Processador } from './conversa/processador.ts';
import { ClienteErp } from './erp/cliente.ts';
import { ConsultaErp } from './erp/consulta.ts';
import { criarApp } from './http/app.ts';
import { fabricaDeEtapas } from './ia/config.ts';
import { pararLeitura } from './ia/ocr.ts';
import { log } from './log.ts';
import { ligarNotificacoes } from './notificacoes.ts';
import { Deposito } from './modelos/deposito.ts';

const banco = abrirBanco(config.bancoUrl);
banco.on('error', (e) => log.erro('banco', { erro: e }));
await migrar(banco);
const pararNotificacoes = ligarNotificacoes(banco);
await semearUsuarios(banco, config.senhaAdmin, config.senhaAtendente);

let erpUrl = config.erpUrl;
if (!erpUrl) {
  const { criarSimulador } = await import('../simulador/servidor.ts');
  erpUrl = await criarSimulador().app.listen({ port: 0, host: '127.0.0.1' });
  log.info('simulador_erp', { url: erpUrl });
  const { semearBase } = await import('../simulador/boletos.ts');
  void semearBase(armazem()).then((r) => log.info('boletos_ficticios', r), (e) => log.erro('boletos_ficticios', { erro: e }));
}
const servicos = { banco, consulta: new ConsultaErp(new ClienteErp(erpUrl)), etapas: fabricaDeEtapas(banco), deposito: new Deposito(banco) };
const processador = new Processador(servicos);
const entregador = new Entregador(banco);
const midias = new Midias(servicos);
const leitor = new Leitor(servicos);
const app = await criarApp(servicos);
await app.listen({ port: config.porta, host: config.host });
processador.iniciar();
entregador.iniciar();
midias.iniciar();
leitor.iniciar();
await servicos.deposito.iniciar();
// Quando um modelo termina de carregar, ele já é aquecido aqui, e não no primeiro atendimento.
const vigia = setInterval(() => void servicos.etapas().catch(() => {}), 3_000);
console.log(`\n  Associado   http://localhost:${config.porta}\n  Equipe      no mesmo endereço, com e-mail e senha${config.demo ? `\n  Simulador   http://localhost:${config.porta}/simulador` : ''}\n`);

let saindo = false;
for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, async () => {
    if (saindo) return;
    saindo = true;
    clearInterval(vigia);
    await servicos.deposito.parar(); // o que baixou até aqui fica guardado
    await app.close();
    await midias.parar();
    pararLeitura(); // antes de esperar o leitor: a leitura em andamento volta para a fila
    await leitor.parar();
    await processador.parar(); // termina os turnos em andamento
    await entregador.parar();
    await pararNotificacoes();
    await banco.end();
    process.exit(0);
  });
}
