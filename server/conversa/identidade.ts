import { randomInt } from 'node:crypto';
import { type Executor, transacao } from '../banco.ts';
import { canalDoCodigo } from '../canais/config.ts';
import { canalPorId } from '../canais/registro.ts';
import { type Canal, type Dados, FalhaCanal } from '../canais/tipos.ts';
import { mesmoTelefone } from '../dominio/telefone.ts';
import type { Associado } from '../erp/cliente.ts';
import { hmac, iguais } from '../segredos.ts';
import { log } from '../log.ts';
import { type Conversa, dizer, dizerTravando, lerConversa, type Servicos } from './conversa.ts';

const VALIDADE_MIN = 5, MAX_TENTATIVAS = 5, MAX_POR_CPF_HORA = 3, MAX_POR_CONVERSA = 5;

export async function codigoAtivo(b: Executor, conversaId: string): Promise<boolean> {
  return !!(await b.query('SELECT 1 FROM codigos WHERE conversa_id=$1 AND NOT encerrado AND expira_em>now()', [conversaId])).rowCount;
}

/**
 * Porta única da identidade. O CPF sozinho nunca basta: sempre falta provar a posse do celular do cadastro.
 * - O serviço garante o número de quem escreve (WhatsApp) e ele é o do cadastro: confirmado na hora.
 * - Em qualquer outro caso (site, outro número, CPF que não existe): código para o celular do cadastro.
 * Número diferente e CPF inexistente recebem a mesma resposta, então testar CPFs não revela quem é associado.
 */
export async function confirmarCpf(b: Executor, s: Servicos, c: Conversa, cpf: string, aoConfirmar: (b: Executor) => Promise<void>): Promise<(() => Promise<void>) | null> {
  const telefone = c.contato && canalPorId(c.canal)?.telefoneGarantido?.(c.contato);
  const pedidos = (await b.query('SELECT count(*)::int AS n FROM codigos WHERE conversa_id=$1', [c.id])).rows[0].n;
  if (!telefone || pedidos >= MAX_POR_CONVERSA) return pedirCodigo(b, s, c, cpf);
  await dizer(b, c.id, 'assistente', 'Só um instante, vou conferir o cadastro.');
  // o prazo cobre as três tentativas no ERP e solta o assistente se este processo cair no meio
  await b.query(`UPDATE conversas SET conferindo_ate=now()+interval '40 seconds', trava=NULL, processar_em=CASE WHEN processar_em IS NOT NULL THEN now()+interval '40 seconds' END WHERE id=$1`, [c.id]);
  const soltar = (t: Executor) => t.query('UPDATE conversas SET conferindo_ate=NULL, processar_em=CASE WHEN processar_em IS NOT NULL THEN now() END WHERE id=$1', [c.id]);
  return async () => {
    let a: Associado | null;
    try { a = await s.consulta.erp.associadoPorCpf(cpf); }
    catch (e) {
      log.aviso('identificacao_erp_falhou', { conversa: c.id, erro: e });
      return transacao(s.banco, async (t) => {
        if ((await lerConversa(t, c.id, true)).status === 'encerrada') return;
        await dizer(t, c.id, 'assistente', 'O sistema da associação não respondeu e não consegui conferir o cadastro. Mande o CPF de novo em alguns minutos ou escreva "atendente" para falar com uma pessoa.');
        await soltar(t);
      });
    }
    const tarefa = await transacao(s.banco, async (t) => {
      const atual = await lerConversa(t, c.id, true); // pode ter mudado enquanto o ERP respondia
      if (atual.status === 'encerrada' || atual.associado_id) return null;
      if (!a || !mesmoTelefone(a.telefone, telefone)) {
        const enviar = await pedirCodigo(t, s, atual, cpf, a);
        await soltar(t);
        return enviar;
      }
      await soltar(t);
      await t.query('UPDATE codigos SET encerrado=true WHERE conversa_id=$1', [c.id]);
      await identificar(t, c.id, a, 'telefone');
      await aoConfirmar(t);
      s.consulta.aquecer(a.id);
      return null;
    });
    await tarefa?.();
  };
}

async function identificar(b: Executor, conversaId: string, a: Pick<Associado, 'id' | 'nome' | 'veiculos'>, por: 'codigo' | 'telefone'): Promise<void> {
  await b.query('UPDATE conversas SET associado_id=$2, associado_nome=$3, veiculos=$4, identificado_em=now(), identificado_por=$5 WHERE id=$1',
    [conversaId, a.id, a.nome, JSON.stringify(a.veiculos), por]);
  await dizer(b, conversaId, 'assistente', `Obrigado, ${a.nome.split(' ')[0]}. Identidade confirmada.`);
}

/**
 * Responde igual para CPF que existe e que não existe, e responde antes de consultar o ERP: nem o texto
 * nem o tempo de resposta revelam quem é associado. Devolve o trabalho a fazer depois do COMMIT.
 * `achado`: resultado do ERP, quando ele já foi consultado.
 */
async function pedirCodigo(b: Executor, s: Servicos, c: Conversa, cpf: string, achado?: Associado | null): Promise<(() => Promise<void>) | null> {
  const cpfHmac = hmac('cpf', cpf);
  await b.query('SELECT pg_advisory_xact_lock(hashtext($1))', [cpfHmac]); // dois pedidos juntos não furam o limite
  const n = (await b.query(`SELECT count(*) FILTER (WHERE cpf_hmac=$1 AND criado_em>now()-interval '1 hour')::int AS cpf,
    count(*) FILTER (WHERE conversa_id=$2)::int AS conversa FROM codigos WHERE cpf_hmac=$1 OR conversa_id=$2`, [cpfHmac, c.id])).rows[0];
  if (n.cpf >= MAX_POR_CPF_HORA || n.conversa >= MAX_POR_CONVERSA) {
    await dizer(b, c.id, 'assistente', 'Já foram pedidos vários códigos em pouco tempo. Por segurança, espere uma hora para pedir outro ou escreva "atendente" para falar com uma pessoa.');
    return null;
  }
  const via = await canalDoCodigo(b);
  if (!via) { // antes de olhar o CPF: a resposta é a mesma para qualquer um
    await dizer(b, c.id, 'assistente', 'Não estou conseguindo enviar o código de confirmação agora. Escreva "atendente" para falar com uma pessoa.');
    return null;
  }
  const codigo = String(randomInt(1_000_000)).padStart(6, '0');
  await b.query('UPDATE codigos SET encerrado=true WHERE conversa_id=$1', [c.id]);
  const id = (await b.query(`INSERT INTO codigos (conversa_id, cpf_hmac, codigo_hash, expira_em)
    VALUES ($1,$2,$3, now()+make_interval(mins=>$4)) RETURNING id`, [c.id, cpfHmac, hmac('codigo', `${c.id}:${codigo}`), VALIDADE_MIN])).rows[0].id;
  await dizer(b, c.id, 'assistente', `Se esse CPF estiver no cadastro, o contato registrado recebe agora um código de 6 números por ${via.canal.nome}. Digite o código aqui. Ele vale por ${VALIDADE_MIN} minutos e nenhum atendente vai pedir esse número por telefone.`);

  return async () => {
    try {
      const a = achado === undefined ? await s.consulta.erp.associadoPorCpf(cpf) : achado;
      if (!a) return;
      const r = await s.banco.query(`UPDATE codigos SET associado_id=$2, associado_nome=$3, veiculos=$4 WHERE id=$1 AND NOT encerrado`,
        [id, a.id, a.nome, JSON.stringify(a.veiculos)]);
      if (!r.rowCount) return;
      await enviarCodigo(s, c.id, via, a, codigo);
      s.consulta.aquecer(a.id);
    } catch (e) {
      log.aviso('identificacao_erp_falhou', { conversa: c.id, erro: e });
      await s.banco.query('UPDATE codigos SET encerrado=true WHERE id=$1', [id]);
      await dizerTravando(s.banco, c.id, 'assistente', 'O sistema da associação não respondeu e não consegui enviar o código. Mande o CPF de novo em alguns minutos ou escreva "atendente" para falar com uma pessoa.');
    }
  };
}

/**
 * Vai direto, sem passar pela fila, para o código nunca ficar guardado em texto. Falha no envio não é contada
 * à pessoa: ela só acontece para CPF que existe, e avisar revelaria isso. Fica registrada para a equipe.
 */
async function enviarCodigo(s: Servicos, conversaId: string, { canal, dados }: { canal: Canal; dados: Dados | null }, a: Associado, codigo: string): Promise<void> {
  const contato = canal.contatoDoCadastro(a);
  const texto = `Seu código da associação é ${codigo}. Não passe este número para ninguém.`;
  const registrar = (estado: string, guardado: string, erro: string | null = null) => s.banco.query(
    'INSERT INTO entregas (conversa_id, canal, destino, texto, estado, tentativas, erro) VALUES ($1,$2,$3,$4,$5,1,$6)',
    [conversaId, canal.id, contato ? mascarar(contato) : 'sem contato', guardado, estado, erro]);
  if (!contato) { await registrar('falhou', '[código de identidade]', `Cadastro sem contato para ${canal.nome}.`); return; }
  if (!dados) { await registrar('simulada', texto); return; }
  for (let tentativa = 1; ; tentativa++) {
    try { await canal.enviar(dados, contato, texto); await registrar('enviada', '[código de identidade]'); return; }
    catch (e) {
      const f = e instanceof FalhaCanal ? e : new FalhaCanal('Falha interna ao enviar.');
      if (f.definitiva || tentativa === 3) {
        log.aviso('codigo_nao_enviado', { conversa: conversaId, canal: canal.id, motivo: f.message });
        await registrar('falhou', '[código de identidade]', f.message);
        return;
      }
      await new Promise((r) => setTimeout(r, 1000 * tentativa));
    }
  }
}
const mascarar = (c: string) => `(${c.slice(2, 4)}) *****-${c.slice(-4)}`;

/** Roda na mesma transação que gravou a mensagem, com a conversa travada. */
export async function verificarCodigo(b: Executor, c: Conversa, codigo: string): Promise<boolean> {
  const r = (await b.query('SELECT * FROM codigos WHERE conversa_id=$1 AND NOT encerrado AND expira_em>now() ORDER BY id DESC LIMIT 1 FOR UPDATE', [c.id])).rows[0];
  if (!r) return false;
  if (r.associado_id && iguais(r.codigo_hash, hmac('codigo', `${c.id}:${codigo}`))) {
    await b.query('UPDATE codigos SET encerrado=true WHERE id=$1', [r.id]);
    await identificar(b, c.id, { id: r.associado_id, nome: r.associado_nome, veiculos: r.veiculos }, 'codigo');
    return true;
  }
  const restam = MAX_TENTATIVAS - r.tentativas - 1;
  await b.query('UPDATE codigos SET tentativas=tentativas+1, encerrado=$2 WHERE id=$1', [r.id, restam <= 0]);
  await dizer(b, c.id, 'assistente', restam > 0
    ? `Esse código não confere. Você tem mais ${restam} ${restam === 1 ? 'tentativa' : 'tentativas'}. Se não recebeu o código, confira o CPF e mande de novo.`
    : 'Esse código não confere e as tentativas acabaram. Mande o CPF para receber outro código ou escreva "atendente".');
  return false;
}
