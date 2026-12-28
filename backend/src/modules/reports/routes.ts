import { createPublicKey, verify as verifySignature } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { resolveLocation } from '../../lib/access.js';
import type { AuthService } from '../../lib/auth-service.js';
import { sha256Hex, canonicalJson } from '../../lib/canonical-json.js';
import { AppError } from '../../lib/errors.js';
import type { AuthUser } from '../../types.js';
import { sealReport, sealReportSchema } from './seal-report.js';

const listQuerySchema = z.object({
  locationId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  type: z.enum(['OPENING', 'ENTRY', 'CLOSING', 'SPECIAL_AUDIT']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().uuid().optional(),
});

interface ReportSummaryRow {
  id: string;
  report_type: string;
  status: string;
  business_date: string;
  sealed_at: Date | null;
  content_hash: string | null;
  employee_id: string;
  employee_name: string;
  items_count: number;
  total_units: string;
}

function mapReportSummary(row: ReportSummaryRow) {
  return {
    id: row.id,
    type: row.report_type,
    status: row.status,
    businessDate: row.business_date,
    sealedAt: row.sealed_at ? row.sealed_at.toISOString() : null,
    contentHash: row.content_hash,
    employee: { id: row.employee_id, fullName: row.employee_name },
    itemsCount: row.items_count,
    totalUnits: Number(row.total_units),
  };
}

const REPORT_SUMMARY_SELECT = `
  SELECT r.id, r.report_type, r.status, r.business_date::text,
         r.sealed_at, r.content_hash, r.employee_id,
         u.full_name AS employee_name,
         COUNT(ri.id)::int AS items_count,
         COALESCE(SUM(ri.quantity), 0)::text AS total_units
    FROM inventory_reports r
    JOIN users u ON u.id = r.employee_id
    LEFT JOIN report_items ri ON ri.report_id = r.id
`;

async function canAccessReport(
  deps: AppDeps,
  reportId: string,
  user: AuthUser,
) {
  const result = await deps.pool.query<{ location_id: string; employee_id: string }>(
    'SELECT location_id, employee_id FROM inventory_reports WHERE id = $1',
    [reportId],
  );
  const row = result.rows[0];
  if (!row) throw new AppError('REPORT_NOT_FOUND', 404, 'El reporte no existe.');
  if (user.role === 'EMPLOYEE' && row.employee_id !== user.id) {
    throw new AppError('REPORT_FORBIDDEN', 403, 'No puedes ver reportes de otros empleados.');
  }
  if (user.role === 'MANAGER') {
    await resolveLocation(deps.pool, user, row.location_id);
  }
  return row;
}

export function registerReportRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool, config } = deps;

  app.post('/v1/reports/seal', { preHandler: auth.authenticate }, async (request, reply) => {
    const body = sealReportSchema.parse(request.body ?? {});
    const sealed = await sealReport(pool, request.authUser.id, body, {
      privateKeyPem: config.signingPrivateKeyPem,
      keyId: config.SIGNING_KEY_ID,
      requestId: request.id,
    });
    reply.status(201);
    return sealed;
  });

  app.get('/v1/reports/status', { preHandler: auth.authenticate }, async (request) => {
    const query = z.object({ locationId: z.string().uuid().optional() }).parse(request.query ?? {});
    const locationId = await resolveLocation(pool, request.authUser, query.locationId);

    const location = await pool.query<{ id: string; name: string; timezone: string }>(
      'SELECT id, name, timezone FROM locations WHERE id = $1',
      [locationId],
    );
    const locationRow = location.rows[0]!;
    const businessDate = await pool.query<{ business_date: string }>(
      `SELECT (now() AT TIME ZONE $1::text)::date::text AS business_date`,
      [locationRow.timezone],
    );
    const date = businessDate.rows[0]!.business_date;

    const counts = await pool.query<{ report_type: string; total: string }>(
      `SELECT report_type, COUNT(*)::text AS total
         FROM inventory_reports
        WHERE location_id = $1
          AND business_date = $2::date
          AND status = 'SEALED'
        GROUP BY report_type`,
      [locationId, date],
    );
    const byType = Object.fromEntries(
      counts.rows.map((row) => [row.report_type, Number(row.total)]),
    );

    return {
      locationId,
      location: locationRow,
      businessDate: date,
      progress: {
        openingDone: (byType.OPENING ?? 0) > 0,
        closingDone: (byType.CLOSING ?? 0) > 0,
        entriesCount: byType.ENTRY ?? 0,
      },
    };
  });

  app.get('/v1/reports/today', { preHandler: auth.authenticate }, async (request) => {
    const query = z.object({ locationId: z.string().uuid().optional() }).parse(request.query ?? {});
    const locationId = await resolveLocation(pool, request.authUser, query.locationId);

    const businessDate = await pool.query<{ business_date: string }>(
      `SELECT (now() AT TIME ZONE l.timezone)::date::text AS business_date
         FROM locations l WHERE l.id = $1`,
      [locationId],
    );

    const reports = await pool.query<ReportSummaryRow>(
      `SELECT r.id, r.report_type, r.status, r.business_date::text,
              r.sealed_at, r.content_hash, r.employee_id,
              u.full_name AS employee_name,
              COUNT(ri.id)::int AS items_count,
              COALESCE(SUM(ri.quantity), 0)::text AS total_units
         FROM inventory_reports r
         JOIN users u ON u.id = r.employee_id
         LEFT JOIN report_items ri ON ri.report_id = r.id
        WHERE r.location_id = $1
          AND r.business_date = $2::date
          AND r.status = 'SEALED'
          AND ($3::boolean OR r.employee_id = $4)
        GROUP BY r.id, u.full_name
        ORDER BY r.sealed_at`,
      [locationId, businessDate.rows[0]!.business_date, request.authUser.role === 'MANAGER', request.authUser.id],
    );

    const summary = reports.rows.map(mapReportSummary);
    return {
      locationId,
      businessDate: businessDate.rows[0]!.business_date,
      opening: summary.find((report) => report.type === 'OPENING') ?? null,
      entries: summary.filter((report) => report.type === 'ENTRY'),
      closing: summary.find((report) => report.type === 'CLOSING') ?? null,
      specialAudits: summary.filter((report) => report.type === 'SPECIAL_AUDIT'),
      progress: {
        openingDone: summary.some((report) => report.type === 'OPENING'),
        closingDone: summary.some((report) => report.type === 'CLOSING'),
        entriesCount: summary.filter((report) => report.type === 'ENTRY').length,
      },
    };
  });

  app.get('/v1/reports', { preHandler: auth.authenticate }, async (request) => {
    const query = listQuerySchema.parse(request.query ?? {});
    const locationId = await resolveLocation(pool, request.authUser, query.locationId);

    const values: unknown[] = [locationId];
    const conditions = ['r.location_id = $1'];
    if (query.from) {
      values.push(query.from);
      conditions.push(`r.business_date >= $${values.length}::date`);
    }
    if (query.to) {
      values.push(query.to);
      conditions.push(`r.business_date <= $${values.length}::date`);
    }
    if (query.type) {
      values.push(query.type);
      conditions.push(`r.report_type = $${values.length}`);
    }
    if (request.authUser.role === 'EMPLOYEE') {
      values.push(request.authUser.id);
      conditions.push(`r.employee_id = $${values.length}`);
    }
    if (query.cursor) {
      values.push(query.cursor);
      conditions.push(`r.id < $${values.length}`);
    }
    values.push(query.limit);

    const result = await pool.query<ReportSummaryRow>(
      `${REPORT_SUMMARY_SELECT}
        WHERE ${conditions.join(' AND ')}
        GROUP BY r.id, u.full_name
        ORDER BY r.business_date DESC, r.sealed_at DESC
        LIMIT $${values.length}`,
      values,
    );

    return {
      reports: result.rows.map(mapReportSummary),
      nextCursor: result.rowCount === query.limit ? result.rows.at(-1)?.id ?? null : null,
    };
  });

  app.get('/v1/reports/:id', { preHandler: auth.authenticate }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await canAccessReport(deps, id, request.authUser);

    const report = await pool.query(
      `SELECT r.id, r.client_uuid, r.report_type, r.status, r.business_date::text,
              r.sealed_at, r.content_hash, r.prev_hash, r.signature, r.signature_alg,
              r.signing_key_id, r.notes, r.invoice_ref, r.device_id, r.app_version,
              r.employee_id, u.full_name AS employee_name, r.location_id, l.name AS location_name
         FROM inventory_reports r
         JOIN users u ON u.id = r.employee_id
         JOIN locations l ON l.id = r.location_id
        WHERE r.id = $1`,
      [id],
    );
    const row = report.rows[0]!;

    const items = await pool.query(
      `SELECT ri.beverage_id, b.sku::text AS sku, b.name,
              ri.quantity::float8, ri.waste_quantity::float8,
              ri.unit_label, ri.note, ri.evidence_url
         FROM report_items ri
         JOIN beverages b ON b.id = ri.beverage_id
        WHERE ri.report_id = $1
        ORDER BY b.name`,
      [id],
    );

    return {
      id: row.id,
      clientUuid: row.client_uuid,
      type: row.report_type,
      status: row.status,
      businessDate: row.business_date,
      sealedAt: row.sealed_at ? row.sealed_at.toISOString() : null,
      contentHash: row.content_hash,
      prevHash: row.prev_hash,
      signature: row.signature,
      signatureAlg: row.signature_alg,
      signatureKeyId: row.signing_key_id,
      notes: row.notes,
      invoiceRef: row.invoice_ref,
      employee: { id: row.employee_id, fullName: row.employee_name },
      location: { id: row.location_id, name: row.location_name },
      items: items.rows.map((item) => ({
        beverageId: item.beverage_id,
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        wasteQuantity: item.waste_quantity,
        unitLabel: item.unit_label,
        note: item.note,
        evidenceUrl: item.evidence_url,
      })),
    };
  });

  app.get(
    '/v1/reports/:id/verify',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      await canAccessReport(deps, id, request.authUser);

      const report = await pool.query<{
        status: string;
        sealed_at: Date | null;
        content_hash: string | null;
        prev_hash: string | null;
        signature: string | null;
        employee_id: string;
        client_uuid: string;
        location_id: string;
        report_type: string;
        business_date: string;
        audit_request_id: string | null;
        supplier_id: string | null;
        invoice_ref: string | null;
        notes: string | null;
      }>(
        `SELECT status, sealed_at, content_hash, prev_hash, signature, employee_id,
                client_uuid, location_id, report_type, business_date::text,
                audit_request_id, supplier_id, invoice_ref, notes
           FROM inventory_reports WHERE id = $1`,
        [id],
      );
      const row = report.rows[0]!;
      if (row.status !== 'SEALED' || !row.sealed_at || !row.content_hash || !row.signature) {
        throw new AppError('REPORT_NOT_SEALED', 409, 'El reporte no está sellado.');
      }

      const items = await pool.query<{
        beverage_id: string;
        quantity: string;
        waste_quantity: string;
        unit_label: string | null;
        note: string | null;
        evidence_url: string | null;
      }>(
        `SELECT beverage_id, quantity::text, waste_quantity::text, unit_label, note, evidence_url
           FROM report_items WHERE report_id = $1`,
        [id],
      );

      const core = {
        clientUuid: row.client_uuid,
        locationId: row.location_id,
        employeeId: row.employee_id,
        reportType: row.report_type,
        businessDate: row.business_date,
        sealedAt: row.sealed_at.toISOString(),
        auditRequestId: row.audit_request_id,
        supplierId: row.supplier_id,
        invoiceRef: row.invoice_ref,
        notes: row.notes,
        items: items.rows
          .map((item) => ({
            beverageId: item.beverage_id,
            quantity: Number(item.quantity),
            wasteQuantity: Number(item.waste_quantity),
            unitLabel: item.unit_label,
            note: item.note,
            evidenceUrl: item.evidence_url,
          }))
          .sort((a, b) => a.beverageId.localeCompare(b.beverageId)),
      };

      const recomputedHash = sha256Hex(canonicalJson(core));
      const payload = [
        row.prev_hash ?? 'GENESIS',
        row.content_hash,
        row.employee_id,
        row.sealed_at.toISOString(),
      ].join('|');

      let signatureValid = false;
      try {
        const publicKey = createPublicKey(config.signingPrivateKeyPem);
        signatureValid = verifySignature(
          null,
          Buffer.from(payload, 'utf8'),
          publicKey,
          Buffer.from(row.signature, 'base64'),
        );
      } catch {
        signatureValid = false;
      }

      return {
        id,
        valid: recomputedHash === row.content_hash && signatureValid,
        contentHashMatches: recomputedHash === row.content_hash,
        signatureValid,
        storedHash: row.content_hash,
        recomputedHash,
      };
    },
  );

  app.post(
    '/v1/reports/:id/void',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z.object({ reason: z.string().trim().min(5).max(500) }).parse(request.body ?? {});
      await canAccessReport(deps, id, request.authUser);

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL app.allow_void = 'on'");
        const updated = await client.query(
          `UPDATE inventory_reports SET status = 'VOIDED'
            WHERE id = $1 AND status = 'SEALED'
          RETURNING id`,
          [id],
        );
        if (!updated.rowCount) {
          throw new AppError('REPORT_NOT_SEALED', 409, 'Solo se puede anular un reporte sellado.');
        }
        await client.query(
          `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
           VALUES ($1, 'REPORT_VOIDED', 'inventory_report', $2, $3::jsonb, $4)`,
          [request.authUser.id, id, JSON.stringify({ reason: body.reason }), request.id],
        );
        await client.query('COMMIT');
        return { ok: true, status: 'VOIDED' };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );
}
