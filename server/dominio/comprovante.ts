import { cpfValido, soDigitos } from './cpf.ts';
import type { Centavos } from './dinheiro.ts';
import { diasEntre, hojeBrasilia, somarDias } from './datas.ts';

/** O que o texto de um comprovante diz. Vem de um arquivo de fora: serve para comparar com o ERP, nunca para dar baixa. */
export interface Lido {
  tipo: 'comprovante' | 'boleto' | 'outro';
  /** Só dígitos: 47 da linha digitável ou 44 do código de barras, com os verificadores conferidos. */
  linha: string | null;
  valor: Centavos | null; pagoEm: string | null; autenticacao: string | null; agendado: boolean;
}

function modulo10(d: string): number {
  const soma = [...d].reverse().reduce((s, c, i) => { const x = Number(c) * (i % 2 ? 1 : 2); return s + (x > 9 ? x - 9 : x); }, 0);
  return (10 - (soma % 10)) % 10;
}
function modulo11(d: string): number {
  const r = 11 - ([...d].reverse().reduce((s, c, i) => s + Number(c) * (2 + (i % 8)), 0) % 11);
  return r === 0 || r > 9 ? 1 : r;
}

/** Valor e vencimento escritos no código do boleto (padrão Febraban). Null se algum dígito verificador não bate. */
export function abrirCodigo(digitos: string, hoje = hojeBrasilia()): { valor: Centavos; vencimento: string } | null {
  let barras = digitos;
  if (digitos.length === 47) {
    const c = [digitos.slice(0, 10), digitos.slice(10, 21), digitos.slice(21, 32)];
    if (c.some((x) => modulo10(x.slice(0, -1)) !== Number(x.at(-1)))) return null;
    barras = digitos.slice(0, 4) + digitos.slice(32) + c[0]!.slice(4, 9) + c[1]!.slice(0, 10) + c[2]!.slice(0, 10);
  }
  if (barras.length !== 44 || modulo11(barras.slice(0, 4) + barras.slice(5)) !== Number(barras[4])) return null;
  const fator = Number(barras.slice(5, 9));
  if (fator < 1000) return null;
  // o fator tem quatro dígitos e recomeçou em 1000 no dia 22/02/2025: vale a data mais perto de hoje
  const [vencimento] = [fator, fator + 9000].map((f) => somarDias('1997-10-07', f)).sort((a, b) => Math.abs(diasEntre(a, hoje)) - Math.abs(diasEntre(b, hoje)));
  if (Math.abs(diasEntre(vencimento!, hoje)) > 1100) return null;
  return { valor: Number(barras.slice(9, 19)), vencimento: vencimento! };
}

/** A foto quebra a linha digitável em duas ou três, às vezes com o rótulo no meio. Quem decide são os verificadores. */
function acharLinha(linhas: string[], hoje: string): string | null {
  const nums = linhas.map(soDigitos);
  for (let i = 0; i < nums.length; i++) {
    for (let n = 1; n <= 3; n++) {
      const d = nums.slice(i, i + n).join('');
      for (let k = 0; k + 47 <= d.length; k++) if (abrirCodigo(d.slice(k, k + 47), hoje)) return d.slice(k, k + 47);
      if (d.length === 44 && abrirCodigo(d, hoje)) return d;
    }
  }
  return null;
}

/** O OCR perde espaços e acentos: a busca é feita sem os dois. */
export const colar = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');
const VALOR = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{1,7}),(\d{2})(?!\d)/g;
const DATA = /(?<!\d)(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})(?!\d)/g;
const centavos = (m: RegExpMatchArray): Centavos => Number(m[1]!.replaceAll('.', '')) * 100 + Number(m[2]);
function dia(m: RegExpMatchArray): string | null {
  const iso = `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`, t = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(iso) ? iso : null;
}

/** Cada achado com o rótulo que o explica: o que vem antes na linha ou, sem nada antes, a linha de cima. */
function comRotulo<T>(linhas: string[], re: RegExp, ler: (m: RegExpMatchArray) => T | null): { rotulo: string; valor: T }[] {
  return linhas.flatMap((l, i) => [...l.matchAll(re)].flatMap((m) => {
    const valor = ler(m), antes = colar(l.slice(0, m.index)).replace(/[^a-z]|r\$$/g, '');
    return valor === null ? [] : [{ rotulo: antes.length > 2 ? antes : `${colar(linhas[i - 1] ?? '')}${antes}`, valor }];
  }));
}
/** O primeiro com o melhor rótulo. Sem rótulo bom, só vale se todos disserem a mesma coisa. */
function escolher<T>(achados: { rotulo: string; valor: T }[], bons: RegExp[], ruins: RegExp): T | null {
  const uteis = achados.filter((a) => !ruins.test(a.rotulo));
  for (const re of bons) { const a = uteis.find((x) => re.test(x.rotulo)); if (a) return a.valor; }
  return new Set(uteis.map((a) => a.valor)).size === 1 ? uteis[0]!.valor : null;
}

export function lerComprovante(texto: string, hoje = hojeBrasilia()): Lido {
  const linhas = texto.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 300), tudo = colar(texto);
  const linha = acharLinha(linhas, hoje);
  const valores = comRotulo(linhas, VALOR, centavos), datas = comRotulo(linhas, DATA, dia);
  const agendado = /agendad|agendamento|pagamentoprevisto/.test(tudo) && !/naoeagendamento/.test(tudo);
  // "autenticação mecânica" também está impressa no próprio boleto
  const prova = /comprovante|pagamento(efetuado|realizado|confirmado|concluido)|boletopago|valorpago|pagoem|idda(transacao|operacao)|autenticacao(?!mecanica)/.test(tudo);
  const papel = /fichadecompensacao|recibodopagador|nossonumero|localdepagamento/.test(tudo) && !/comprovante|pagamento(efetuado|realizado)|valorpago/.test(tudo);
  const valor = escolher(valores, [/valor(total)?(pago|cobrado|dopagamento|debitado)|totalpago/, /pago|total/, /valor/], /juros|multa|desconto|saldo|tarifa|original|nominal|documento/);
  return {
    tipo: papel ? 'boleto' : prova || agendado ? 'comprovante' : 'outro', linha, agendado,
    // valores diferentes sem rótulo claro: o do código decide, se também estiver escrito
    valor: valor ?? (linha && valores.some((v) => v.valor === abrirCodigo(linha, hoje)!.valor) ? abrirCodigo(linha, hoje)!.valor : null),
    pagoEm: escolher(datas, [/pagamento|pagoem|pagoa|debito|efetuad|realizad|transacao|operacao/, /data|as$/], /vencimento|vence|validade|emissao|documento/),
    autenticacao: acharAutenticacao(linhas),
  };
}

function acharAutenticacao(linhas: string[]): string | null {
  for (const [i, l] of linhas.entries()) {
    const m = /autentica[cç][aã]o|protocolo|id\s*da\s*(transa[cç][aã]o|opera[cç][aã]o)|nsu/i.exec(l);
    if (!m) continue;
    for (const onde of [l.slice(m.index + m[0].length), linhas[i + 1] ?? '']) {
      const codigo = onde.split(/\s+/).find((p) => /^[A-Za-z0-9.-]{8,80}$/.test(p) && /\d/.test(p) && !/^\d{2}[.-]\d{2}[.-]\d{2,4}$/.test(p));
      if (codigo) return codigo.replace(/[.-]/g, '').toUpperCase();
    }
  }
  return null;
}

/** Só o que ajuda a achar valor e data. Nome, conta, banco e qualquer palavra fora daqui saem antes de ir para fora. */
const PALAVRAS = new Set(`comprovante recibo pagamento pagamentos pago paga pagar titulo titulos boleto boletos valor valores total cobrado debitado debito data hora horario vencimento vence
  documento original nominal desconto juros multa encargos tarifa saldo agendado agendamento agendada efetuado realizado confirmado concluido previsto autenticacao mecanica protocolo transacao operacao
  codigo barras linha digitavel beneficiario pagador favorecido cpf cnpj conta agencia banco de do da dos das em e as para com o a no na r emissao validade ficha compensacao tipo id via
  janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro jan fev mar abr mai jun jul ago set out nov dez`.split(/\s+/));
export function mascarar(texto: string): string {
  return texto.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 80).map((l) => l.split(/\s+/).map((p) => {
    const limpa = p.replace(/^[("']+|[)"',;:]+$/g, ''), d = soDigitos(limpa);
    if (/^(R\$)?(\d{1,3}(\.\d{3})+|\d{1,7}),\d{2}$/.test(limpa) || /^R\$$/.test(limpa)) return limpa;
    if (/^\d{2}[/.-]\d{2}[/.-](\d{4}|\d{2})$/.test(limpa) || /^\d{2}:\d{2}(:\d{2})?$/.test(limpa)) return limpa;
    if (/^\d{5}\.\d{5,6}$/.test(limpa) && !cpfValido(d)) return limpa;
    return PALAVRAS.has(colar(limpa).replace(/[^a-z]/g, '')) && !d ? limpa : '#';
  }).join(' ').replace(/#( #)+/g, '#')).join('\n').slice(0, 4000);
}

/** A resposta do modelo só vale se o que ele devolveu está escrito no texto lido. */
export function conferirResposta(args: unknown, texto: string): { valor: Centavos | null; pagoEm: string | null } {
  const a = (args ?? {}) as { valor_pago?: unknown; data_pagamento?: unknown };
  const pedido = (x: unknown) => (typeof x === 'string' ? x : '');
  const v = [...pedido(a.valor_pago).matchAll(VALOR)][0], d = [...pedido(a.data_pagamento).matchAll(DATA)][0];
  const valor = v ? centavos(v) : null, data = d ? dia(d) : null;
  return { valor: valor !== null && [...texto.matchAll(VALOR)].some((m) => centavos(m) === valor) ? valor : null,
    pagoEm: data && [...texto.matchAll(DATA)].some((m) => dia(m) === data) ? data : null };
}

/**
 * A leitura local não bastou e a imagem pode resolver? Papel legível que só não tem código de boleto (um Pix, por
 * exemplo) não sai do servidor, e foto que não parece pagamento também não.
 */
export function valeMandarImagem(l: Lido, texto: string, legenda: string): boolean {
  const t = colar(texto);
  if (l.tipo === 'boleto') return false;
  if (l.tipo === 'outro') return /comprovante|\b(paguei|pago|pagamento)\b/i.test(legenda) || /comprovant|pagament|autentic|r\$\d/.test(t);
  if (l.valor === null || !l.pagoEm) return true;
  return !l.linha && (/linhadig|digitavel|codigodebarra|boleto/.test(t) || texto.split('\n').some((x) => soDigitos(x).length >= 20));
}

/** Aqui não há texto para conferir contra: o código do boleto passa pelos verificadores, e o resto só vale no formato certo. Quem decide é a comparação com o ERP. */
export function conferirImagem(args: unknown, hoje = hojeBrasilia()): Lido {
  const a = (args ?? {}) as Record<string, unknown>, t = (k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : '');
  const v = [...t('valor_pago').matchAll(VALOR)][0], d = [...t('data_pagamento').matchAll(DATA)][0];
  const linha = soDigitos(t('linha_digitavel')), aut = t('autenticacao').replace(/[\s.-]/g, '').toUpperCase();
  return { tipo: a.tipo === 'comprovante' || a.tipo === 'boleto' ? a.tipo : 'outro', linha: abrirCodigo(linha, hoje) ? linha : null, valor: v ? centavos(v) : null, pagoEm: d ? dia(d) : null,
    autenticacao: /^[A-Z0-9]{8,80}$/.test(aut) && /\d/.test(aut) ? aut : null, agendado: a.agendado === true };
}

/** A legenda só acompanha o arquivo ("segue o comprovante", "paguei hoje")? Então não há outro pedido para responder. */
export function soComprovante(t: string): boolean {
  const s = t.replace(/^\[Anexo enviado: [^\]]*\]\s*/u, '').trim();
  if (!s) return true;
  if (s.length > 90 || s.includes('?')) return false;
  const c = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /comprovante|\b(paguei|pago|pagamento|segue|ta ai|esta ai|aqui)\b/.test(c)
    && !/\b(quanto|parcel\w*|acordo|segunda via|2a? via|outr[oa]s?|atendente|desconto|cancel\w*|devo|debitos?|bat[ei]\w*|roub\w*|acidente|nao reconheco)\b/.test(c);
}

/** Feriado não entra na conta: na dúvida, o prazo acaba antes e uma pessoa olha. */
export function diasUteisEntre(de: string, ate: string): number {
  let n = 0;
  for (let d = de; d < ate && n < 400; ) { d = somarDias(d, 1); const s = new Date(`${d}T00:00:00Z`).getUTCDay(); if (s && s < 6) n++; }
  return n;
}
