import { describe, expect, it } from 'vitest';
import { buildCsv, formatBRLCents, formatDateTimeLocal } from '../domain/csv';

/** F4.2 — domínio do dashboard: CSV (BOM, ';', escape) e formatadores pt-BR. */
describe('DASHBOARD F4.2 — domínio puro (M13)', () => {
  it('buildCsv: BOM, cabeçalho, separador ; e escape de aspas', () => {
    const csv = buildCsv(
      ['A', 'B;C', 'D'],
      [
        { A: 1, 'B;C': 'tem;"aspas"', D: null },
        { A: 'linha\nquebrada', 'B;C': 'ok', D: 42 },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('A;"B;C";D');
    expect(lines[1]).toBe('1;"tem;""aspas""";');
    expect(lines[2]).toBe('"linha\nquebrada";ok;42');
  });

  it('formatDateTimeLocal no fuso da profissional; ISO bruto em fuso inválido', () => {
    const iso = '2026-12-12T14:30:00Z';
    expect(formatDateTimeLocal(iso, 'America/Sao_Paulo')).toBe('12/12/2026 11:30');
    expect(formatDateTimeLocal(iso, 'UTC')).toBe('12/12/2026 14:30');
    expect(formatDateTimeLocal(iso, 'Fuso/Inexistente')).toBe(iso);
    expect(formatDateTimeLocal('lixo', 'UTC')).toBe('—');
  });

  it('formatBRLCents em pt-BR', () => {
    expect(formatBRLCents(20000)).toBe('R$ 200,00');
    expect(formatBRLCents(123456789)).toBe('R$ 1.234.567,89');
  });
});
