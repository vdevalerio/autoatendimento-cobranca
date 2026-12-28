import { randomInt } from 'node:crypto';
import type { Executor } from '../banco.ts';
import { hmac, iguais } from '../segredos.ts';
import { log } from '../log.ts';
import { type Conversa, dizer, dizerTravando, type Servicos } from './conversa.ts';

const VALIDADE_MIN = 5, MAX_TENTATIVAS = 5, MAX_POR_CPF_HORA = 3, MAX_POR_CONVERSA = 5;

export async function codigoAtivo(b: Executor, conversaId: string): Promise<boolean> {
  return !!(await b.query('SELECT 1 FROM codigos WHERE conversa_id=$1 AND NOT encerrado AND expira_em>now()', [conversaId])).rowCount;
}

/**
 * Responde igual para CPF que existe e que não existe, e responde antes de consultar o ERP: nem o texto
 * nem o tempo de resposta revelam quem é associado. Devolve o trabalho a fazer depois do COMMIT.
 */
export async function pedirCodigo(b: Executor, s: Servicos, c: Conversa, cpf: string): Promise<(() => Promise<void>) | null> {
  const cpfHmac = hmac('cpf', cpf);
  await b.query('SELECT pg_advisory_xact_lock(hashtext($1))', [cpfHmac]); // dois pedidos juntos não furam o limite
  const n = (await b.query(`SELECT count(*) FILTER (WHERE cpf_hmac=$1 AND criado_em>now()-interval '1 hour')::int AS cpf,
    count(*) FILTER (WHERE conversa_id=$2)::int AS conversa FROM codigos WHERE cpf_hmac=$1 OR conversa_id=$2`, [cpfHmac, c.id])).rows[0];
  if (n.cpf >= MAX_POR_CPF_HORA || n.conversa >= MAX_POR_CONVERSA) {
    await dizer(b, c.id, 'assistente', 'Já foram pedidos vários códigos em pouco tempo. Por segurança, espere uma hora para pedir outro ou escreva "atendente" para falar com uma pessoa.');
    return null;
  }
  const codigo = String(randomInt(1_000_000)).padStart(6, '0');
  await b.query('UPDATE codigos SET encerrado=true WHERE conversa_id=$1', [c.id]);
  const id = (await b.query(`INSERT INTO codigos (conversa_id, cpf_hmac, codigo_hash, expira_em)
    VALUES ($1,$2,$3, now()+make_interval(mins=>$4)) RETURNING id`, [c.id, cpfHmac, hmac('codigo', `${c.id}:${codigo}`), VALIDADE_MIN])).rows[0].id;
  await dizer(b, c.id, 'assistente', `Se esse CPF estiver no cadastro, o celular registrado recebe agora um código de 6 números por SMS. Digite o código aqui. Ele vale por ${VALIDADE_MIN} minutos e nenhum atendente vai pedir esse número por telefone.`);

  return async () => {
    try {
      const a = await s.consulta.erp.associadoPorCpf(cpf);
      if (!a) return;
      const r = await s.banco.query(`UPDATE codigos SET associado_id=$2, associado_nome=$3, veiculos=$4 WHERE id=$1 AND NOT encerrado`,
        [id, a.id, a.nome, JSON.stringify(a.veiculos)]);
      if (!r.rowCount) return;
      // Ponto de troca para um provedor de SMS de verdade.
      await s.banco.query('INSERT INTO sms_simulados (conversa_id, destino, texto) VALUES ($1,$2,$3)',
        [c.id, `(${a.telefone.slice(0, 2)}) *****-${a.telefone.slice(-4)}`, `Seu código da associação é ${codigo}. Não passe este número para ninguém.`]);
      s.consulta.aquecer(a.id);
    } catch (e) {
      log.aviso('identificacao_erp_falhou', { conversa: c.id, erro: e });
      await s.banco.query('UPDATE codigos SET encerrado=true WHERE id=$1', [id]);
      await dizerTravando(s.banco, c.id, 'assistente', 'O sistema da associação não respondeu e não consegui enviar o código. Mande o CPF de novo em alguns minutos ou escreva "atendente" para falar com uma pessoa.');
    }
  };
}

/** Roda na mesma transação que gravou a mensagem, com a conversa travada. */
export async function verificarCodigo(b: Executor, c: Conversa, codigo: string): Promise<boolean> {
  const r = (await b.query('SELECT * FROM codigos WHERE conversa_id=$1 AND NOT encerrado AND expira_em>now() ORDER BY id DESC LIMIT 1 FOR UPDATE', [c.id])).rows[0];
  if (!r) return false;
  if (r.associado_id && iguais(r.codigo_hash, hmac('codigo', `${c.id}:${codigo}`))) {
    await b.query('UPDATE codigos SET encerrado=true WHERE id=$1', [r.id]);
    await b.query('UPDATE conversas SET associado_id=$2, associado_nome=$3, veiculos=$4, identificado_em=now() WHERE id=$1',
      [c.id, r.associado_id, r.associado_nome, JSON.stringify(r.veiculos)]);
    await dizer(b, c.id, 'assistente', `Obrigado, ${String(r.associado_nome).split(' ')[0]}. Identidade confirmada.`);
    return true;
  }
  const restam = MAX_TENTATIVAS - r.tentativas - 1;
  await b.query('UPDATE codigos SET tentativas=tentativas+1, encerrado=$2 WHERE id=$1', [r.id, restam <= 0]);
  await dizer(b, c.id, 'assistente', restam > 0
    ? `Esse código não confere. Você tem mais ${restam} ${restam === 1 ? 'tentativa' : 'tentativas'}. Se não recebeu o SMS, confira o CPF e mande de novo.`
    : 'Esse código não confere e as tentativas acabaram. Mande o CPF para receber outro código ou escreva "atendente".');
  return false;
}
