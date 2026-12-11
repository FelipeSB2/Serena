import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../shared-kernel/public-api';
import {
  DEFAULT_AVAILABILITY_SETTINGS,
  generateSlots,
  isWithinAvailability,
  minutesToHHMM,
  resolveSettings,
  validateWeeklyRules,
  zonedWallTimeToUtc,
} from '../domain/availability';
import type { WeeklyRule } from '../domain/availability';

/**
 * F3.1 — domínio puro do availability (M08): gerador de slots, validação de
 * regras, settings e bordas de antecedência. Tabela da spec (§6.1): seg
 * 08–12/14–18, ter 14–20, qua indisponível. Fuso 'America/Sao_Paulo' (UTC-3,
 * sem DST desde 2019 — determinístico).
 */

const TZ = 'America/Sao_Paulo';

function rule(
  weekday: number,
  start: string,
  end: string,
  id = `r-${weekday}-${start}`,
): WeeklyRule {
  const [sh, sm] = start.split(':').map(Number) as [number, number];
  const [eh, em] = end.split(':').map(Number) as [number, number];
  return { id, weekday, startMinute: sh * 60 + sm, endMinute: eh * 60 + em };
}

/** Segunda 08–12 e 14–18; terça 14–20; quarta nenhuma (spec §6.1). */
const SPEC_RULES: WeeklyRule[] = [
  rule(1, '08:00', '12:00'),
  rule(1, '14:00', '18:00'),
  rule(2, '14:00', '20:00'),
];

const settings = { ...DEFAULT_AVAILABILITY_SETTINGS, minLeadHours: 24, maxLeadDays: 60 };

/** '2026-12-14 10:00' local SP → Date UTC. */
function sp(year: number, month: number, day: number, hour: number, minute = 0): Date {
  return zonedWallTimeToUtc(year, month, day, hour, minute, TZ);
}

describe('validateWeeklyRules', () => {
  it('aceita janelas encostadas (fim = início da próxima)', () => {
    expect(() =>
      validateWeeklyRules([
        { weekday: 1, startMinute: 480, endMinute: 720 },
        { weekday: 1, startMinute: 720, endMinute: 1080 },
      ]),
    ).not.toThrow();
  });

  it('rejeita sobreposição no mesmo dia', () => {
    expect(() =>
      validateWeeklyRules([
        { weekday: 1, startMinute: 480, endMinute: 780 },
        { weekday: 1, startMinute: 720, endMinute: 1080 },
      ]),
    ).toThrow(ValidationError);
  });

  it('rejeita janela com fim <= início e minutos inválidos', () => {
    expect(() => validateWeeklyRules([{ weekday: 1, startMinute: 600, endMinute: 600 }])).toThrow(
      ValidationError,
    );
    expect(() => validateWeeklyRules([{ weekday: 7, startMinute: 0, endMinute: 60 }])).toThrow(
      ValidationError,
    );
    expect(() => validateWeeklyRules([{ weekday: 1, startMinute: 0, endMinute: 1441 }])).toThrow(
      ValidationError,
    );
  });
});

describe('resolveSettings', () => {
  it('completa parciais com defaults e valida limites', () => {
    expect(resolveSettings({ slotStepMin: 20 })).toEqual({
      ...DEFAULT_AVAILABILITY_SETTINGS,
      slotStepMin: 20,
    });
    expect(() => resolveSettings({ slotStepMin: 3 })).toThrow(ValidationError);
    expect(() => resolveSettings({ maxLeadDays: 0 })).toThrow(ValidationError);
    expect(resolveSettings(null)).toEqual(DEFAULT_AVAILABILITY_SETTINGS);
  });
});

describe('generateSlots — tabela da spec', () => {
  // now = 2026-12-10 (qui) 12:00 local SP → 2026-12-14 é segunda, 4 dias à frente.
  const now = sp(2026, 12, 10, 12, 0);

  it('segunda 08–12/14–18: grade 30 min com duração 50+gap 15 cabe até 11:00 e 17:00', () => {
    const slots = generateSlots({
      date: '2026-12-14',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [],
      busy: [],
      settings,
      now,
    });
    const morning = slots.filter((s) => s.time < '12:00');
    const afternoon = slots.filter((s) => s.time >= '14:00');
    // manhã: 08:00…11:00 (11:00+50+15=12:05 > 12:00 → para em 10:30? não: 10:30+65=11:35 ok; 11:00+65=12:05 NÃO cabe)
    expect(morning.map((s) => s.time)).toEqual([
      '08:00',
      '08:30',
      '09:00',
      '09:30',
      '10:00',
      '10:30',
    ]);
    expect(afternoon.map((s) => s.time)).toEqual([
      '14:00',
      '14:30',
      '15:00',
      '15:30',
      '16:00',
      '16:30',
    ]);
    expect(slots.every((s) => s.available)).toBe(true);
    // instante UTC correto: 08:00 SP = 11:00Z
    expect(slots[0]!.start.toISOString()).toBe('2026-12-14T11:00:00.000Z');
    expect(slots[0]!.end.toISOString()).toBe('2026-12-14T11:50:00.000Z');
    expect(slots[0]!.blockedEnd.toISOString()).toBe('2026-12-14T12:05:00.000Z');
  });

  it('terça 14–20 com duração 50+gap 15: última candidata 18:30', () => {
    const slots = generateSlots({
      date: '2026-12-15',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [],
      busy: [],
      settings,
      now,
    });
    const times = slots.map((s) => s.time);
    expect(times[0]).toBe('14:00');
    expect(times[times.length - 1]).toBe('18:30'); // 18:30+50+15=19:35 ≤ 20:00
  });

  it('quarta sem regra → grade vazia', () => {
    const slots = generateSlots({
      date: '2026-12-16',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [],
      busy: [],
      settings,
      now,
    });
    expect(slots).toEqual([]);
  });

  it('duração que não cabe em nenhuma janela → grade vazia (D-01)', () => {
    const slots = generateSlots({
      date: '2026-12-14',
      timeZone: TZ,
      durationMin: 300,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [],
      busy: [],
      settings,
      now,
    });
    expect(slots).toEqual([]);
  });
});

describe('generateSlots — antecedência e ocupação', () => {
  const now = sp(2026, 12, 10, 12, 0);

  it('min lead 24 h: slot a 23 h 59 do futuro próximo fica MIN_LEAD; 24 h fica livre', () => {
    // 2026-12-11 (sex) 11:30 local = 23 h 30 à frente de now (12:00 de qui)
    const slots = generateSlots({
      date: '2026-12-11',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: [rule(5, '08:00', '20:00')],
      timeOff: [],
      blocks: [],
      busy: [],
      settings: { ...settings, minLeadHours: 24 },
      now,
    });
    const byTime = new Map(slots.map((s) => [s.time, s]));
    // now=qui 12:00 → 24 h depois = sex 12:00: antes disso é MIN_LEAD.
    expect(byTime.get('11:30')!.reason).toBe('MIN_LEAD');
    expect(byTime.get('11:30')!.available).toBe(false);
    expect(byTime.get('12:00')!.reason).toBe('FREE');
    expect(byTime.get('12:00')!.available).toBe(true);
  });

  it('max lead 2 dias: slot além do limite fica MAX_LEAD', () => {
    const slots = generateSlots({
      date: '2026-12-15', // ter — > 2 dias de 2026-12-10 12:00
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [],
      busy: [],
      settings: { ...settings, minLeadHours: 0, maxLeadDays: 2 },
      now,
    });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.reason === 'MAX_LEAD' && !s.available)).toBe(true);
  });

  it('time-off no dia marca TUDO como TIME_OFF (mesmo com regra)', () => {
    const slots = generateSlots({
      date: '2026-12-14',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: SPEC_RULES,
      timeOff: [{ id: 't1', startsOn: '2026-12-14', endsOn: '2026-12-14', reason: 'férias' }],
      blocks: [],
      busy: [],
      settings: { ...settings, minLeadHours: 0 },
      now,
    });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.reason === 'TIME_OFF')).toBe(true);
  });

  it('bloqueio pontual e agendamento ocupado marcam as candidatas tocadas', () => {
    const slots = generateSlots({
      date: '2026-12-14',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 0,
      rules: SPEC_RULES,
      timeOff: [],
      blocks: [
        {
          id: 'b1',
          startsAt: sp(2026, 12, 14, 9, 0),
          endsAt: sp(2026, 12, 14, 10, 0),
          reason: 'reunião',
        },
      ],
      busy: [{ start: sp(2026, 12, 14, 15, 0), end: sp(2026, 12, 14, 16, 15) }], // 15:00–16:15
      settings: { ...settings, minLeadHours: 0 },
      now,
    });
    const byTime = new Map(slots.map((s) => [s.time, s]));
    // bloqueio 09:00–10:00 toca 09:00, 09:30 (09:30+50=10:20 sobrepõe), 10:00? 10:00+50=10:50 não toca (fim exclusivo)
    expect(byTime.get('09:00')!.reason).toBe('BLOCKED');
    expect(byTime.get('09:30')!.reason).toBe('BLOCKED');
    expect(byTime.get('10:00')!.reason).toBe('FREE');
    // busy 15:00–16:15: 14:30 (14:30+50=15:20 sobrepõe), 15:00, 15:30 (15:30+50=16:20 sobrepõe), 16:00? 16:00+50=16:50 sobrepõe
    expect(byTime.get('14:30')!.reason).toBe('BUSY');
    expect(byTime.get('15:00')!.reason).toBe('BUSY');
    expect(byTime.get('16:00')!.reason).toBe('BUSY');
    expect(byTime.get('16:30')!.reason).toBe('FREE'); // 16:30+50=17:20 > 16:15
  });

  it('slot no passado marca PAST (data de hoje com now à tarde)', () => {
    const slots = generateSlots({
      date: '2026-12-10',
      timeZone: TZ,
      durationMin: 50,
      gapMin: 15,
      rules: [rule(4, '08:00', '20:00')], // quinta
      timeOff: [],
      blocks: [],
      busy: [],
      settings: { ...settings, minLeadHours: 0 },
      now, // 12:00 local
    });
    const byTime = new Map(slots.map((s) => [s.time, s]));
    expect(byTime.get('08:00')!.reason).toBe('PAST');
    expect(byTime.get('18:30')!.reason).toBe('FREE'); // última candidata: 18:30+50+15=19:35 ≤ 20:00
  });

  it('data malformada é rejeitada', () => {
    expect(() =>
      generateSlots({
        date: '14/12/2026',
        timeZone: TZ,
        durationMin: 50,
        gapMin: 15,
        rules: SPEC_RULES,
        timeOff: [],
        blocks: [],
        busy: [],
        settings,
        now,
      }),
    ).toThrow(ValidationError);
  });
});

describe('isWithinAvailability', () => {
  it('cabe na janela com duração+gap; fora da janela não; time-off nunca', () => {
    const base = {
      timeZone: TZ,
      rules: SPEC_RULES,
      timeOff: [] as Array<{ id: string; startsOn: string; endsOn: string; reason: string }>,
      blocks: [],
    };
    // segunda 10:00 + 50 + 15 → 11:05 ≤ 12:00 ok
    expect(
      isWithinAvailability({
        start: sp(2026, 12, 14, 10, 0),
        durationMin: 50,
        gapMin: 15,
        ...base,
      }),
    ).toBe(true);
    // 11:30 + 50 + 15 = 12:35 > 12:00 (ultrapassa a janela)
    expect(
      isWithinAvailability({
        start: sp(2026, 12, 14, 11, 30),
        durationMin: 50,
        gapMin: 15,
        ...base,
      }),
    ).toBe(false);
    // 12:30 está no almoço (sem janela)
    expect(
      isWithinAvailability({
        start: sp(2026, 12, 14, 12, 30),
        durationMin: 50,
        gapMin: 15,
        ...base,
      }),
    ).toBe(false);
    // quarta sem regra
    expect(
      isWithinAvailability({
        start: sp(2026, 12, 16, 10, 0),
        durationMin: 50,
        gapMin: 15,
        ...base,
      }),
    ).toBe(false);
    // time-off na segunda
    expect(
      isWithinAvailability({
        start: sp(2026, 12, 14, 10, 0),
        durationMin: 50,
        gapMin: 15,
        ...base,
        timeOff: [{ id: 't', startsOn: '2026-12-14', endsOn: '2026-12-14', reason: 'x' }],
      }),
    ).toBe(false);
  });
});

describe('helpers de fuso', () => {
  it('zonedWallTimeToUtc converte SP (UTC-3) e UTC', () => {
    expect(zonedWallTimeToUtc(2026, 12, 14, 8, 0, TZ).toISOString()).toBe(
      '2026-12-14T11:00:00.000Z',
    );
    expect(zonedWallTimeToUtc(2026, 12, 14, 8, 0, 'UTC').toISOString()).toBe(
      '2026-12-14T08:00:00.000Z',
    );
  });

  it('minutesToHHMM formata com zero à esquerda', () => {
    expect(minutesToHHMM(0)).toBe('00:00');
    expect(minutesToHHMM(615)).toBe('10:15');
    expect(minutesToHHMM(1439)).toBe('23:59');
  });
});
