import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './platform/config/config';
import { configureApp } from './platform/http/configure-app';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config), { logger: ['error', 'warn'] });
  configureApp(app);
  app.enableShutdownHooks(); // SIGTERM ⇒ para jobs e fecha o pool (deploy sem perda)
  await app.listen(config.port);
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
