import { expect, test } from 'vitest';
import { conferir, prometeuAtendente } from '../server/agente/guarda.ts';
import { SISTEMA } from '../server/agente/prompt.ts';
import { limpar } from '../server/log.ts';

test('barra número, link e promessa sem origem no sistema', () => {
  for (const t of ['Você deve R$ 350,00.', 'São 200 reais.', 'Consigo 15% de desconto.', 'Pague em https://x.test', 'Ligue 0800 123 4567', 'Dei baixa no boleto.',
    'O desconto foi aprovado.', 'Seu acordo está fechado.', 'Você está coberto.', 'Vou usar consultar_debitos']) expect(conferir(t, []), t).not.toEqual([]);
});
test('não barra as regras publicadas nem negações', () => {
  for (const t of ['A entrada mínima é de 30% e a parcela mínima, R$ 100,00.', 'A multa é de 2% e os juros, 1% ao mês.', 'O comprovante não dá baixa no boleto.',
    'Não posso confirmar que o desconto foi aprovado.', 'Venceu em 05/12/2026.', 'Comunique em até 48 horas.']) expect(conferir(t, []), t).toEqual([]);
  expect(conferir('O total é R$ 612,37.', ['Total R$ 612,37'])).toEqual([]);
});
test('percebe promessa de transferência sem ferramenta', () => {
  expect(prometeuAtendente('Vou passar você para um atendente.')).toBe(true);
  expect(prometeuAtendente('Se quiser, posso passar para um atendente.')).toBe(false);
});
test('comunicado interno e regra antiga não estão no prompt como oferta', () => {
  expect(SISTEMA).not.toMatch(/15\s?%|comunicado/i);
});
test('log não deixa passar chave nem CPF', () => {
  expect(limpar('erro sk-abc123456789 cpf 123.456.789-09')).toBe('erro [segredo] cpf [cpf]');
});
