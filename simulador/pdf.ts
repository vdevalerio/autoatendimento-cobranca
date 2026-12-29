/** Escreve um PDF de uma página com as fontes que todo leitor já tem. Basta para um boleto e evita uma dependência. */
const LARGURAS: Record<string, number> = { '.': 278, ',': 278, ' ': 278, '/': 278, R: 722 }; // Helvetica; os algarismos e o $ têm 556
const n = (x: number) => String(Math.round(x * 100) / 100);
const escapar = (t: string) => t.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

export class Folha {
  private partes: string[] = [];
  /** `y` conta de cima para baixo, em pontos, numa folha A4 (595 x 842). `direita`: `x` é o fim do texto; só para números. */
  texto(x: number, y: number, t: string, o: { tam?: number; negrito?: boolean; cor?: string; direita?: boolean; giro?: number } = {}): this {
    const { tam = 9, negrito, cor = '0 0 0', direita, giro = 0 } = o;
    const ini = direita ? x - [...t].reduce((s, c) => s + (LARGURAS[c] ?? 556), 0) * tam / 1000 : x, [c, s] = [Math.cos(giro), Math.sin(giro)];
    this.partes.push(`BT ${cor} rg /${negrito ? 'F2' : 'F1'} ${n(tam)} Tf ${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${n(ini)} ${n(842 - y)} Tm (${escapar(t)}) Tj ET`);
    return this;
  }
  ret(x: number, y: number, larg: number, alt: number, cor = '0 0 0'): this { this.partes.push(`${cor} rg ${n(x)} ${n(842 - y - alt)} ${n(larg)} ${n(alt)} re f`); return this; }
  linha(x1: number, y1: number, x2: number, y2: number, tracejada = false): this {
    this.partes.push(`q 0.6 w ${tracejada ? '[3 3] 0 d ' : ''}${n(x1)} ${n(842 - y1)} m ${n(x2)} ${n(842 - y2)} l S Q`); return this;
  }

  pdf(titulo: string): Buffer {
    const corpo = this.partes.join('\n');
    const fonte = (nome: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${nome} /Encoding /WinAnsiEncoding >>`;
    const objetos = ['<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) /ViewerPreferences << /DisplayDocTitle true >> >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${corpo.length} >>\nstream\n${corpo}\nendstream`, fonte('Helvetica'), fonte('Helvetica-Bold'), `<< /Title (${escapar(titulo)}) >>`];
    // tudo em latin1: um caractere é um byte, e as posições abaixo saem certas
    let s = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const pos = objetos.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
    const xref = s.length;
    s += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
    s += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(s, 'latin1');
  }
}
