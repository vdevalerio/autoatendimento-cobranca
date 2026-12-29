/**
 * O que o sistema responde sozinho sobre as regras da associação. São os mesmos fatos de conhecimento/publicado.md
 * (um teste confere os números), em texto fixo: servem às regras e ao modelo local, que só escolhe qual mostrar.
 */
export const PUBLICADO = {
  encargos: 'Depois do vencimento, a mensalidade tem multa de 2% sobre o valor original, cobrada uma única vez, e juros de 1% ao mês, calculados por dia de atraso. Se quiser ver o valor atualizado, escreva "quanto devo".',
  parcelamento: 'As mensalidades em atraso podem ser parceladas em até 4x, contando a entrada. A entrada mínima é de 30% do valor atualizado e cada parcela precisa ter pelo menos R$ 100,00. Só pode haver um acordo por vez, e atrasar uma parcela cancela o acordo. Para ver uma simulação, escreva "quero parcelar".',
  regra_antiga: 'O parcelamento em 6x sem entrada era a regra antiga e não vale mais. Se você viu isso no site, o texto está desatualizado, e peço desculpas pela confusão. Hoje dá para parcelar em até 4x, contando a entrada, que é de no mínimo 30% do valor atualizado. Cada parcela precisa ter pelo menos R$ 100,00.',
  cobertura: 'Atraso de mais de 30 dias suspende a cobertura do veículo. Ela volta 24 horas depois da confirmação do pagamento.',
  prazo_banco: 'O banco leva até 2 dias úteis para confirmar um pagamento, e o boleto sai sozinho depois disso. Se passar de 3 dias úteis, escreva "atendente" e tenha o comprovante em mãos.',
  desligamento: 'Atraso de mais de 90 dias leva ao desligamento da associação, e os débitos continuam sendo cobrados. Para ver o que está em aberto, escreva "quanto devo".',
} as const;
export type Tema = keyof typeof PUBLICADO;

export const SO_MENSALIDADES = 'Aqui eu só trato das mensalidades: 2ª via, valor em aberto, parcelamento e pagamentos. Se for outro assunto da associação, escreva "atendente" que eu chamo uma pessoa.';
export const SEM_DESCONTO = 'Não posso conceder nem confirmar desconto por aqui.';
