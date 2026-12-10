import { Module } from '@nestjs/common';
import { NOTIFICATION_TOKENS, type EnqueueNotification } from '../notifications/public-api';
import {
  TOKENS,
  type Clock,
  type Database,
  type EventFactory,
  type EventHandlerRegistry,
  type EventPublisher,
  type IdGenerator,
  type TransactionManager,
} from '../shared-kernel/public-api';
import { CreateProbe, PROBE_CREATED } from './public-api';
import { OnProbeCreated } from './public-api';
import { CREATE_PROBE, SkeletonController } from './interface/skeleton.controller';

const HANDLER_REGISTRATION = Symbol('SkeletonHandlerRegistration');

@Module({
  controllers: [SkeletonController],
  providers: [
    {
      provide: CREATE_PROBE,
      inject: [
        TOKENS.DATABASE,
        TOKENS.TRANSACTION_MANAGER,
        TOKENS.EVENT_PUBLISHER,
        TOKENS.EVENT_FACTORY,
        TOKENS.ID_GENERATOR,
        TOKENS.CLOCK,
      ],
      useFactory: (
        db: Database,
        txm: TransactionManager,
        pub: EventPublisher,
        ev: EventFactory,
        ids: IdGenerator,
        clock: Clock,
      ) => new CreateProbe(db, txm, pub, ev, ids, clock),
    },
    {
      // Registra o consumidor do evento (efeito colateral intencional na criação do provider).
      provide: HANDLER_REGISTRATION,
      inject: [TOKENS.EVENT_HANDLER_REGISTRY, TOKENS.DATABASE, NOTIFICATION_TOKENS.ENQUEUE],
      useFactory: (registry: EventHandlerRegistry, db: Database, enqueue: EnqueueNotification) => {
        const handler = new OnProbeCreated(db, enqueue);
        registry.register(PROBE_CREATED, OnProbeCreated.HANDLER_NAME, (e) => handler.handle(e));
        return true;
      },
    },
  ],
})
export class WalkingSkeletonModule {}
