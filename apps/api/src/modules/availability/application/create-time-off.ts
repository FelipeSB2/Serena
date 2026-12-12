import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { TimeOff } from '../domain/availability';
import type { AvailabilityRepository } from './ports';

export const TIME_OFF_CREATED = 'TimeOffCreated.v1';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 'YYYY-MM-DD' válida (e real: 2026-02-30 rejeita). */
function parseLocalDate(s: string): { year: number; month: number; day: number } {
  if (!DATE_RE.test(s)) {
    throw new ValidationError('INVALID_DATE', 'Data deve estar no formato YYYY-MM-DD.');
  }
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    throw new ValidationError('INVALID_DATE', 'Data inexistente no calendário.');
  }
  return { year: y, month: m, day: d };
}

/**
 * F3.1 — POST /v1/availability/time-off: férias/ausências por DIA (data local
 * da profissional, inclusive os extremos). Grade do dia afetado some (reason
 * TIME_OFF no gerador).
 */
export class CreateTimeOff {
  constructor(
    private readonly repo: AvailabilityRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(
    input: {
      professionalId: string;
      startsOn: string;
      endsOn: string;
      reason: string;
    },
    actor?: Actor,
  ): Promise<TimeOff> {
    parseLocalDate(input.startsOn);
    parseLocalDate(input.endsOn);
    if (input.endsOn < input.startsOn) {
      throw new ValidationError('INVALID_DATE', 'Fim do afastamento antes do início.');
    }
    const reason = input.reason.trim();
    if (reason.length < 3 || reason.length > 200) {
      throw new ValidationError('INVALID_REASON', 'Motivo deve ter entre 3 e 200 caracteres.');
    }
    return this.txm.run(async () => {
      const created = await this.repo.insertTimeOff(
        {
          id: this.ids.next(),
          professionalId: input.professionalId,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          reason,
        },
        this.clock.now(),
      );
      await this.publisher.publish([
        this.events.create(
          TIME_OFF_CREATED,
          {
            professionalId: input.professionalId,
            timeOffId: created.id,
            startsOn: created.startsOn,
            endsOn: created.endsOn,
          },
          { tenantId: input.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: input.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action: 'availability.time-off.created',
        entityType: 'time_off',
        entityId: created.id,
        after: { startsOn: created.startsOn, endsOn: created.endsOn },
        reason,
      });
      return created;
    });
  }
}
