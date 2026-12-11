import type { Clock } from '../../shared-kernel/public-api';
import { ValidationError } from '../../shared-kernel/public-api';
import type { AvailabilitySettings, SlotCandidate } from '../domain/availability';
import { DEFAULT_AVAILABILITY_SETTINGS, generateSlots } from '../domain/availability';
import type {
  AvailabilityRepository,
  ProfessionalTimezoneDirectory,
  ScheduledIntervals,
} from './ports';

/**
 * F3.1 — GET /v1/availability/slots?date=…&durationMin=…: a grade do dia.
 * Tudo PURO exceto as leituras (regras, time-off, bloqueios, settings e os
 * intervalos ocupados vindos por porta). O fuso é o IANA do profissional
 * (D-14) — 'HH:MM' devolvido é hora LOCAL dele.
 */
export class GetSlots {
  constructor(
    private readonly repo: AvailabilityRepository,
    private readonly timezoneDirectory: ProfessionalTimezoneDirectory,
    private readonly scheduled: ScheduledIntervals,
    private readonly clock: Clock,
  ) {}

  async execute(input: { professionalId: string; date: string; durationMin: number }): Promise<{
    date: string;
    timeZone: string;
    settings: AvailabilitySettings;
    slots: SlotCandidate[];
  }> {
    const timeZone = (await this.timezoneDirectory.getTimezone(input.professionalId)) ?? 'UTC';
    const [rules, timeOff, settingsRow] = await Promise.all([
      this.repo.listRules(input.professionalId),
      this.repo.listTimeOffTouching(input.professionalId, input.date, input.date),
      this.repo.findSettings(input.professionalId),
    ]);
    const settings = settingsRow ?? DEFAULT_AVAILABILITY_SETTINGS;

    if (!Number.isInteger(input.durationMin) || input.durationMin < 15 || input.durationMin > 480) {
      throw new ValidationError('INVALID_DURATION', 'Duração deve ser entre 15 e 480 minutos.');
    }

    // Janela do dia inteiro em UTC do fuso do profissional (para blocos + busy).
    const [y, m, d] = input.date.split('-').map(Number) as [number, number, number];
    const dayStartUtc = new Date(
      Date.UTC(y, m - 1, d) - tzOffsetMs(Date.UTC(y, m - 1, d, 12), timeZone),
    );
    const dayEndUtc = new Date(dayStartUtc.getTime() + 86_400_000);

    const [blocks, scheduled] = await Promise.all([
      this.repo.listBlocksInRange(input.professionalId, dayStartUtc, dayEndUtc),
      this.scheduled.listScheduled(input.professionalId, dayStartUtc, dayEndUtc),
    ]);

    const slots = generateSlots({
      date: input.date,
      timeZone,
      durationMin: input.durationMin,
      gapMin: settings.interSessionGapMin,
      rules,
      timeOff,
      blocks,
      busy: scheduled.map((s) => ({ start: s.start, end: s.end })),
      settings,
      now: this.clock.now(),
    });

    return { date: input.date, timeZone, settings, slots };
  }
}

/** Offset do fuso num instante (ms) — helper local para o dia UTC↔local. */
function tzOffsetMs(instantMs: number, timeZone: string): number {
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
  const parts = dtf.formatToParts(new Date(instantMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return asUtc - instantMs;
}
