import { NestFactory } from '@nestjs/core';
import { AppModule, trustedOrigins } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.setGlobalPrefix('api');
  app.enableCsrfProtection({ trustedOrigins: trustedOrigins() });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
