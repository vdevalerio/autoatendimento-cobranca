import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { semearUsuarios } from '../server/acesso/usuarios.ts';
import { abrirBanco, migrar } from '../server/banco.ts';
import { Entregador } from '../server/canais/entregador.ts';
import { config } from '../server/config.ts';
import { Midias } from '../server/conversa/midias.ts';
import { Processador } from '../server/conversa/processador.ts';
import type { Servicos } from '../server/conversa/conversa.ts';
import { ClienteErp } from '../server/erp/cliente.ts';
import { ConsultaErp } from '../server/erp/consulta.ts';
import { criarApp } from '../server/http/app.ts';
import type { Etapas } from '../server/ia/config.ts';
import type { ModeloIa, PedidoIa, RespostaIa } from '../server/ia/tipos.ts';
import type { Buscar } from '../server/modelos/buscar.ts';
import { Deposito } from '../server/modelos/deposito.ts';
import { silenciarLog } from '../server/log.ts';
import { ligarNotificacoes } from '../server/notificacoes.ts';
import { criarSimulador, type Comportamento } from '../simulador/servidor.ts';

export const USO = { entrada: 1000, saida: 50, cacheLido: 0, cacheEscrito: 0 };
type Roteiro = (p: PedidoIa) => Partial<RespostaIa> | Promise<Partial<RespostaIa>>;

/** Servidor completo com Postgres de verdade (esquema próprio), simulador do ERP rápido e LLM roteirizado. */
export async function subir(erp: Partial<Comportamento> = {}) {
  silenciarLog();
  Object.assign(config, { esperaRajadaMs: 150, esperaSaudacaoMs: 300, tetoIaReais: 5, demo: true, pastaModelos: mkdtempSync(join(tmpdir(), 'modelos-')), pastaArquivos: mkdtempSync(join(tmpdir(), 'arquivos-')) });
  const esquema = `teste_${randomUUID().slice(0, 8)}`;
  const banco = abrirBanco(config.bancoUrl, esquema);
  await migrar(banco, esquema);
  const pararNotificacoes = ligarNotificacoes(banco);
  await semearUsuarios(banco, config.senhaAdmin, config.senhaAtendente);
  const sim = criarSimulador({ latenciaMs: 5, latenciaValorMs: 5, falhaPct: 0, picoPct: 0, ...erp });
  const url = await sim.app.listen({ port: 0, host: '127.0.0.1' });
  const pedidos: PedidoIa[] = [];
  const ia = { roteiro: (() => ({ texto: 'Certo.' })) as Roteiro };
  const modelo: ModeloIa = { id: 'falso', precos: { entrada: 1, saida: 1 },
    gerar: async (p) => { pedidos.push(structuredClone(p)); return { texto: '', chamadas: [], uso: USO, ...(await ia.roteiro(p)) }; } };
  // Só a API por padrão: cada teste liga a etapa que quer ver.
  const rede: { buscar: Buscar } = { buscar: async () => { throw new Error('teste sem internet'); } };
  const etapas: Etapas = { regras: false, local: null, api: modelo, ouvintes: [] };
  const servicos: Servicos = { banco, consulta: new ConsultaErp(new ClienteErp(url)), etapas: async () => etapas, deposito: new Deposito(banco, async (u, o) => rede.buscar(u, o), 5), buscar: async (u, o) => rede.buscar(u, o) };
  const processador = new Processador(servicos);
  const entregador = new Entregador(banco, 20);
  const midias = new Midias(servicos, 20);
  const app = await criarApp(servicos);
  processador.iniciar(); entregador.iniciar(); midias.iniciar();
  return { app, banco, rede, sim, ia, etapas, modelo, pedidos, servicos, processador,
    async derrubar() {
      await midias.parar(); await processador.parar(); await entregador.parar(); await app.close(); await sim.app.close();
      await servicos.deposito.parar(); rmSync(config.pastaModelos, { recursive: true, force: true }); rmSync(config.pastaArquivos, { recursive: true, force: true });
      await pararNotificacoes();
      await banco.query(`DROP SCHEMA ${esquema} CASCADE`); await banco.end();
    } };
}

export async function ate<T>(f: () => Promise<T | undefined | null | false>, ms = 5000): Promise<T> {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fim) throw new Error('tempo esgotado esperando a condição');
    await new Promise((r) => setTimeout(r, 25));
  }
}

export class Cliente {
  cookie = '';
  constructor(private app: FastifyInstance, private banco: Servicos['banco']) {}
  get id() { return decodeURIComponent(this.cookie).split('=')[1]!.split('.')[0]!; }
  async abrir() {
    const r = await this.app.inject({ method: 'POST', url: '/api/conversas' });
    this.cookie = String(r.headers['set-cookie']).split(';')[0]!;
    return this;
  }
  mandar(texto: string, id = randomUUID(), anexo?: { tipo: string; base64: string; nome?: string }) {
    return this.app.inject({ method: 'POST', url: '/api/conversa/mensagens', headers: { cookie: this.cookie }, payload: { id, texto, anexo } });
  }
  async ver() { return (await this.app.inject({ url: '/api/conversa', headers: { cookie: this.cookie } })).json(); }
  async falas(): Promise<string[]> { return (await this.ver()).mensagens.filter((m: { autor: string }) => m.autor !== 'associado').map((m: { texto: string }) => m.texto); }
  esperar(re: RegExp, ms?: number) { return ate(async () => (await this.falas()).find((t) => re.test(t)), ms); }
  async codigo() {
    const t = await ate(async () => (await this.banco.query('SELECT texto FROM entregas WHERE conversa_id=$1 AND mensagem_id IS NULL ORDER BY id DESC LIMIT 1', [this.id])).rows[0]?.texto as string);
    return /\d{6}/.exec(t)![0];
  }
  async identificar(cpf: string) { await this.mandar(cpf); await this.mandar(await this.codigo()); await this.esperar(/Identidade confirmada/); }
}

/** Entra pela rota de verdade e devolve um "navegador" com a sessão. */
export async function entrar(app: FastifyInstance, email: string, senha: string) {
  const r = await app.inject({ method: 'POST', url: '/api/entrar', payload: { email, senha } });
  if (r.statusCode !== 200) throw new Error(`entrar ${email}: ${r.statusCode} ${r.body}`);
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  return (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { cookie } });
}
