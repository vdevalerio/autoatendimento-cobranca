import { competenciaBr, dataBr } from '../dominio/datas.ts';
import { type Centavos, formatar } from '../dominio/dinheiro.ts';
import type { Parcela } from '../dominio/parcelamento.ts';

/** Conteúdo estruturado, montado por código. O site desenha; `emTexto` é o resumo que o modelo lê; `paraCanal` é o que vai para quem só recebe texto. */
export type Cartao =
  | { tipo: 'debitos'; itens: { competencia: string; veiculo: string; vencimento: string; diasAtraso: number;
      original: Centavos; multa: Centavos | null; juros: Centavos | null; total: Centavos | null }[]; total: Centavos | null }
  | { tipo: 'boleto'; competencia: string; veiculo: string; vencimento: string; valor: Centavos | null; linhaDigitavel: string; urlPdf: string; arquivo?: string }
  | { tipo: 'opcoes_parcelamento'; total: Centavos; opcoes: { vezes: number; entrada: Centavos; parcela: Centavos }[] }
  | { tipo: 'proposta'; propostaId: string; total: Centavos; parcelas: Parcela[]; meses: string[]; expiraEm: string }
  | { tipo: 'pagamentos'; itens: { data: string; valor: Centavos }[]; emAberto: string[] };

export function emTexto(c: Cartao): string {
  switch (c.tipo) {
    case 'debitos':
      return c.itens.map((i) => `${competenciaBr(i.competencia)} (${i.veiculo}), venceu/vence ${dataBr(i.vencimento)}: ` +
        (i.total === null ? `${formatar(i.original)} sem encargos` : formatar(i.total))).join('; ') +
        (c.total === null ? '' : `. Total ${formatar(c.total)}`);
    case 'boleto':
      return `2ª via de ${competenciaBr(c.competencia)} (${c.veiculo}), vencimento ${dataBr(c.vencimento)}` +
        (c.valor === null ? '' : `, ${formatar(c.valor)}`);
    case 'opcoes_parcelamento':
      return `Total ${formatar(c.total)}. ` + c.opcoes.map((o) => `${o.vezes}x: entrada ${formatar(o.entrada)} + ${o.vezes - 1} de ${formatar(o.parcela)}`).join('; ');
    case 'proposta':
      return `Proposta: total ${formatar(c.total)}; ` + c.parcelas.map((p) => `${p.entrada ? 'entrada' : `parcela ${p.numero}`} ${formatar(p.valor)} em ${dataBr(p.vencimento)}`).join('; ');
    case 'pagamentos':
      return `Pagamentos confirmados: ${c.itens.map((i) => `${dataBr(i.data)} ${formatar(i.valor)}`).join('; ') || 'nenhum'}. Ainda em aberto: ${c.emAberto.join(', ') || 'nada'}`;
  }
}

/** O PDF que acompanha o cartão, para o canal que envia arquivo. */
export const arquivoDoCartao = (c?: Cartao): { chave: string; nome: string } | null =>
  (c?.tipo === 'boleto' && c.arquivo ? { chave: c.arquivo, nome: `boleto-${c.competencia}.pdf` } : null);

/** Para mensageria: além do resumo, leva o que no site seria botão ou link. `/api/...` só abre no site, então não vai. */
export function paraCanal(c: Cartao): string {
  switch (c.tipo) {
    case 'debitos':
      return c.itens.map((i) => `• ${competenciaBr(i.competencia)} (${i.veiculo}), ${i.diasAtraso > 0 ? 'venceu' : 'vence'} em ${dataBr(i.vencimento)}: ` +
        (i.total === null ? `${formatar(i.original)} sem encargos` : formatar(i.total))).join('\n') + (c.total === null ? '' : `\nTotal: ${formatar(c.total)}`);
    case 'boleto': return `${emTexto(c)}\nLinha digitável: ${c.linhaDigitavel}${c.arquivo ? '' : `\nPDF: ${c.urlPdf}`}`;
    case 'opcoes_parcelamento':
      return `Total: ${formatar(c.total)}\n` + c.opcoes.map((o) => `• ${o.vezes}x: entrada de ${formatar(o.entrada)} + ${o.vezes - 1} de ${formatar(o.parcela)}`).join('\n');
    case 'proposta':
      return `Total: ${formatar(c.total)}\n` + c.parcelas.map((p) => `• ${p.entrada ? 'Entrada' : `Parcela ${p.numero}`}: ${formatar(p.valor)} em ${dataBr(p.vencimento)}`).join('\n') +
        '\nPara fechar o acordo, responda CONFIRMO.';
    case 'pagamentos': return emTexto(c);
  }
}
