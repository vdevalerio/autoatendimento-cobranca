import { describe, expect, it } from 'vitest';
import { cpfValido, lerCpf } from '../server/dominio/cpf.ts';
import { diasEntre, somarMeses } from '../server/dominio/datas.ts';
import { formatar } from '../server/dominio/dinheiro.ts';
import { montarPlano, planosPossiveis, politicaVigente, type Plano } from '../server/dominio/parcelamento.ts';

describe('CPF', () => {
  it('valida dígitos verificadores', () => {
    expect(cpfValido('123.456.789-09')).toBe(true);
    expect(cpfValido('123.456.789-00')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
  });
  it('tira o CPF do texto e não confunde linha digitável', () => {
    const l = lerCpf('meu cpf é 123.456.789-09, quero o boleto');
    expect(l.cpfs).toEqual(['12345678909']);
    expect(l.textoSeguro).toBe('meu cpf é [CPF informado], quero o boleto');
    expect(lerCpf('34191790010104351004791020150008198760000018990').cpfs).toEqual([]);
  });
});

describe('política de parcelamento', () => {
  const p2026 = politicaVigente('2026-12-28');
  it('respeita a vigência', () => {
    expect(politicaVigente('2026-02-28').id).toBe('2025');
    expect(politicaVigente('2026-03-01').id).toBe('2026');
  });
  it('reproduz a conta da conversa D3', () => {
    const p = montarPlano(612_37, 4, '2026-12-28', p2026) as Plano;
    // 30% de 612,37 = 183,711: arredonda para cima para nunca ficar abaixo do piso de 30%.
    expect(p.entrada).toBe(183_72);
    expect(p.parcelas.slice(1).map((x) => x.valor)).toEqual([142_88, 142_88, 142_89]);
  });
  it('a soma das parcelas sempre fecha no total', () => {
    for (let total = 200_00; total < 3000_00; total += 1_37) {
      for (const p of planosPossiveis(total, '2026-12-28', p2026)) {
        expect(p.parcelas.reduce((s, x) => s + x.valor, 0)).toBe(total);
        expect(p.entrada).toBeGreaterThanOrEqual(total * 0.3);
        expect(Math.min(...p.parcelas.map((x) => x.valor))).toBeGreaterThanOrEqual(100_00);
      }
    }
  });
  it('recusa 6x, parcela pequena e entrada abaixo do mínimo', () => {
    expect(montarPlano(900_00, 6, '2026-12-28', p2026)).toHaveProperty('recusa');
    expect(montarPlano(190_00, 2, '2026-12-28', p2026)).toHaveProperty('recusa');
    expect(montarPlano(900_00, 4, '2026-12-28', p2026, 100_00)).toHaveProperty('recusa');
  });
});

it('datas e dinheiro', () => {
  expect(diasEntre('2026-11-18', '2026-12-28')).toBe(40);
  expect(somarMeses('2027-01-31', 1)).toBe('2027-02-28');
  expect(formatar(1234567_89)).toBe('R$ 1.234.567,89');
});
