import { fileURLToPath } from 'node:url';
import path from 'node:path';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { AppError } from './lib/errors.js';
import { createAuthService } from './lib/auth-service.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerUserRoutes } from './modules/users/routes.js';
import { registerLocationRoutes } from './modules/locations/routes.js';
import { registerCatalogRoutes } from './modules/catalog/routes.js';
import { registerReportRoutes } from './modules/reports/routes.js';
import { registerAlertRoutes } from './modules/alerts/routes.js';
import { registerDashboardRoutes } from './modules/dashboard/routes.js';
import { registerNotificationRoutes } from './modules/notifications/routes.js';

export interface AppDeps {
  config: Config;
  pool: Pool;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, pool } = deps;

  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.NODE_ENV === 'production' ? 'info' : 'debug',
            transport:
              config.NODE_ENV === 'development'
                ? { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } }
                : undefined,
          },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 2 * 1024 * 1024,
    genReqId: () => `req_${Math.random().toString(36).slice(2, 10)}`,
  });

  app.decorateRequest('authUser', null as never);

  const auth = createAuthService(config, pool);

  await app.register(cors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',').map((item) => item.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(rateLimit, {
    max: 240,
    timeWindow: '1 minute',
    allowList: config.NODE_ENV === 'test' ? () => true : undefined,
    keyGenerator: (request) => request.ip,
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details ?? null,
          requestId: request.id,
        },
      });
    }

    const withValidation = error as { validation?: unknown; statusCode?: number; code?: string; message?: string };
    if (error instanceof ZodError) {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Revisa los datos enviados.',
          details: error.issues,
          requestId: request.id,
        },
      });
    }
    if (withValidation.validation || withValidation.code === 'FST_ERR_VALIDATION') {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Revisa los datos enviados.',
          details: withValidation.validation ?? null,
          requestId: request.id,
        },
      });
    }

    const pgError = error as { code?: string; constraint?: string; detail?: string };
    if (pgError.code === '23505') {
      const code =
        pgError.constraint === 'users_username_key' ? 'USERNAME_TAKEN' : 'CONFLICT';
      return reply.status(409).send({
        error: {
          code,
          message:
            code === 'USERNAME_TAKEN'
              ? 'Ese nombre de usuario ya existe.'
              : 'El registro ya existe.',
          details: { constraint: pgError.constraint ?? null },
          requestId: request.id,
        },
      });
    }
    if (pgError.code === '23503') {
      return reply.status(422).send({
        error: {
          code: 'REFERENCE_NOT_FOUND',
          message: 'Una referencia del formulario no existe.',
          details: { constraint: pgError.constraint ?? null },
          requestId: request.id,
        },
      });
    }

    request.log.error({ err: error }, 'Error no controlado');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Ocurrió un error inesperado. Intenta de nuevo.',
        details: null,
        requestId: request.id,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `No existe la ruta ${request.method} ${request.url}.`,
        details: null,
        requestId: request.id,
      },
    });
  });

  // La PWA se sirve desde la misma API para que el service worker y las
  // llamadas a /v1 compartan origen (obligatorio en iPhone y en producción).
  if (config.NODE_ENV !== 'test') {
    const pwaRoot = process.env.PWA_DIR
      ? path.resolve(process.env.PWA_DIR)
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../app');
    await app.register(fastifyStatic, {
      root: pwaRoot,
      prefix: '/',
      index: ['index.html'],
      wildcard: false,
      cacheControl: config.NODE_ENV === 'production',
      maxAge: config.NODE_ENV === 'production' ? '1h' : 0,
    });
  }

  app.get('/health', async () => ({ status: 'ok', service: 'alohawin-api', now: new Date().toISOString() }));
  app.get('/health/db', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ok', database: 'up' };
    } catch {
      reply.status(503);
      return { status: 'degraded', database: 'down' };
    }
  });

  registerAuthRoutes(app, deps, auth);
  registerUserRoutes(app, deps, auth);
  registerLocationRoutes(app, deps, auth);
  registerCatalogRoutes(app, deps, auth);
  registerReportRoutes(app, deps, auth);
  registerAlertRoutes(app, deps, auth);
  registerDashboardRoutes(app, deps, auth);
  registerNotificationRoutes(app, deps, auth);

  return app;
}
