/**
 * dashboard (M13, F4.2) — domínio puro: serialização CSV determinística para
 * as exportações (BOM + separador ';' — abre direto no Excel pt-BR).
 */

/** Escapa um valor para CSV (';' como separador): aspas duplicadas se preciso. */
function escapeCell(value: string): string {
  return /[";\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Serializa linhas (array de objetos ordenados por `columns`). */
export function buildCsv(
  columns: readonly string[],
  rows: ReadonlyArray<Readonly<Record<string, string | number | null>>>,
): string {
  const lines = [columns.map(escapeCell).join(';')];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCell(String(row[c] ?? ''))).join(';'));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** 'DD/MM/YYYY HH:MM' no fuso dado (degrada para ISO bruto em fuso inválido). */
export function formatDateTimeLocal(iso: string | Date, timeZone: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  const raw = typeof iso === 'string' ? iso : d.toISOString();
  try {
    // pt-BR em Node emite 'DD/MM/YYYY, HH:MM' — normalizamos para 'DD/MM/YYYY HH:MM'.
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(d)
      .replace(', ', ' ');
  } catch {
    return raw;
  }
}

/** 'R$ 1.234,56' (pt-BR) a partir de centavos. NBSP vira espaço comum (CSV limpo). */
export function formatBRLCents(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\u00a0/g, ' ');
}
