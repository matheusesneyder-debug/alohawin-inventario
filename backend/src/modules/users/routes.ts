import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { publicUser } from '../auth/routes.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';
import { hashPassword, validatePassword } from '../../lib/passwords.js';
import { normalizePhone } from '../../lib/phone.js';
import { newTempPassword } from '../../lib/tokens.js';

const roleSchema = z.enum(['EMPLOYEE', 'MANAGER']);

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9._-]{3,32}$/,
      'Usa 3–32 caracteres: minúsculas, números, punto, guion o guion bajo.',
    ),
  fullName: z.string().trim().min(2).max(120),
  role: roleSchema,
  phone: z.string().trim().max(40).optional(),
  password: z.string().min(10).max(128).optional(),
  locationIds: z.array(z.string().uuid()).min(1).max(20),
  defaultLocationId: z.string().uuid().optional(),
  whatsappAlertsEnabled: z.boolean().optional(),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  role: roleSchema.optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  isActive: z.boolean().optional(),
  whatsappAlertsEnabled: z.boolean().optional(),
  locationIds: z.array(z.string().uuid()).min(1).max(20).optional(),
  defaultLocationId: z.string().uuid().nullable().optional(),
});

const updateMeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    whatsappAlertsEnabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Envía al menos un dato para actualizar.',
  });

interface UserListRow {
  id: string;
  username: string;
  full_name: string;
  role: 'EMPLOYEE' | 'MANAGER';
  phone: string | null;
  whatsapp_alerts_enabled: boolean;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: Date | null;
  created_at: Date;
  locations: Array<{ id: string; name: string; isDefault: boolean }>;
}

const USER_SELECT = `
  SELECT u.id,
         u.username::text AS username,
         u.full_name,
         r.code AS role,
         u.phone,
         u.whatsapp_alerts_enabled,
         u.is_active,
         u.must_change_password,
         u.last_login_at,
         u.created_at,
         COALESCE(
           json_agg(
             json_build_object('id', l.id, 'name', l.name, 'isDefault', ul.is_default)
             ORDER BY ul.is_default DESC, l.name
           ) FILTER (WHERE l.id IS NOT NULL),
           '[]'::json
         ) AS locations
    FROM users u
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN user_locations ul ON ul.user_id = u.id
    LEFT JOIN locations l ON l.id = ul.location_id
`;

function mapUser(row: UserListRow) {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    phone: row.phone,
    whatsappAlertsEnabled: row.whatsapp_alerts_enabled,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at ? row.last_login_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    locations: row.locations,
  };
}

async function fetchUser(pool: AppDeps['pool'], id: string) {
  const result = await pool.query<UserListRow>(
    `${USER_SELECT} WHERE u.id = $1 GROUP BY u.id, r.code`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw new AppError('USER_NOT_FOUND', 404, 'El usuario no existe.');
  return mapUser(row);
}

async function assertLocations(pool: AppDeps['pool'], ids: string[], role: 'EMPLOYEE' | 'MANAGER') {
  const unique = [...new Set(ids)];
  if (role === 'EMPLOYEE' && unique.length !== 1) {
    throw new AppError(
      'INVALID_LOCATIONS',
      422,
      'Un empleado debe tener exactamente una sucursal asignada.',
    );
  }
  const found = await pool.query<{ id: string }>(
    'SELECT id FROM locations WHERE id = ANY($1::uuid[]) AND is_active',
    [unique],
  );
  if (found.rowCount !== unique.length) {
    throw new AppError('INVALID_LOCATIONS', 422, 'Una o más sucursales no existen o están inactivas.');
  }
  return unique;
}

export function registerUserRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool, config } = deps;
  const managerOnly = { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] };

  app.patch('/v1/me', { preHandler: auth.authenticate }, async (request) => {
    const body = updateMeSchema.parse(request.body ?? {});
    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (body.fullName !== undefined) push('full_name', body.fullName);
    let markOptIn = false;
    if (body.whatsappAlertsEnabled !== undefined) {
      push('whatsapp_alerts_enabled', body.whatsappAlertsEnabled);
      if (body.whatsappAlertsEnabled) markOptIn = true;
    }
    let normalizedPhone: string | null | undefined;
    if (body.phone !== undefined) {
      normalizedPhone = body.phone
        ? normalizePhone(body.phone, config.WHATSAPP_DEFAULT_COUNTRY_CODE)
        : null;
      push('phone', normalizedPhone);
      if (normalizedPhone) markOptIn = true;
    }
    if (markOptIn) sets.push('whatsapp_opt_in_at = now()');

    values.push(request.authUser.id);
    await pool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${values.length}`,
      values,
    );
    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'USER_UPDATED', 'user', $2, $3::jsonb, $4)`,
      [
        request.authUser.id,
        request.authUser.id,
        JSON.stringify({
          fullName: body.fullName,
          phone: normalizedPhone,
          whatsappAlertsEnabled: body.whatsappAlertsEnabled,
          self: true,
        }),
        request.id,
      ],
    );

    return publicUser(deps, auth, request.authUser.id);
  });

  app.get('/v1/users', managerOnly, async (request) => {
    const query = z
      .object({
        role: roleSchema.optional(),
        active: z.enum(['true', 'false']).optional(),
        q: z.string().trim().max(120).optional(),
      })
      .parse(request.query ?? {});

    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.role) {
      values.push(query.role);
      conditions.push(`r.code = $${values.length}`);
    }
    if (query.active) {
      values.push(query.active === 'true');
      conditions.push(`u.is_active = $${values.length}`);
    }
    if (query.q) {
      values.push(`%${query.q}%`);
      conditions.push(`(u.full_name ILIKE $${values.length} OR u.username::text ILIKE $${values.length})`);
    }

    const result = await pool.query<UserListRow>(
      `${USER_SELECT}
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       GROUP BY u.id, r.code
       ORDER BY u.is_active DESC, u.full_name`,
      values,
    );
    return { users: result.rows.map(mapUser) };
  });

  app.get('/v1/users/:id', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    return fetchUser(pool, id);
  });

  app.post('/v1/users', managerOnly, async (request, reply) => {
    const body = createUserSchema.parse(request.body ?? {});
    const locationIds = await assertLocations(pool, body.locationIds, body.role);

    let temporaryPassword: string | null = null;
    if (body.password) {
      const issues = validatePassword(body.password);
      if (issues.length) {
        throw new AppError('WEAK_PASSWORD', 422, issues[0]!.message, issues);
      }
    } else {
      temporaryPassword = newTempPassword();
    }
    const password = body.password ?? temporaryPassword!;
    const passwordHash = await hashPassword(password);

    const phone = body.phone ? normalizePhone(body.phone, config.WHATSAPP_DEFAULT_COUNTRY_CODE) : null;
    const defaultLocationId = body.defaultLocationId ?? locationIds[0]!;
    if (!locationIds.includes(defaultLocationId)) {
      throw new AppError('INVALID_LOCATIONS', 422, 'La sucursal predeterminada debe estar asignada.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (username, password_hash, full_name, role_id, phone,
                            must_change_password, whatsapp_alerts_enabled)
         VALUES ($1, $2, $3,
                 (SELECT id FROM roles WHERE code = $4),
                 $5, $6, $7)
         RETURNING id`,
        [
          body.username,
          passwordHash,
          body.fullName,
          body.role,
          phone,
          Boolean(temporaryPassword),
          body.whatsappAlertsEnabled ?? true,
        ],
      );
      const userId = inserted.rows[0]!.id;

      await client.query(
        `INSERT INTO user_locations (user_id, location_id, is_default)
         SELECT $1, x.location_id, x.location_id = $3::uuid
           FROM unnest($2::uuid[]) AS x(location_id)`,
        [userId, locationIds, defaultLocationId],
      );

      await client.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'USER_CREATED', 'user', $2, $3::jsonb, $4)`,
        [
          request.authUser.id,
          userId,
          JSON.stringify({ username: body.username, role: body.role, locationIds }),
          request.id,
        ],
      );

      await client.query('COMMIT');
      reply.status(201);
      return {
        user: await fetchUser(pool, userId),
        temporaryPassword,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch('/v1/users/:id', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateUserSchema.parse(request.body ?? {});

    const current = await fetchUser(pool, id);
    if (id === request.authUser.id && body.isActive === false) {
      throw new AppError('CANNOT_DISABLE_SELF', 422, 'No puedes desactivar tu propia cuenta.');
    }
    if (id === request.authUser.id && body.role && body.role !== 'MANAGER') {
      throw new AppError('CANNOT_DEMOTE_SELF', 422, 'No puedes quitarte el rol de Jefe.');
    }

    const nextRole = body.role ?? current.role;
    const nextLocations = body.locationIds ?? current.locations.map((location) => location.id);
    const locationIds = await assertLocations(pool, nextLocations, nextRole);

    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (body.fullName !== undefined) push('full_name', body.fullName);
    if (body.isActive !== undefined) push('is_active', body.isActive);
    let markOptIn = false;
    if (body.whatsappAlertsEnabled !== undefined) {
      push('whatsapp_alerts_enabled', body.whatsappAlertsEnabled);
      if (body.whatsappAlertsEnabled) markOptIn = true;
    }
    if (body.phone !== undefined) {
      const normalizedPhone = body.phone
        ? normalizePhone(body.phone, config.WHATSAPP_DEFAULT_COUNTRY_CODE)
        : null;
      push('phone', normalizedPhone);
      if (normalizedPhone) markOptIn = true;
    }
    if (markOptIn) sets.push('whatsapp_opt_in_at = now()');
    if (body.role !== undefined) {
      values.push(body.role);
      sets.push(`role_id = (SELECT id FROM roles WHERE code = $${values.length})`);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (sets.length > 0) {
        values.push(id);
        await client.query(
          `UPDATE users SET ${sets.join(', ')} WHERE id = $${values.length}`,
          values,
        );
      }

      if (body.locationIds !== undefined || body.role !== undefined) {
        const currentDefault = current.locations.find((location) => location.isDefault)?.id;
        const defaultLocationId =
          body.defaultLocationId && locationIds.includes(body.defaultLocationId)
            ? body.defaultLocationId
            : currentDefault && locationIds.includes(currentDefault)
              ? currentDefault
              : locationIds[0]!;

        await client.query('DELETE FROM user_locations WHERE user_id = $1', [id]);
        await client.query(
          `INSERT INTO user_locations (user_id, location_id, is_default)
           SELECT $1, x.location_id, x.location_id = $3::uuid
             FROM unnest($2::uuid[]) AS x(location_id)`,
          [id, locationIds, defaultLocationId],
        );
      }

      if (body.isActive === false || body.role !== undefined) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [id],
        );
      }

      await client.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'USER_UPDATED', 'user', $2, $3::jsonb, $4)`,
        [request.authUser.id, id, JSON.stringify(body), request.id],
      );

      await client.query('COMMIT');
      return fetchUser(pool, id);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post('/v1/users/:id/reset-password', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const target = await fetchUser(pool, id);
    const temporaryPassword = newTempPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE users
            SET password_hash = $2,
                must_change_password = true,
                failed_login_attempts = 0,
                locked_until = NULL
          WHERE id = $1`,
        [id, passwordHash],
      );
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [id],
      );
      await client.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'PASSWORD_RESET', 'user', $2, '{}'::jsonb, $3)`,
        [request.authUser.id, id, request.id],
      );
      await client.query('COMMIT');
      return { user: { ...target, username: target.username }, temporaryPassword };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}
