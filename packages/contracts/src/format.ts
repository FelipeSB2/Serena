/** Formatação pt-BR — dinheiro SEMPRE em centavos (§8.3: nunca float). */

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

export function formatDateBR(isoDate: string): string {
  // Aceita 'YYYY-MM-DD' e ISO datetime completo ('2026-12-10T12:59:06.811Z').
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d.slice(0, 2)}/${m}/${y}`;
}

const WEEKDAYS_LONG = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

/** "Terça-feira, 16/12/2026 às 14:00" — como na referência visual. */
export function formatAppointmentBR(date: Date, time: string): string {
  const wd = WEEKDAYS_LONG[date.getDay()] ?? '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${dd}/${mm}/${date.getFullYear()} às ${time}`;
}

export function firstName(fullName: string): string {
  return fullName.split(/\s+/)[0] ?? fullName;
}

/** Grade do calendário mensal (Seg→Dom, como na referência) para o mês/ancho dado. */
export function monthGrid(year: number, monthIndex0: number): (number | null)[][] {
  const first = new Date(Date.UTC(year, monthIndex0, 1));
  // Segunda como primeiro dia da semana (referência: Seg Ter Qua Qui Sex Sáb Dom).
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const cells: (number | null)[] = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const WEEKDAY_LABELS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;

export const MONTH_LABELS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;
