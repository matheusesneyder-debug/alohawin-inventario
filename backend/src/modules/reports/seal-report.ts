import { createPrivateKey, sign } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { canonicalJson, sha256Hex } from '../../lib/canonical-json.js';
import { AppError } from '../../lib/errors.js';

/**
 * Sellado de un reporte de inventario.
 *
 * Garantías:
 *   · El employee_id sale del JWT, nunca del body.
 *   · Un client_uuid solo puede producir un reporte (idempotencia).
 *   · El contenido se firma con Ed25519 y se encadena con el reporte anterior
 *     de la misma sucursal (prev_hash).
 *   · El trigger de PostgreSQL encola REPORT_SEALED en el outbox.
 */

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export const reportTypeSchema = z.enum([
  'OPENING',
  'ENTRY',
  'CLOSING',
  'SPECIAL_AUDIT',
]);

export type ReportType = z.infer<typeof reportTypeSchema>;

export const reportItemSchema = z.object({
  beverageId: z.string().uuid(),
  quantity: z.number().min(0).max(1_000_000),
  wasteQuantity: z.number().min(0).max(1_000_000).default(0),
  unitLabel: z.string().trim().max(40).nullish(),
  note: z.string().trim().max(240).nullish(),
  evidenceUrl: z.string().url().max(2048).nullish(),
});

export const sealReportSchema = z
  .object({
    clientUuid: z.string().uuid(),
    type: reportTypeSchema,
    locationId: z.string().uuid(),
    businessDate: z.string().regex(isoDate).optional(),
    auditRequestId: z.string().uuid().nullish(),
    supplierId: z.string().uuid().nullish(),
    invoiceRef: z.string().trim().max(80).nullish(),
    notes: z.string().trim().max(2000).nullish(),
    deviceId: z.string().trim().min(1).max(120),
    appVersion: z.string().trim().max(40),
    items: z.array(reportItemSchema).min(1).max(1_500),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (const [index, item] of value.items.entries()) {
      if (seen.has(item.beverageId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'beverageId'],
          message: 'La bebida está repetida en el reporte',
        });
      }
      seen.add(item.beverageId);

      if (item.wasteQuantity > 0 && value.type !== 'CLOSING') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'wasteQuantity'],
          message: 'Solo el cierre puede registrar mermas',
        });
      }
    }
    if (value.type === 'ENTRY' && value.items.some((item) => item.quantity <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: 'Una entrada debe tener cantidades mayores que cero',
      });
    }
    if (value.type === 'SPECIAL_AUDIT' && !value.auditRequestId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['auditRequestId'],
        message: 'La auditoría especial requiere una solicitud del jefe',
      });
    }
  });

export type SealReportInput = z.infer<typeof sealReportSchema>;

export interface SealedReport {
  id: string;
  clientUuid: string;
  status: 'SEALED';
  businessDate: string;
  sealedAt: string;
  contentHash: string;
  prevHash: string | null;
  signature: string;
  signatureAlg: string;
  signatureKeyId: string;
  employeeId: string;
}

export interface SealOptions {
  /** Clave privada Ed25519 en PEM. En producción viene de Secret Manager/KMS. */
  privateKeyPem: string;
  /** Identificador de versión de la clave, para rotación. */
  keyId: string;
  requestId?: string;
}

interface ExistingReportRow {
  id: string;
  client_uuid: string;
  employee_id: string;
  status: string;
  business_date: string;
  sealed_at: Date | null;
  content_hash: string | null;
  prev_hash: string | null;
  signature: string | null;
  signature_alg: string;
  signing_key_id: string | null;
}

function mapExisting(row: ExistingReportRow): SealedReport {
  if (
    row.status !== 'SEALED' ||
    !row.sealed_at ||
    !row.content_hash ||
    !row.signature ||
    !row.signing_key_id
  ) {
    throw new AppError(
      'REPORT_NOT_SEALED',
      409,
      'El reporte existe pero no está sellado. Contacta a soporte.',
    );
  }
  return {
    id: row.id,
    clientUuid: row.client_uuid,
    status: 'SEALED',
    businessDate: row.business_date,
    sealedAt: row.sealed_at.toISOString(),
    contentHash: row.content_hash,
    prevHash: row.prev_hash,
    signature: row.signature,
    signatureAlg: row.signature_alg,
    signatureKeyId: row.signing_key_id,
    employeeId: row.employee_id,
  };
}

export async function sealReport(
  pool: Pool,
  employeeId: string,
  rawInput: unknown,
  options: SealOptions,
): Promise<SealedReport> {
  const parsed = sealReportSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', 422, 'Revisa los datos del reporte.', parsed.error.issues);
  }
  const input = parsed.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serializa el sellado por sucursal: protege la cadena prev_hash y evita
    // dos aperturas/cierres simultáneos para el mismo día.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.locationId]);

    const location = await client.query<{ timezone: string; is_active: boolean }>(
      'SELECT timezone, is_active FROM locations WHERE id = $1',
      [input.locationId],
    );
    if (!location.rowCount || !location.rows[0]?.is_active) {
      throw new AppError('LOCATION_NOT_FOUND', 404, 'La sucursal no existe o está inactiva.');
    }

    const access = await client.query<{ role_code: string }>(
      `SELECT r.code AS role_code
         FROM user_locations ul
         JOIN users u ON u.id = ul.user_id AND u.is_active
         JOIN roles r ON r.id = u.role_id
        WHERE ul.user_id = $1 AND ul.location_id = $2`,
      [employeeId, input.locationId],
    );
    if (!access.rowCount) {
      throw new AppError('LOCATION_FORBIDDEN', 403, 'No tienes acceso a esta sucursal.');
    }
    if (access.rows[0]?.role_code !== 'EMPLOYEE') {
      throw new AppError('ROLE_FORBIDDEN', 403, 'Solo un empleado puede sellar conteos.');
    }

    // Idempotencia: el cliente puede reintentar sin miedo.
    const existing = await client.query<ExistingReportRow>(
      `SELECT id, client_uuid, employee_id, status, business_date::text,
              sealed_at, content_hash, prev_hash, signature, signature_alg, signing_key_id
         FROM inventory_reports
        WHERE client_uuid = $1`,
      [input.clientUuid],
    );
    if (existing.rowCount) {
      const row = existing.rows[0]!;
      if (row.employee_id !== employeeId) {
        throw new AppError(
          'IDEMPOTENCY_CONFLICT',
          409,
          'Este envío ya fue procesado por otro usuario.',
        );
      }
      await client.query('COMMIT');
      return mapExisting(row);
    }

    const localDateResult = await client.query<{ business_date: string }>(
      'SELECT (now() AT TIME ZONE $1::text)::date::text AS business_date',
      [location.rows[0].timezone],
    );
    const localBusinessDate = localDateResult.rows[0]!.business_date;
    const businessDate = input.businessDate ?? localBusinessDate;

    if (businessDate > localBusinessDate) {
      throw new AppError(
        'FUTURE_BUSINESS_DATE',
        422,
        'La fecha del conteo no puede ser futura.',
      );
    }

    if (input.type === 'CLOSING') {
      const opening = await client.query(
        `SELECT 1
           FROM inventory_reports
          WHERE location_id = $1
            AND business_date = $2::date
            AND report_type = 'OPENING'
            AND status = 'SEALED'`,
        [input.locationId, businessDate],
      );
      if (!opening.rowCount) {
        throw new AppError(
          'OPENING_REQUIRED',
          409,
          'Primero registra la apertura de hoy antes del cierre.',
        );
      }
    }

    let auditRequestId: string | null = null;
    if (input.type === 'SPECIAL_AUDIT') {
      auditRequestId = input.auditRequestId ?? null;
      const request = await client.query<{
        id: string;
        status: string;
        assigned_to: string | null;
      }>(
        `SELECT id, status, assigned_to
           FROM special_audit_requests
          WHERE id = $1 AND location_id = $2`,
        [auditRequestId, input.locationId],
      );
      const req = request.rows[0];
      if (!req) {
        throw new AppError('AUDIT_REQUEST_NOT_FOUND', 404, 'La auditoría solicitada no existe.');
      }
      if (!['PENDING', 'IN_PROGRESS'].includes(req.status)) {
        throw new AppError(
          'AUDIT_REQUEST_CLOSED',
          409,
          'Esta auditoría ya fue completada o cancelada.',
        );
      }
      if (req.assigned_to && req.assigned_to !== employeeId) {
        throw new AppError('AUDIT_NOT_ASSIGNED', 403, 'Esta auditoría está asignada a otro empleado.');
      }
    }

    // Valida el catálogo antes de insertar.
    const beverageIds = [...new Set(input.items.map((item) => item.beverageId))];
    const beverages = await client.query<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM beverages WHERE id = ANY($1::uuid[])',
      [beverageIds],
    );
    if (beverages.rowCount !== beverageIds.length) {
      throw new AppError('INVALID_ITEM', 422, 'Una o más bebidas no existen.');
    }
    if (beverages.rows.some((beverage) => !beverage.is_active)) {
      throw new AppError('INVALID_ITEM', 422, 'Hay bebidas inactivas en el reporte.');
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO inventory_reports
         (client_uuid, location_id, employee_id, report_type, business_date, status,
          audit_request_id, supplier_id, invoice_ref, notes, device_id, app_version)
       VALUES ($1, $2, $3, $4, $5::date, 'DRAFT', $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        input.clientUuid,
        input.locationId,
        employeeId,
        input.type,
        businessDate,
        auditRequestId,
        input.type === 'ENTRY' ? (input.supplierId ?? null) : null,
        input.type === 'ENTRY' ? (input.invoiceRef ?? null) : null,
        input.notes ?? null,
        input.deviceId,
        input.appVersion,
      ],
    );
    const reportId = inserted.rows[0]!.id;

    const itemPayload = input.items.map((item) => ({
      beverage_id: item.beverageId,
      quantity: item.quantity,
      waste_quantity: item.wasteQuantity,
      unit_label: item.unitLabel ?? null,
      note: item.note ?? null,
      evidence_url: item.evidenceUrl ?? null,
    }));

    const itemsInserted = await client.query(
      `INSERT INTO report_items
         (report_id, beverage_id, quantity, waste_quantity, unit_label, note, evidence_url)
       SELECT $1, x.beverage_id, x.quantity, x.waste_quantity,
              x.unit_label, x.note, x.evidence_url
         FROM jsonb_to_recordset($2::jsonb) AS x(
           beverage_id uuid,
           quantity numeric,
           waste_quantity numeric,
           unit_label text,
           note text,
           evidence_url text
         )`,
      [reportId, JSON.stringify(itemPayload)],
    );
    if (itemsInserted.rowCount !== input.items.length) {
      throw new AppError('INVALID_ITEM', 422, 'No se pudieron guardar todos los ítems.');
    }

    if (auditRequestId) {
      await client.query(
        `UPDATE special_audit_requests
            SET status = 'COMPLETED', completed_report_id = $2
          WHERE id = $1`,
        [auditRequestId, reportId],
      );
    }

    const prev = await client.query<{ content_hash: string }>(
      `SELECT content_hash
         FROM inventory_reports
        WHERE location_id = $1
          AND status = 'SEALED'
          AND content_hash IS NOT NULL
        ORDER BY sealed_at DESC NULLS LAST, created_at DESC, id DESC
        LIMIT 1`,
      [input.locationId],
    );
    const prevHash = prev.rows[0]?.content_hash ?? null;

    const clock = await client.query<{ ts: Date }>('SELECT clock_timestamp() AS ts');
    const sealedAt = clock.rows[0]!.ts;

    const normalizedItems = input.items
      .map((item) => ({
        beverageId: item.beverageId,
        quantity: item.quantity,
        wasteQuantity: item.wasteQuantity,
        unitLabel: item.unitLabel ?? null,
        note: item.note ?? null,
        evidenceUrl: item.evidenceUrl ?? null,
      }))
      .sort((a, b) => a.beverageId.localeCompare(b.beverageId));

    const core = {
      clientUuid: input.clientUuid,
      locationId: input.locationId,
      employeeId,
      reportType: input.type,
      businessDate,
      sealedAt: sealedAt.toISOString(),
      auditRequestId,
      supplierId: input.type === 'ENTRY' ? (input.supplierId ?? null) : null,
      invoiceRef: input.type === 'ENTRY' ? (input.invoiceRef ?? null) : null,
      notes: input.notes ?? null,
      items: normalizedItems,
    };

    const contentHash = sha256Hex(canonicalJson(core));
    const signaturePayload = [
      prevHash ?? 'GENESIS',
      contentHash,
      employeeId,
      sealedAt.toISOString(),
    ].join('|');

    // En producción: cargar y cachear la clave desde Secret Manager/KMS.
    const privateKey = createPrivateKey(options.privateKeyPem);
    const signature = sign(
      null,
      Buffer.from(signaturePayload, 'utf8'),
      privateKey,
    ).toString('base64');

    await client.query(
      `UPDATE inventory_reports
          SET status = 'SEALED',
              sealed_at = $2,
              content_hash = $3,
              prev_hash = $4,
              signature = $5,
              signing_key_id = $6
        WHERE id = $1`,
      [reportId, sealedAt, contentHash, prevHash, signature, options.keyId],
    );

    await client.query(
      `INSERT INTO audit_log
         (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'REPORT_SEALED', 'inventory_report', $2, $3::jsonb, $4)`,
      [
        employeeId,
        reportId,
        JSON.stringify({
          type: input.type,
          businessDate,
          contentHash,
          prevHash,
          keyId: options.keyId,
        }),
        options.requestId ?? null,
      ],
    );

    await client.query('COMMIT');

    return {
      id: reportId,
      clientUuid: input.clientUuid,
      status: 'SEALED',
      businessDate,
      sealedAt: sealedAt.toISOString(),
      contentHash,
      prevHash,
      signature,
      signatureAlg: 'Ed25519',
      signatureKeyId: options.keyId,
      employeeId,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);

    if (error instanceof AppError) throw error;

    const pgError = error as { code?: string; constraint?: string };
    if (pgError.code === '23505') {
      if (pgError.constraint === 'uq_reports_opening_closing_per_day') {
        throw new AppError(
          'REPORT_ALREADY_SEALED',
          409,
          'Ya existe un conteo de apertura o cierre para hoy.',
        );
      }
      if (pgError.constraint === 'uq_reports_special_per_request') {
        throw new AppError(
          'AUDIT_ALREADY_COMPLETED',
          409,
          'Esta auditoría ya tiene un reporte sellado.',
        );
      }
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        409,
        'Este envío ya fue procesado. Actualiza la pantalla.',
      );
    }
    throw error;
  } finally {
    client.release();
  }
}
