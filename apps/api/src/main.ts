import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { LOCAL_UPLOADS_DIR } from './storage/storage.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Atrás de proxy/load balancer (Nginx, Render, Railway…), para req.ip ser o IP real do cliente.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());

  const origins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : false, credentials: true });

  app.setGlobalPrefix('api/v1');

  // Em desenvolvimento (STORAGE_DRIVER=local) as imagens são servidas pela própria API.
  if (process.env.STORAGE_DRIVER !== 'supabase') {
    app.useStaticAssets(LOCAL_UPLOADS_DIR, {
      prefix: '/uploads/',
      maxAge: '7d',
      setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
    });
  }

  // Validação no servidor: remove campos desconhecidos e REJEITA campos não permitidos
  // (ex.: um profissional tentando enviar "status": "APPROVED").
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: true,
    }),
  );

  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3333);
  await app.listen(port, '0.0.0.0');
  Logger.log(`API Serviço Feito rodando em http://localhost:${port}/api/v1`, 'Bootstrap');
}

void bootstrap();
