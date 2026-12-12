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
import type { Block } from '../domain/availability';
import type { AvailabilityRepository, ScheduledIntervals } from './ports';

export const BLOCK_CREATED = 'BlockCreated.v1';

export interface BlockConflict {
  appointmentId: string;
  patientId: string;
  start: string;
  end: string;
}

/**
 * F3.1 — POST /v1/availability/blocks: indisponibilidade pontual com horário
 * exato. D-07: criar bloqueio sobre agendamentos existentes NÃO os cancela —
 * a resposta devolve a lista de CONFLITOS e a psicóloga resolve cada um
 * (cancelamento pela profissional ⇒ AWAITING_RESCHEDULE + crédito devolvido,
 * fluxo §9.4). "Manter o bloqueio parcial" = simplesmente não agir.
 */
export class CreateBlock {
  constructor(
    private readonly repo: AvailabilityRepository,
    private readonly scheduled: ScheduledIntervals,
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
      startsAt: string;
      endsAt: string;
      reason: string;
    },
    actor?: Actor,
  ): Promise<{ block: Block; conflicts: BlockConflict[] }> {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new ValidationError('INVALID_RANGE', 'Horários inválidos (ISO 8601 esperado).');
    }
    if (endsAt <= startsAt) {
      throw new ValidationError('INVALID_RANGE', 'O fim do bloqueio deve ser depois do início.');
    }
    const reason = input.reason.trim();
    if (reason.length < 3 || reason.length > 200) {
      throw new ValidationError('INVALID_REASON', 'Motivo deve ter entre 3 e 200 caracteres.');
    }

    return this.txm.run(async () => {
      const block = await this.repo.insertBlock(
        {
          id: this.ids.next(),
          professionalId: input.professionalId,
          startsAt,
          endsAt,
          reason,
        },
        this.clock.now(),
      );
      // D-07: conflitos = agendamentos SCHEDULED que tocam o bloqueio.
      const scheduledNow = await this.scheduled.listScheduled(
        input.professionalId,
        startsAt,
        endsAt,
      );
      await this.publisher.publish([
        this.events.create(
          BLOCK_CREATED,
          {
            professionalId: input.professionalId,
            blockId: block.id,
            startsAt: block.startsAt.toISOString(),
            endsAt: block.endsAt.toISOString(),
            conflictCount: scheduledNow.length,
          },
          { tenantId: input.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: input.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action: 'availability.block.created',
        entityType: 'block',
        entityId: block.id,
        after: {
          startsAt: block.startsAt.toISOString(),
          endsAt: block.endsAt.toISOString(),
          conflictCount: scheduledNow.length,
        },
        reason,
      });
      return {
        block,
        conflicts: scheduledNow.map((s) => ({
          appointmentId: s.appointmentId,
          patientId: s.patientId,
          start: s.start.toISOString(),
          end: s.end.toISOString(),
        })),
      };
    });
  }
}
