import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import type { Banco } from '../banco.ts';
import { config } from '../config.ts';
import { log } from '../log.ts';
import { CABECALHO, ErroModelo, lerInicio, reconhecer, type TipoModelo } from './arquivo.ts';
import { buscar as buscarNaInternet, type Buscar, type Opcao } from './buscar.ts';
import { sincronizar } from './motores.ts';

export interface Modelo { id: string; tipo: TipoModelo; nome: string; arquivo: string; origem: 'catalogo' | 'link' | 'envio' | 'pasta'; url: string | null; licenca: string | null;
  bytes: number | null; sha256: string | null; estado: 'baixando' | 'recebendo' | 'pronto' | 'falhou'; erro: string | null; ativo: boolean; criado_em: Date }

const TENTATIVAS = 6, FOLGA = 2e9, JUNTOS = 3;
const ETAPA: Record<TipoModelo, [string, string, string]> = { texto: ['local_ativo', 'local_url', 'local_modelo'], audio: ['audio_local_ativo', 'audio_local_url', 'audio_local_modelo'] };
const gb = (n: number) => `${(n / 1e9).toFixed(1).replace('.', ',')} GB`;
const limpo = (nome: string) => nome.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(-120) || 'modelo';
const existe = (e: unknown) => (e as { code?: string }).code === '23505';

/** Guarda os arquivos de modelo: baixa, recebe, confere, apaga e diz qual está em uso. */
export class Deposito {
  private readonly tarefas = new Map<string, { parar: AbortController; fim: Promise<void> }>();
  constructor(private readonly b: Banco, private readonly buscar: Buscar = buscarNaInternet, private readonly esperaMs = 2_000) {}

  private caminho = (nome: string) => join(config.pastaModelos, nome);
  private parte = (id: string) => this.caminho(`${id}.part`);
  private mudar = (id: string, estado: Modelo['estado'], erro: string | null = null) => this.b.query('UPDATE modelos SET estado=$2, erro=$3 WHERE id=$1', [id, estado, erro]);
  private async um(id: string): Promise<Modelo> {
    const m = (await this.b.query('SELECT * FROM modelos WHERE id=$1', [id])).rows[0] as Modelo | undefined;
    if (!m) throw new ErroModelo('Esse modelo não está mais na lista.');
    return m;
  }

  /** Acerta a lista com o que há na pasta e retoma downloads que o desligamento interrompeu. */
  async iniciar(): Promise<void> {
    await mkdir(config.pastaModelos, { recursive: true });
    await this.b.query(`DELETE FROM modelos WHERE estado='recebendo'`);
    const linhas = (await this.b.query('SELECT * FROM modelos')).rows as Modelo[];
    const naPasta = (await readdir(config.pastaModelos, { withFileTypes: true })).filter((f) => f.isFile() && !f.name.startsWith('.')).map((f) => f.name);
    for (const m of linhas) if (m.estado === 'pronto' && !naPasta.includes(m.arquivo)) {
      await this.b.query(`UPDATE modelos SET estado='falhou', ativo=false, erro='O arquivo sumiu da pasta de modelos.' WHERE id=$1`, [m.id]);
    }
    for (const nome of naPasta) {
      if (nome.endsWith('.part')) { if (!linhas.some((m) => nome === `${m.id}.part`)) await rm(this.caminho(nome), { force: true }); continue; }
      if (linhas.some((m) => m.arquivo === nome) || limpo(nome) !== nome) continue;
      try {
        const tipo = reconhecer(await lerInicio(this.caminho(nome)));
        await this.b.query(`INSERT INTO modelos (tipo, nome, arquivo, origem, bytes, estado) VALUES ($1,$2,$2,'pasta',$3,'pronto') ON CONFLICT DO NOTHING`, [tipo, nome, (await stat(this.caminho(nome))).size]);
      } catch (e) { log.aviso('modelo_ignorado', { arquivo: nome, motivo: e instanceof Error ? e.message : 'erro' }); }
    }
    for (const m of linhas) if (m.estado === 'baixando') this.comecar(m);
    await sincronizar(this.b);
  }
  async parar(): Promise<void> { for (const t of this.tarefas.values()) t.parar.abort(); await Promise.all([...this.tarefas.values()].map((t) => t.fim)); }

  async listar(): Promise<(Modelo & { recebidos: number })[]> {
    const linhas = (await this.b.query('SELECT * FROM modelos ORDER BY criado_em')).rows as Modelo[];
    return Promise.all(linhas.map(async (m) => ({ ...m, bytes: m.bytes === null ? null : Number(m.bytes),
      recebidos: m.estado === 'pronto' ? Number(m.bytes) : await stat(this.parte(m.id)).then((s) => s.size, () => 0) })));
  }
  async livre(): Promise<number> { const d = await statfs(config.pastaModelos); return d.bavail * d.bsize; }
  private async caber(bytes: number): Promise<void> {
    const livre = await this.livre();
    if (bytes + FOLGA > livre) throw new ErroModelo(`Falta espaço em disco: o arquivo precisa de ${gb(bytes)} e há ${gb(livre)} livres (guardamos ${gb(FOLGA)} de folga).`);
  }
  /** Dois repositórios podem usar o mesmo nome de arquivo para modelos diferentes. */
  private async registrar(m: Pick<Modelo, 'tipo' | 'nome' | 'origem' | 'url' | 'licenca' | 'bytes' | 'sha256' | 'estado'>, arquivo: string): Promise<Modelo> {
    const id = randomUUID(), base = limpo(arquivo);
    for (const nome of [base, `${id.slice(0, 6)}-${base}`]) {
      try {
        return (await this.b.query('INSERT INTO modelos (id, tipo, nome, arquivo, origem, url, licenca, bytes, sha256, estado) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
          [id, m.tipo, m.nome, nome, m.origem, m.url, m.licenca, m.bytes, m.sha256, m.estado])).rows[0];
      } catch (e) {
        if (!existe(e)) throw e;
        if ((e as { constraint?: string }).constraint?.includes('url')) throw new ErroModelo('Esse modelo já está na lista.');
      }
    }
    throw new ErroModelo('Já existe um modelo com esse nome.');
  }

  async baixar(o: Opcao & { nome?: string }, origem: 'catalogo' | 'link'): Promise<string> {
    if (this.tarefas.size >= JUNTOS) throw new ErroModelo(`Já há ${JUNTOS} downloads em andamento. Espere um terminar.`);
    await this.caber(o.bytes ?? 0);
    const m = await this.registrar({ tipo: o.tipo, nome: o.nome ?? o.arquivo, origem, url: o.url, licenca: o.licenca, bytes: o.bytes, sha256: o.sha256, estado: 'baixando' }, o.arquivo);
    this.comecar(m);
    return m.id;
  }
  async tentarDeNovo(id: string): Promise<void> {
    const m = await this.um(id);
    if (m.estado !== 'falhou' || !m.url || this.tarefas.has(id)) throw new ErroModelo('Esse modelo não pode ser baixado de novo.');
    await this.mudar(id, 'baixando');
    this.comecar(m);
  }

  private comecar(m: Modelo): void {
    const parar = new AbortController();
    const fim = this.trazer(m, parar.signal).catch(async (e) => {
      if (parar.signal.aborted) return; // desligando ou apagando: a linha fica como está
      const erro = e instanceof ErroModelo ? e.message : 'O download caiu várias vezes. Tente de novo: ele continua de onde parou.';
      log.erro('modelo_download', { modelo: m.arquivo, erro: e instanceof Error ? e.message : 'erro' });
      await this.mudar(m.id, 'falhou', erro);
    }).catch((e) => log.erro('modelo_download', { erro: e })).finally(() => this.tarefas.delete(m.id));
    this.tarefas.set(m.id, { parar, fim });
  }

  private async trazer(m: Modelo, sinal: AbortSignal): Promise<void> {
    const parte = this.parte(m.id);
    for (let falhas = 0; ;) {
      const desde = await stat(parte).then((s) => s.size, () => 0);
      try {
        const total = m.bytes === null ? null : Number(m.bytes);
        if (total === null || desde < total) {
          const r = await this.buscar(m.url!, { desde, sinal });
          if (r.statusCode === 416) r.destroy(); // já temos tudo
          else {
            const continua = r.statusCode === 206;
            const falta = Number(r.headers['content-length'] ?? 0);
            await this.caber(falta);
            if (total === null && falta) { m.bytes = (continua ? desde : 0) + falta; await this.b.query('UPDATE modelos SET bytes=$2 WHERE id=$1', [m.id, m.bytes]); }
            await this.gravar(r, parte, continua ? desde : 0, m.bytes === null ? Infinity : Number(m.bytes));
          }
        }
        break;
      } catch (e) {
        if (sinal.aborted || e instanceof ErroModelo) throw e;
        const andou = (await stat(parte).then((s) => s.size, () => 0)) > desde;
        if ((falhas = andou ? 1 : falhas + 1) >= TENTATIVAS) throw e;
        await new Promise((ok) => setTimeout(ok, this.esperaMs * falhas));
        if (sinal.aborted) throw e;
      }
    }
    await this.concluir(m, sinal);
  }

  /** O começo do arquivo diz se ele serve: melhor recusar em 64 kB do que em 5 GB. */
  private async gravar(origem: Readable, destino: string, desde: number, max: number): Promise<TipoModelo | null> {
    const f = await open(destino, desde ? 'a' : 'w');
    let n = desde, inicio: Buffer | null = desde ? null : Buffer.alloc(0), tipo: TipoModelo | null = null;
    try {
      for await (const p of origem as AsyncIterable<Buffer>) {
        if (inicio) { inicio = Buffer.concat([inicio, p]); if (inicio.length >= CABECALHO) { tipo = reconhecer(inicio.subarray(0, CABECALHO)); inicio = null; } }
        if ((n += p.length) > max) throw new ErroModelo('O arquivo veio maior do que o informado.');
        await f.write(p);
      }
    } catch (e) {
      if (e instanceof ErroModelo) await rm(destino, { force: true }); // não serve: não adianta continuar de onde parou
      throw e;
    } finally { await f.close(); }
    return tipo;
  }

  private async concluir(m: Modelo, sinal?: AbortSignal): Promise<void> {
    const parte = this.parte(m.id);
    const refazer = async (motivo: string) => { await rm(parte, { force: true }); throw new ErroModelo(motivo); };
    const { size } = await stat(parte);
    if (m.bytes !== null && size !== Number(m.bytes)) await refazer('O arquivo chegou incompleto. Tente de novo.');
    let tipo: TipoModelo;
    try { tipo = reconhecer(await lerInicio(parte)); } catch (e) { return refazer((e as Error).message); }
    const soma = createHash('sha256');
    for await (const p of createReadStream(parte, { signal: sinal, highWaterMark: 1 << 20 })) soma.update(p as Buffer);
    const sha256 = soma.digest('hex');
    if (m.sha256 && sha256 !== m.sha256) await refazer('O arquivo chegou diferente do original. Tente de novo.');
    await rename(parte, this.caminho(m.arquivo));
    await this.b.query(`UPDATE modelos SET estado='pronto', erro=NULL, tipo=$2, bytes=$3, sha256=$4 WHERE id=$1`, [m.id, tipo, size, sha256]);
    log.info('modelo_pronto', { modelo: m.arquivo, tipo, bytes: size });
  }

  /** Recebe do navegador direto para o disco, sem passar pela memória. */
  async receber(nome: string, bytes: number | null, corpo: Readable): Promise<string> {
    await this.caber(bytes ?? 0);
    const m = await this.registrar({ tipo: 'texto', nome: nome.slice(0, 120), origem: 'envio', url: null, licenca: null, bytes, sha256: null, estado: 'recebendo' }, nome);
    try {
      await this.gravar(corpo, this.parte(m.id), 0, bytes ?? (await this.livre()) - FOLGA);
      await this.concluir(m);
      return m.id;
    } catch (e) {
      await rm(this.parte(m.id), { force: true });
      await this.b.query('DELETE FROM modelos WHERE id=$1', [m.id]);
      throw e;
    }
  }

  async apagar(id: string): Promise<void> {
    const m = await this.um(id);
    if (m.ativo) throw new ErroModelo('Esse modelo está em uso. Escolha outro ou pare de usar antes de apagar.');
    if (m.estado === 'recebendo') throw new ErroModelo('O envio ainda está em andamento. Cancele na tela em que ele começou.');
    const t = this.tarefas.get(id);
    if (t) { t.parar.abort(); await t.fim; }
    // o banco recusa se alguém ativou nesse meio tempo
    if (!(await this.b.query('DELETE FROM modelos WHERE id=$1 AND NOT ativo', [id])).rowCount) throw new ErroModelo('Esse modelo acabou de entrar em uso.');
    await rm(this.parte(id), { force: true });
    await rm(this.caminho(m.arquivo), { force: true });
  }

  /** Põe em uso e liga a etapa: um clique troca o modelo. */
  async usar(id: string): Promise<Modelo> {
    const m = await this.um(id);
    if (m.estado !== 'pronto') throw new ErroModelo('Esse modelo ainda não está pronto.');
    if (!(await stat(this.caminho(m.arquivo)).catch(() => null))) {
      await this.b.query(`UPDATE modelos SET estado='falhou', ativo=false, erro='O arquivo sumiu da pasta de modelos.' WHERE id=$1`, [id]);
      throw new ErroModelo('O arquivo sumiu da pasta de modelos.');
    }
    const [ligada, url, modelo] = ETAPA[m.tipo];
    const c = await this.b.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM config_etapas FOR UPDATE'); // duas trocas ao mesmo tempo: uma espera a outra
      await c.query('UPDATE modelos SET ativo=false WHERE tipo=$1 AND ativo', [m.tipo]);
      await c.query('UPDATE modelos SET ativo=true WHERE id=$1', [id]);
      await c.query(`UPDATE config_etapas SET ${ligada}=true, ${url}=NULL, ${modelo}=NULL, atualizada_em=now()`);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    await sincronizar(this.b, m.tipo);
    return m;
  }
  async pararDeUsar(id: string): Promise<void> {
    const m = await this.um(id), [ligada, url] = ETAPA[m.tipo];
    await this.b.query('UPDATE modelos SET ativo=false WHERE id=$1', [id]);
    await this.b.query(`UPDATE config_etapas SET ${ligada}=false, atualizada_em=now() WHERE ${url} IS NULL`);
    await sincronizar(this.b);
  }
}
