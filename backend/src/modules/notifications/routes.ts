import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { resolveLocation } from '../../lib/access.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';

export function registerNotificationRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  auth: AuthService,
): void {
  const { pool, config } = deps;

  app.get('/v1/notifications', { preHandler: auth.authenticate }, async (request) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        unreadOnly: z.enum(['true', 'false']).default('false'),
      })
      .parse(request.query ?? {});

    const result = await pool.query<{
      channel: string;
      id: string;
      alert_id: string | null;
      audit_id: string | null;
      title: string;
      body: string;
      deep_link: string | null;
      severity: string;
      status: string;
      created_at: Date;
      read_at: Date | null;
    }>(
      `SELECT channel, id, alert_id, audit_id, title, body, deep_link,
              severity, status, created_at, read_at
         FROM v_notification_inbox
        WHERE recipient_id = $1
          AND ($2::boolean = false OR read_at IS NULL)
        ORDER BY created_at DESC
        LIMIT $3`,
      [request.authUser.id, query.unreadOnly === 'true', query.limit],
    );

    const unread = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
         FROM v_notification_inbox
        WHERE recipient_id = $1 AND read_at IS NULL`,
      [request.authUser.id],
    );

    return {
      notifications: result.rows.map((row) => ({
        channel: row.channel,
        id: row.id,
        alertId: row.alert_id,
        auditId: row.audit_id,
        title: row.title,
        body: row.body,
        deepLink: row.deep_link,
        severity: row.severity,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        readAt: row.read_at ? row.read_at.toISOString() : null,
      })),
      unread: Number(unread.rows[0]?.total ?? 0),
    };
  });

  app.post(
    '/v1/notifications/:id/read',
    { preHandler: auth.authenticate },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ channel: z.enum(['PUSH', 'WHATSAPP']).default('PUSH') })
        .parse(request.body ?? {});

      const table = body.channel === 'WHATSAPP' ? 'whatsapp_deliveries' : 'push_deliveries';
      const updated = await pool.query(
        `UPDATE ${table}
            SET read_at = COALESCE(read_at, now())
          WHERE id = $1 AND recipient_id = $2
          RETURNING id`,
        [id, request.authUser.id],
      );
      if (!updated.rowCount) {
        throw new AppError('NOTIFICATION_NOT_FOUND', 404, 'La notificación no existe.');
      }
      return { ok: true };
    },
  );

  app.post('/v1/devices/push-token', { preHandler: auth.authenticate }, async (request) => {
    const body = z
      .object({
        token: z.string().trim().min(20).max(4096),
        platform: z.enum(['android', 'ios', 'web']),
        deviceId: z.string().trim().min(1).max(120),
        appVersion: z.string().trim().max(40).optional(),
        notificationsEnabled: z.boolean().default(true),
      })
      .parse(request.body ?? {});

    await pool.query(
      `INSERT INTO device_tokens
         (user_id, fcm_token, platform, device_id, app_version, notifications_enabled, is_active, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, true, now())
       ON CONFLICT (fcm_token) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             platform = EXCLUDED.platform,
             device_id = EXCLUDED.device_id,
             app_version = EXCLUDED.app_version,
             notifications_enabled = EXCLUDED.notifications_enabled,
             is_active = true,
             last_seen_at = now()`,
      [
        request.authUser.id,
        body.token,
        body.platform,
        body.deviceId,
        body.appVersion ?? null,
        body.notificationsEnabled,
      ],
    );

    return { ok: true };
  });

  app.delete('/v1/devices/push-token', { preHandler: auth.authenticate }, async (request) => {
    const body = z.object({ token: z.string().trim().min(1).max(4096) }).parse(request.body ?? {});
    await pool.query(
      `UPDATE device_tokens
          SET is_active = false
        WHERE fcm_token = $1 AND user_id = $2`,
      [body.token, request.authUser.id],
    );
    return { ok: true };
  });

  app.get('/v1/whatsapp/recipients', { preHandler: auth.authenticate }, async (request) => {
    const query = z
      .object({ locationId: z.string().uuid().optional() })
      .parse(request.query ?? {});

    const values: unknown[] = [];
    const conditions = [
      `r.code = 'MANAGER'`,
      'u.is_active',
      'u.phone IS NOT NULL',
      `u.phone <> ''`,
    ];

    if (request.authUser.role === 'EMPLOYEE') {
      const locationId = await resolveLocation(pool, request.authUser, query.locationId);
      values.push(locationId);
      conditions.push(`EXISTS (
        SELECT 1 FROM user_locations ul
         WHERE ul.user_id = u.id AND ul.location_id = $${values.length}
      )`);
    } else if (query.locationId) {
      const locationId = await resolveLocation(pool, request.authUser, query.locationId);
      values.push(locationId);
      conditions.push(`EXISTS (
        SELECT 1 FROM user_locations ul
         WHERE ul.user_id = u.id AND ul.location_id = $${values.length}
      )`);
    }

    const result = await pool.query<{ id: string; full_name: string; phone: string }>(
      `SELECT u.id, u.full_name, u.phone
         FROM users u
         JOIN roles r ON r.id = u.role_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY u.full_name`,
      values,
    );

    return {
      recipients: result.rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        phone: row.phone,
        waPhone: row.phone.replace(/\D/g, ''),
      })),
    };
  });

  app.get(
    '/v1/whatsapp/status',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async () => {
      const counts = await pool.query<{ status: string; total: string }>(
        `SELECT status, COUNT(*)::text AS total
           FROM whatsapp_deliveries
          GROUP BY status`,
      );
      const recent = await pool.query<{
        id: string;
        phone_e164: string;
        status: string;
        severity: string;
        template_name: string;
        attempts: number;
        last_error: string | null;
        created_at: Date;
        sent_at: Date | null;
      }>(
        `SELECT id, phone_e164, status, severity, template_name, attempts,
                last_error, created_at, sent_at
           FROM whatsapp_deliveries
          ORDER BY created_at DESC
          LIMIT 20`,
      );

      return {
        enabled: config.WHATSAPP_ENABLED,
        dryRun: config.WHATSAPP_DRY_RUN,
        configured: Boolean(config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN),
        template: config.WHATSAPP_TEMPLATE_NAME,
        language: config.WHATSAPP_TEMPLATE_LANGUAGE,
        minSeverity: config.WHATSAPP_MIN_SEVERITY,
        counts: Object.fromEntries(counts.rows.map((row) => [row.status, Number(row.total)])),
        recent: recent.rows.map((row) => ({
          id: row.id,
          phone: row.phone_e164,
          status: row.status,
          severity: row.severity,
          template: row.template_name,
          attempts: row.attempts,
          lastError: row.last_error,
          createdAt: row.created_at.toISOString(),
          sentAt: row.sent_at ? row.sent_at.toISOString() : null,
        })),
      };
    },
  );
}
