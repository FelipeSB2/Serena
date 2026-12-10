import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import {
  ConsoleEmailChannel,
  InMemoryEmailChannel,
  NOTIFICATION_TOKENS,
} from './modules/notifications/public-api';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TOKENS } from './modules/shared-kernel/public-api';
import type { Logger } from './modules/shared-kernel/public-api';
import { WalkingSkeletonModule } from './modules/walking-skeleton/walking-skeleton.module';
import type { AppConfig } from './platform/config/config';
import { PlatformModule } from './platform/platform.module';

/** Composition root: o único lugar que conhece todos os módulos e escolhe os adapters. */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        PlatformModule.forRoot(config),
        NotificationsModule.register({
          pollMs: config.notificationsPollMs,
          channelProvider: {
            provide: NOTIFICATION_TOKENS.CHANNEL,
            inject: [TOKENS.LOGGER],
            useFactory: (logger: Logger) =>
              config.emailDriver === 'memory'
                ? new InMemoryEmailChannel()
                : new ConsoleEmailChannel(logger),
          },
        }),
        WalkingSkeletonModule,
      ],
    };
  }
}
