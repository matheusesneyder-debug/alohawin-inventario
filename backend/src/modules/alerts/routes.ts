import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { resolveLocation } from '../../lib/access.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';

interface AlertRow {
  id: string;
  audit_id: string;
  location_id: string;
  location_name: string;
  business_date: string;
  beverage_id: string;
  beverage_name: string;
  sku: string;
  expected_qty: string;
  counted_qty: string;
  difference_qty: string;
  kind: string;
  severity: string;
  status: string;
  message: string;
  created_at: Date;
  resolved_at: Date | null;
  resolution_note: string | null;
}

function mapAlert(row: AlertRow) {
  return {
    id: row.id,
    auditId: row.audit_id,
    locationId: row.location_id,
    locationName: row.location_name,
    businessDate: row.business_date,
    beverageId: row.beverage_id,
    beverageName: row.beverage_name,
    sku: row.sku,
    expectedQty: Number(row.expected_qty),
    countedQty: Number(row.counted_qty),
    differenceQty: Number(row.difference_qty),
    kind: row.kind,
    severity: row.severity,
    status: row.status,
    message: row.message,
    createdAt: row.created_at.toISOString(),
    resolvedAt: row.resolved_at ? row.resolved_at.toISOString() : null,
    resolutionNote: row.resolution_note,
  };
}

const ALERT_SELECT = `
  SELECT da.id, da.audit_id, sa.location_id, l.name AS location_name,
         sa.business_date::text, da.beverage_id, b.name AS beverage_name,
         b.sku::text AS sku, da.expected_qty::text, da.counted_qty::text,
         da.difference_qty::text, da.kind, da.severity, da.status, da.message,
         da.created_at, da.resolved_at, da.resolution_note
    FROM discrepancy_alerts da
    JOIN shift_audits sa ON sa.id = da.audit_id
    JOIN locations l ON l.id = sa.location_id
    JOIN beverages b ON b.id = da.beverage_id
`;

async function loadAlert(deps: AppDeps, id: string, authUser: Parameters<typeof resolveLocation>[1]) {
  const result = await deps.pool.query<AlertRow>(`${ALERT_SELECT} WHERE da.id = $1`, [id]);
  const row = result.rows[0];
  if (!row) throw new AppError('ALERT_NOT_FOUND', 404, 'La alerta no existe.');
  await resolveLocation(deps.pool, authUser, row.location_id);
  return row;
}

export function registerAlertRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool } = deps;
  const managerOnly = { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] };

  app.get('/v1/alerts', managerOnly, async (request) => {
    const query = z
      .object({
        locationId: z.string().uuid().optional(),
        status: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED']).optional(),
        severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(30),
        cursor: z.string().uuid().optional(),
      })
      .parse(request.query ?? {});

    const locationId = await resolveLocation(pool, request.authUser, query.locationId);
    const values: unknown[] = [locationId];
    const conditions = ['sa.location_id = $1'];

    if (query.status) {
      values.push(query.status);
      conditions.push(`da.status = $${values.length}`);
    }
    if (query.severity) {
      values.push(query.severity);
      conditions.push(`da.severity = $${values.length}`);
    }
    if (query.cursor) {
      values.push(query.cursor);
      conditions.push(`da.id < $${values.length}`);
    }
    values.push(query.limit);

    const result = await pool.query<AlertRow>(
      `${ALERT_SELECT}
        WHERE ${conditions.join(' AND ')}
        ORDER BY da.created_at DESC, da.id DESC
        LIMIT $${values.length}`,
      values,
    );

    const counts = await pool.query<{ status: string; total: string }>(
      `SELECT da.status, COUNT(*)::text AS total
         FROM discrepancy_alerts da
         JOIN shift_audits sa ON sa.id = da.audit_id
        WHERE sa.location_id = $1
        GROUP BY da.status`,
      [locationId],
    );

    return {
      alerts: result.rows.map(mapAlert),
      nextCursor: result.rowCount === query.limit ? result.rows.at(-1)?.id ?? null : null,
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, Number(row.total)])),
    };
  });

  app.get('/v1/alerts/:id', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const row = await loadAlert(deps, id, request.authUser);

    const audit = await pool.query(
      `SELECT sa.id, sa.business_date::text, sa.gap_days,
              sa.expected_total::float8, sa.counted_total::float8,
              sa.difference_total::float8, sa.result,
              op.id AS opening_id, cl.id AS closing_id
         FROM shift_audits sa
         JOIN inventory_reports op ON op.id = sa.opening_report_id
         LEFT JOIN inventory_reports cl ON cl.id = sa.closing_report_id
        WHERE sa.id = $1`,
      [row.audit_id],
    );

    return {
      alert: mapAlert(row),
      audit: audit.rows[0] ?? null,
      actionHint:
        row.kind === 'SHORTAGE'
          ? 'Revisa el cierre y la apertura; si no hay explicación, pide un reconteo.'
          : 'Confirma si hubo una entrada no registrada o un error de conteo.',
    };
  });

  app.post('/v1/alerts/:id/acknowledge', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        note: z.string().trim().max(500).optional(),
        requestRecount: z.boolean().default(false),
      })
      .parse(request.body ?? {});
    const row = await loadAlert(deps, id, request.authUser);

    if (!['OPEN', 'ACKNOWLEDGED'].includes(row.status)) {
      throw new AppError('ALERT_CLOSED', 409, 'Esta alerta ya está cerrada.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE discrepancy_alerts
            SET status = 'ACKNOWLEDGED',
                acknowledged_by = $2,
                acknowledged_at = now(),
                resolution_note = COALESCE($3, resolution_note)
          WHERE id = $1`,
        [id, request.authUser.id, body.note ?? null],
      );

      let auditRequestId: string | null = null;
      if (body.requestRecount) {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO special_audit_requests
             (location_id, requested_by, scope, instructions, status)
           VALUES ($1, $2, $3::jsonb, $4, 'PENDING')
           RETURNING id`,
          [
            row.location_id,
            request.authUser.id,
            JSON.stringify({ mode: 'BEVERAGE', beverageId: row.beverage_id }),
            `Reconteo solicitado: ${row.beverage_name}. ${body.note ?? ''}`.trim(),
          ],
        );
        auditRequestId = inserted.rows[0]!.id;
      }

      await client.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'ALERT_ACKNOWLEDGED', 'discrepancy_alert', $2, $3::jsonb, $4)`,
        [
          request.authUser.id,
          id,
          JSON.stringify({ note: body.note ?? null, auditRequestId }),
          request.id,
        ],
      );
      await client.query('COMMIT');

      return { ok: true, status: 'ACKNOWLEDGED', auditRequestId };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.post('/v1/alerts/:id/resolve', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ note: z.string().trim().min(3).max(500) }).parse(request.body ?? {});
    const row = await loadAlert(deps, id, request.authUser);
    if (row.status === 'RESOLVED' || row.status === 'DISMISSED') {
      throw new AppError('ALERT_CLOSED', 409, 'Esta alerta ya está cerrada.');
    }

    await pool.query(
      `UPDATE discrepancy_alerts
          SET status = 'RESOLVED',
              resolved_by = $2,
              resolved_at = now(),
              resolution_note = $3
        WHERE id = $1`,
      [id, request.authUser.id, body.note],
    );
    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'ALERT_RESOLVED', 'discrepancy_alert', $2, $3::jsonb, $4)`,
      [request.authUser.id, id, JSON.stringify({ note: body.note }), request.id],
    );

    return { ok: true, status: 'RESOLVED' };
  });

  app.post('/v1/alerts/:id/dismiss', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ reason: z.string().trim().min(3).max(500) }).parse(request.body ?? {});
    const row = await loadAlert(deps, id, request.authUser);
    if (row.status === 'RESOLVED' || row.status === 'DISMISSED') {
      throw new AppError('ALERT_CLOSED', 409, 'Esta alerta ya está cerrada.');
    }

    await pool.query(
      `UPDATE discrepancy_alerts
          SET status = 'DISMISSED',
              resolved_by = $2,
              resolved_at = now(),
              resolution_note = $3
        WHERE id = $1`,
      [id, request.authUser.id, body.reason],
    );
    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'ALERT_DISMISSED', 'discrepancy_alert', $2, $3::jsonb, $4)`,
      [request.authUser.id, id, JSON.stringify({ reason: body.reason }), request.id],
    );

    return { ok: true, status: 'DISMISSED' };
  });
}
