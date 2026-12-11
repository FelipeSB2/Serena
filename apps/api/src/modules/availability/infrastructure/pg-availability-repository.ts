import type { Database } from '../../shared-kernel/public-api';
import type { AvailabilitySettings, Block, TimeOff, WeeklyRule } from '../domain/availability';
import type { AvailabilityRepository } from '../application/ports';

interface RuleRow {
  id: string;
  professional_id: string;
  weekday: number;
  start_minute: number;
  end_minute: number;
}

interface TimeOffRow {
  id: string;
  professional_id: string;
  starts_on: string;
  ends_on: string;
  reason: string;
}

interface BlockRow {
  id: string;
  professional_id: string;
  starts_at: Date;
  ends_at: Date;
  reason: string;
}

interface SettingsRow {
  professional_id: string;
  slot_step_min: number;
  inter_session_gap_min: number;
  min_lead_hours: number;
  max_lead_days: number;
}

function toRule(r: RuleRow): WeeklyRule {
  return {
    id: r.id,
    weekday: r.weekday,
    startMinute: r.start_minute,
    endMinute: r.end_minute,
  };
}

function toTimeOff(r: TimeOffRow): TimeOff {
  return {
    id: r.id,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    reason: r.reason,
  };
}

function toBlock(r: BlockRow): Block {
  return { id: r.id, startsAt: r.starts_at, endsAt: r.ends_at, reason: r.reason };
}

/**
 * M08 (F3.1) — repositório PG do availability. Sem transação explícita: os
 * casos de uso envolvem as escritas em `TransactionManager.run` e as consultas
 * participam IMPLICITAMENTE da transação corrente (AsyncLocalStorage).
 * `date` trafega como texto 'YYYY-MM-DD' (`::text` explícito, imune ao driver).
 */
export class PgAvailabilityRepository implements AvailabilityRepository {
  constructor(private readonly db: Database) {}

  async replaceRules(
    professionalId: string,
    rules: ReadonlyArray<{ id: string; weekday: number; startMinute: number; endMinute: number }>,
    now: Date,
  ): Promise<WeeklyRule[]> {
    await this.db.query('DELETE FROM availability.weekly_rules WHERE professional_id = $1', [
      professionalId,
    ]);
    const saved: WeeklyRule[] = [];
    for (const r of rules) {
      const res = await this.db.query<RuleRow>(
        `INSERT INTO availability.weekly_rules
           (id, professional_id, weekday, start_minute, end_minute, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, professional_id, weekday, start_minute, end_minute`,
        [r.id, professionalId, r.weekday, r.startMinute, r.endMinute, now],
      );
      saved.push(toRule(res.rows[0]!));
    }
    return saved;
  }

  async listRules(professionalId: string): Promise<WeeklyRule[]> {
    const res = await this.db.query<RuleRow>(
      `SELECT id, professional_id, weekday, start_minute, end_minute
         FROM availability.weekly_rules
        WHERE professional_id = $1
        ORDER BY weekday, start_minute`,
      [professionalId],
    );
    return res.rows.map(toRule);
  }

  async upsertSettings(
    professionalId: string,
    settings: AvailabilitySettings,
    now: Date,
  ): Promise<AvailabilitySettings> {
    const res = await this.db.query<SettingsRow>(
      `INSERT INTO availability.settings
         (professional_id, slot_step_min, inter_session_gap_min, min_lead_hours, max_lead_days, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (professional_id) DO UPDATE SET
         slot_step_min = EXCLUDED.slot_step_min,
         inter_session_gap_min = EXCLUDED.inter_session_gap_min,
         min_lead_hours = EXCLUDED.min_lead_hours,
         max_lead_days = EXCLUDED.max_lead_days,
         updated_at = EXCLUDED.updated_at
       RETURNING professional_id, slot_step_min, inter_session_gap_min, min_lead_hours, max_lead_days`,
      [
        professionalId,
        settings.slotStepMin,
        settings.interSessionGapMin,
        settings.minLeadHours,
        settings.maxLeadDays,
        now,
      ],
    );
    const r = res.rows[0]!;
    return {
      slotStepMin: r.slot_step_min,
      interSessionGapMin: r.inter_session_gap_min,
      minLeadHours: r.min_lead_hours,
      maxLeadDays: r.max_lead_days,
    };
  }

  async findSettings(professionalId: string): Promise<AvailabilitySettings | null> {
    const res = await this.db.query<SettingsRow>(
      `SELECT professional_id, slot_step_min, inter_session_gap_min, min_lead_hours, max_lead_days
         FROM availability.settings WHERE professional_id = $1`,
      [professionalId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      slotStepMin: r.slot_step_min,
      interSessionGapMin: r.inter_session_gap_min,
      minLeadHours: r.min_lead_hours,
      maxLeadDays: r.max_lead_days,
    };
  }

  async insertTimeOff(
    t: {
      id: string;
      professionalId: string;
      startsOn: string;
      endsOn: string;
      reason: string;
    },
    now: Date,
  ): Promise<TimeOff> {
    const res = await this.db.query<TimeOffRow>(
      `INSERT INTO availability.time_off (id, professional_id, starts_on, ends_on, reason, created_at)
       VALUES ($1, $2, $3::date, $4::date, $5, $6)
       RETURNING id, professional_id, starts_on::text AS starts_on, ends_on::text AS ends_on, reason`,
      [t.id, t.professionalId, t.startsOn, t.endsOn, t.reason, now],
    );
    return toTimeOff(res.rows[0]!);
  }

  async listTimeOff(professionalId: string): Promise<TimeOff[]> {
    const res = await this.db.query<TimeOffRow>(
      `SELECT id, professional_id, starts_on::text AS starts_on, ends_on::text AS ends_on, reason
         FROM availability.time_off WHERE professional_id = $1
        ORDER BY starts_on`,
      [professionalId],
    );
    return res.rows.map(toTimeOff);
  }

  async insertBlock(
    b: { id: string; professionalId: string; startsAt: Date; endsAt: Date; reason: string },
    now: Date,
  ): Promise<Block> {
    const res = await this.db.query<BlockRow>(
      `INSERT INTO availability.blocks (id, professional_id, starts_at, ends_at, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, professional_id, starts_at, ends_at, reason`,
      [b.id, b.professionalId, b.startsAt, b.endsAt, b.reason, now],
    );
    return toBlock(res.rows[0]!);
  }

  async listBlocksInRange(professionalId: string, from: Date, to: Date): Promise<Block[]> {
    const res = await this.db.query<BlockRow>(
      `SELECT id, professional_id, starts_at, ends_at, reason
         FROM availability.blocks
        WHERE professional_id = $1 AND starts_at < $3 AND ends_at > $2
        ORDER BY starts_at`,
      [professionalId, from, to],
    );
    return res.rows.map(toBlock);
  }

  async listTimeOffTouching(
    professionalId: string,
    fromDate: string,
    toDate: string,
  ): Promise<TimeOff[]> {
    const res = await this.db.query<TimeOffRow>(
      `SELECT id, professional_id, starts_on::text AS starts_on, ends_on::text AS ends_on, reason
         FROM availability.time_off
        WHERE professional_id = $1 AND starts_on <= $3::date AND ends_on >= $2::date
        ORDER BY starts_on`,
      [professionalId, fromDate, toDate],
    );
    return res.rows.map(toTimeOff);
  }
}
