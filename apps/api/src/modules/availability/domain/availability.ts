/**
 * availability (M08) — domínio PURO: regras semanais, time-off, bloqueios,
 * settings e o gerador de horários. Zero I/O; `Clock` entra por parâmetro via
 * `now` (determinístico e testável). Os intervalos ocupados chegam por
 * parâmetro (fornecidos por scheduling) — sem dependência cíclica.
 * D-01: a duração vem do pacote (snapshot); a disponibilidade define apenas a
 * grade (passo + intervalo entre sessões).
 */
import { ValidationError } from '../../shared-kernel/public-api';

export interface WeeklyRule {
  id: string;
  weekday: number; // 0=domingo … 6=sábado (convenção Date#getDay)
  startMinute: number; // minuto local do dia (0–1439)
  endMinute: number; // exclusivo (1–1440)
}

export interface TimeOff {
  id: string;
  startsOn: string; // 'YYYY-MM-DD' (data local da profissional)
  endsOn: string;
  reason: string;
}

export interface Block {
  id: string;
  startsAt: Date; // instante UTC exato
  endsAt: Date;
  reason: string;
}

export interface AvailabilitySettings {
  slotStepMin: number;
  interSessionGapMin: number;
  minLeadHours: number;
  maxLeadDays: number;
}

export const DEFAULT_AVAILABILITY_SETTINGS: AvailabilitySettings = {
  slotStepMin: 30,
  interSessionGapMin: 15,
  minLeadHours: 24,
  maxLeadDays: 60,
};

export const SETTINGS_BOUNDS = {
  slotStepMin: { min: 5, max: 120 },
  interSessionGapMin: { min: 0, max: 120 },
  minLeadHours: { min: 0, max: 720 },
  maxLeadDays: { min: 1, max: 365 },
} as const;

/** Valida e normaliza settings parciais contra os limites do banco (0017). */
export function resolveSettings(
  input: Partial<AvailabilitySettings> | null | undefined,
): AvailabilitySettings {
  const merged = { ...DEFAULT_AVAILABILITY_SETTINGS, ...(input ?? {}) };
  for (const key of Object.keys(SETTINGS_BOUNDS) as Array<keyof AvailabilitySettings>) {
    const { min, max } = SETTINGS_BOUNDS[key];
    const v = merged[key];
    if (!Number.isInteger(v) || v < min || v > max) {
      throw new ValidationError(
        'INVALID_SETTINGS',
        `${key} deve ser um inteiro entre ${min} e ${max}.`,
      );
    }
  }
  return merged;
}

/**
 * Valida o conjunto completo de regras (PUT substitui tudo, atomicamente):
 * janela válida (fim > início) e SEM sobreposição no mesmo dia (encostar ok).
 */
export function validateWeeklyRules(rules: readonly Omit<WeeklyRule, 'id'>[]): void {
  const byDay = new Map<number, Array<{ start: number; end: number }>>();
  for (const r of rules) {
    if (!Number.isInteger(r.weekday) || r.weekday < 0 || r.weekday > 6) {
      throw new ValidationError('INVALID_RULE', 'Dia da semana inválido (0–6).');
    }
    if (
      !Number.isInteger(r.startMinute) ||
      !Number.isInteger(r.endMinute) ||
      r.startMinute < 0 ||
      r.startMinute >= 1440 ||
      r.endMinute <= 0 ||
      r.endMinute > 1440
    ) {
      throw new ValidationError('INVALID_RULE', 'Minutos fora do dia (0–1440).');
    }
    if (r.endMinute <= r.startMinute) {
      throw new ValidationError('INVALID_RULE', 'O fim da janela deve ser depois do início.');
    }
    const list = byDay.get(r.weekday) ?? [];
    for (const other of list) {
      const overlaps = r.startMinute < other.end && other.start < r.endMinute;
      if (overlaps) {
        throw new ValidationError('RULES_OVERLAP', 'Janelas do mesmo dia não podem se sobrepor.');
      }
    }
    list.push({ start: r.startMinute, end: r.endMinute });
    byDay.set(r.weekday, list);
  }
}

// ---------------------------------------------------------------------------
// Fuso horário (D-14): minutos locais ⇄ instantes UTC via Intl — sem libs.
// ---------------------------------------------------------------------------

function offsetMsAt(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return asUtc - instant.getTime();
}

/**
 * Data/hora locais (parede) do fuso → instante UTC. Trata a fronteira de DST
 * com uma segunda passada (horário de parede inexistente resolve pelo offset
 * anterior — comportamento padrão de `Intl`).
 */
export function zonedWallTimeToUtc(
  year: number,
  month: number, // 1–12
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const o1 = offsetMsAt(new Date(guess), timeZone);
  let utc = guess - o1;
  const o2 = offsetMsAt(new Date(utc), timeZone);
  if (o2 !== o1) utc = guess - o2; // fronteira de DST: reancora
  return new Date(utc);
}

/** Componentes de data local (ano, mês 1–12, dia, dia da semana) no fuso. */
export function zonedDateParts(
  instant: Date,
  timeZone: string,
): { year: number; month: number; day: number; weekday: number } {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const parts = dtf.formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekdays: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: weekdays[get('weekday')] ?? -1,
  };
}

/** 'HH:MM' a partir de minutos do dia. */
export function minutesToHHMM(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Intervalos (UTC) — sobreposição canônica [start, end)
// ---------------------------------------------------------------------------

export interface Interval {
  start: Date;
  end: Date;
}

export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

function localDateStringInRange(localDate: string, t: TimeOff): boolean {
  return localDate >= t.startsOn && localDate <= t.endsOn;
}

export type SlotUnavailabilityReason =
  'FREE' | 'PAST' | 'MIN_LEAD' | 'MAX_LEAD' | 'TIME_OFF' | 'BLOCKED' | 'BUSY';

export interface SlotCandidate {
  /** 'HH:MM' local da profissional. */
  time: string;
  start: Date;
  end: Date; // start + durationMin
  blockedEnd: Date; // end + gap (o intervalo indisponível no calendário)
  available: boolean;
  reason: SlotUnavailabilityReason;
}

export interface GenerateSlotsInput {
  /** Data local 'YYYY-MM-DD' cuja grade se quer gerar. */
  date: string;
  timeZone: string;
  durationMin: number;
  gapMin: number;
  rules: readonly WeeklyRule[];
  timeOff: readonly TimeOff[];
  blocks: readonly Block[];
  busy: readonly Interval[]; // agendamentos existentes (blocked_range) — via parâmetro
  settings: AvailabilitySettings;
  now: Date;
}

/**
 * Gera a grade do dia: candidatas em cada janela da regra do dia da semana,
 * com passo `slotStepMin`; uma candidata é válida quando DURAÇÃO + GAP cabem
 * na janela (D-01), não colide com time-off/bloqueios/agendamentos e respeita
 * antecedência mín./máx. Todas as candidatas são devolvidas com a causa — a
 * UI mostra as inválidas esmaecidas (contrato `TimeSlot { time, available }`).
 */
export function generateSlots(input: GenerateSlotsInput): SlotCandidate[] {
  const { date, timeZone, durationMin, gapMin, rules, timeOff, blocks, busy, settings, now } =
    input;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) {
    throw new ValidationError('INVALID_DATE', 'Data deve estar no formato YYYY-MM-DD.');
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);

  // Dia da semana da data local pedida (âncora ao meio-dia local do próprio fuso).
  const anchor = zonedWallTimeToUtc(year, month, day, 12, 0, timeZone);
  const weekday = zonedDateParts(anchor, timeZone).weekday;
  const dayRules = rules
    .filter((r) => r.weekday === weekday)
    .sort((a, b) => a.startMinute - b.startMinute);
  if (dayRules.length === 0) return [];

  const inTimeOff = timeOff.some((t) => localDateStringInRange(date, t));
  const slots: SlotCandidate[] = [];
  const minLeadMs = settings.minLeadHours * 3_600_000;
  const maxLeadMs = settings.maxLeadDays * 86_400_000;

  for (const rule of dayRules) {
    for (
      let startMinute = rule.startMinute;
      startMinute + durationMin + gapMin <= rule.endMinute;
      startMinute += settings.slotStepMin
    ) {
      const start = zonedWallTimeToUtc(
        year,
        month,
        day,
        Math.floor(startMinute / 60),
        startMinute % 60,
        timeZone,
      );
      const end = new Date(start.getTime() + durationMin * 60_000);
      const blockedEnd = new Date(end.getTime() + gapMin * 60_000);

      let available = true;
      let reason: SlotUnavailabilityReason = 'FREE';
      if (inTimeOff) {
        available = false;
        reason = 'TIME_OFF';
      } else if (start.getTime() < now.getTime()) {
        available = false;
        reason = 'PAST';
      } else if (start.getTime() < now.getTime() + minLeadMs) {
        available = false;
        reason = 'MIN_LEAD';
      } else if (start.getTime() > now.getTime() + maxLeadMs) {
        available = false;
        reason = 'MAX_LEAD';
      } else {
        const slotInterval: Interval = { start, end: blockedEnd };
        const block = blocks.find((b) =>
          intervalsOverlap(slotInterval, { start: b.startsAt, end: b.endsAt }),
        );
        const busyHit = busy.find((b) => intervalsOverlap(slotInterval, b));
        if (block) {
          available = false;
          reason = 'BLOCKED';
        } else if (busyHit) {
          available = false;
          reason = 'BUSY';
        }
      }

      slots.push({
        time: minutesToHHMM(startMinute),
        start,
        end,
        blockedEnd,
        available,
        reason,
      });
    }
  }
  return slots;
}

/** Minutos locais do dia de um instante no fuso (0–1439). */
export function minutesOfDayInZone(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = dtf.formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  return (get('hour') % 24) * 60 + get('minute');
}

/**
 * Pré-checagem pura (usada por scheduling §9.2): o intervalo [start,
 * start+durationMin) + gap cabe em alguma janela do dia, sem time-off/bloqueio?
 * Antecedência e conflito NÃO são daqui (guard de agendamento/EXCLUDE cuidam).
 */
export function isWithinAvailability(input: {
  start: Date;
  durationMin: number;
  gapMin: number;
  timeZone: string;
  rules: readonly WeeklyRule[];
  timeOff: readonly TimeOff[];
  blocks: readonly Block[];
}): boolean {
  const { start, durationMin, gapMin, timeZone, rules, timeOff, blocks } = input;
  const parts = zonedDateParts(start, timeZone);
  const localDate = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  if (timeOff.some((t) => localDateStringInRange(localDate, t))) return false;

  const startMinutes = minutesOfDayInZone(start, timeZone);
  const endMinutes = startMinutes + durationMin + gapMin;
  const fitsWindow = rules
    .filter((r) => r.weekday === parts.weekday)
    .some((r) => startMinutes >= r.startMinute && endMinutes <= r.endMinute);
  if (!fitsWindow) return false;

  const end = new Date(start.getTime() + durationMin * 60_000);
  const blockedEnd = new Date(end.getTime() + gapMin * 60_000);
  return !blocks.some((b) =>
    intervalsOverlap({ start, end: blockedEnd }, { start: b.startsAt, end: b.endsAt }),
  );
}
