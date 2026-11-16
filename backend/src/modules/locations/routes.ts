import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';

const locationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  timezone: z.string().trim().min(1).max(64).default('America/Mexico_City'),
  currency: z.string().trim().length(3).default('MXN'),
});

function assertTimezone(timezone: string): void {
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: timezone }).format(new Date());
  } catch {
    throw new AppError('INVALID_TIMEZONE', 422, `La zona horaria "${timezone}" no es válida.`);
  }
}

export function registerLocationRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool } = deps;

  app.get('/v1/locations', { preHandler: auth.authenticate }, async (request) => {
    const isManager = request.authUser.role === 'MANAGER';
    const result = await pool.query<{
      id: string;
      name: string;
      timezone: string;
      currency: string;
      is_active: boolean;
      is_default: boolean | null;
    }>(
      `SELECT l.id, l.name, l.timezone, l.currency, l.is_active,
              ul.is_default
         FROM locations l
         LEFT JOIN user_locations ul
           ON ul.location_id = l.id AND ul.user_id = $1
        WHERE l.is_active
          AND ($2::boolean OR ul.user_id IS NOT NULL)
        ORDER BY ul.is_default DESC NULLS LAST, l.name`,
      [request.authUser.id, isManager],
    );

    return {
      locations: result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        timezone: row.timezone,
        currency: row.currency,
        isActive: row.is_active,
        isDefault: Boolean(row.is_default),
      })),
    };
  });

  app.post(
    '/v1/locations',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request, reply) => {
      const body = locationSchema.parse(request.body ?? {});
      assertTimezone(body.timezone);

      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO locations (name, timezone, currency)
         VALUES ($1, $2, upper($3))
         RETURNING id`,
        [body.name, body.timezone, body.currency],
      );
      const locationId = inserted.rows[0]!.id;

      await pool.query(
        `INSERT INTO user_locations (user_id, location_id, is_default)
         VALUES ($1, $2, NOT EXISTS (
           SELECT 1 FROM user_locations WHERE user_id = $1 AND is_default
         ))
         ON CONFLICT DO NOTHING`,
        [request.authUser.id, locationId],
      );

      await pool.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'LOCATION_CREATED', 'location', $2, $3::jsonb, $4)`,
        [request.authUser.id, locationId, JSON.stringify(body), request.id],
      );

      reply.status(201);
      return { id: locationId, ...body, currency: body.currency.toUpperCase() };
    },
  );

  app.patch(
    '/v1/locations/:id',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = locationSchema
        .partial()
        .extend({ isActive: z.boolean().optional() })
        .parse(request.body ?? {});

      if (body.timezone) assertTimezone(body.timezone);

      const sets: string[] = [];
      const values: unknown[] = [];
      const push = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };
      if (body.name !== undefined) push('name', body.name);
      if (body.timezone !== undefined) push('timezone', body.timezone);
      if (body.currency !== undefined) push('currency', body.currency.toUpperCase());
      if (body.isActive !== undefined) push('is_active', body.isActive);
      if (!sets.length) throw new AppError('NOTHING_TO_UPDATE', 422, 'No enviaste cambios.');

      values.push(id);
      const updated = await pool.query(
        `UPDATE locations SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
        values,
      );
      if (!updated.rowCount) {
        throw new AppError('LOCATION_NOT_FOUND', 404, 'La sucursal no existe.');
      }

      return { ok: true };
    },
  );
}
