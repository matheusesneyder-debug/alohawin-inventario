import { setTimeout as sleep } from 'node:timers/promises';
import type { Pool } from 'pg';
import { runShiftAudit } from '../audits/run-shift-audit.js';
import {
  sendAuditPush,
  sendManagerNotice,
  type PushAlert,
} from './push.js';
import {
  queueWhatsAppForAudit,
  queueWhatsAppNoBaseline,
  type WhatsAppConfig,
} from './whatsapp.js';

/**
 * Worker del outbox.
 *
 * El sello de un reporte y la creación de alertas escriben en
 * notification_outbox dentro de la misma transacción. Este worker reclama
 * eventos con FOR UPDATE SKIP LOCKED, ejecuta la auditoría o el push y
 * aplica backoff si algo falla.
 *
 * En Cloud Run debe correr con min-instances=1, o ser invocado por
 * Cloud Tasks después de cada sello para latencia mínima.
 */

const MAX_ATTEMPTS = 5;

interface OutboxRow {
  id: string;
  event_type: string;
  aggregate_id: string | null;
  payload: Record<string, unknown>;
  attempts: number;
}

interface ReportRow {
  report_type: string;
  location_id: string;
  business_date: string;
}

interface AlertRow {
  id: string;
  beverage_name: string;
  kind: PushAlert['kind'];
  expected_qty: number;
  counted_qty: number;
  difference_qty: number;
  severity: PushAlert['severity'];
  location_id: string;
  gap_days: number;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

async function handleReportSealed(pool: Pool, row: OutboxRow): Promise<void> {
  const reportId =
    asString(row.payload.reportId) ??
    asString(row.payload.report_id) ??
    row.aggregate_id;

  if (!reportId) throw new Error('REPORT_SEALED sin reportId');

  const reportResult = await pool.query<ReportRow>(
    `SELECT report_type, location_id, business_date::text
       FROM inventory_reports
      WHERE id = $1`,
    [reportId],
  );
  const report = reportResult.rows[0];
  if (!report) throw new Error(`Reporte ${reportId} no encontrado`);

  if (report.report_type === 'OPENING') {
    await runShiftAudit(pool, reportId);
    return;
  }

  if (report.report_type === 'CLOSING') {
    // Un cierre puede llegar después de la apertura del día siguiente
    // (sincronización offline). Se auditan las aperturas pendientes.
    const openings = await pool.query<{ id: string }>(
      `SELECT o.id
         FROM inventory_reports o
         LEFT JOIN shift_audits sa ON sa.opening_report_id = o.id
        WHERE o.location_id = $1
          AND o.report_type = 'OPENING'
          AND o.status = 'SEALED'
          AND o.business_date > $2::date
          AND o.business_date <= $2::date + 7
          AND sa.id IS NULL
        ORDER BY o.business_date`,
      [report.location_id, report.business_date],
    );

    for (const opening of openings.rows) {
      await runShiftAudit(pool, opening.id);
    }
  }
}

async function handleAlertsCreated(
  pool: Pool,
  row: OutboxRow,
  whatsapp?: WhatsAppConfig,
): Promise<void> {
  const auditId =
    asString(row.payload.auditId) ??
    asString(row.payload.audit_id) ??
    row.aggregate_id;

  if (!auditId) throw new Error('ALERTS_CREATED sin auditId');

  const alertsResult = await pool.query<AlertRow>(
    `SELECT da.id,
            b.name AS beverage_name,
            da.kind,
            da.expected_qty::float8,
            da.counted_qty::float8,
            da.difference_qty::float8,
            da.severity,
            sa.location_id,
            sa.gap_days
       FROM discrepancy_alerts da
       JOIN shift_audits sa ON sa.id = da.audit_id
       JOIN beverages b ON b.id = da.beverage_id
      WHERE da.audit_id = $1
        AND da.status <> 'DISMISSED'
      ORDER BY da.id`,
    [auditId],
  );

  if (!alertsResult.rowCount) return;

  if (whatsapp) {
    // La cola de WhatsApp es independiente de FCM: si Meta falla, la push
    // ya encolada sigue su curso y el worker de WhatsApp reintenta aparte.
    try {
      await queueWhatsAppForAudit(pool, auditId, whatsapp);
    } catch (error) {
      console.error('[outbox] no se pudo encolar WhatsApp', error);
    }
  }

  const first = alertsResult.rows[0]!;
  const summary = await sendAuditPush(pool, {
    auditId,
    locationId: first.location_id,
    gapDays: first.gap_days,
    alerts: alertsResult.rows.map((alert) => ({
      id: alert.id,
      beverageName: alert.beverage_name,
      kind: alert.kind,
      expectedQty: alert.expected_qty,
      countedQty: alert.counted_qty,
      differenceQty: alert.difference_qty,
      severity: alert.severity,
    })),
  });

  if (summary.failed > 0) {
    throw new Error(`FCM falló en ${summary.failed} entrega(s); se reintentará`);
  }
}

async function handleNoBaseline(
  pool: Pool,
  row: OutboxRow,
  whatsapp?: WhatsAppConfig,
): Promise<void> {
  const auditId =
    asString(row.payload.auditId) ??
    asString(row.payload.audit_id) ??
    row.aggregate_id;
  const locationId =
    asString(row.payload.locationId) ?? asString(row.payload.location_id);

  if (!auditId || !locationId) {
    throw new Error('AUDIT_NO_BASELINE sin auditId/locationId');
  }

  if (whatsapp) {
    try {
      await queueWhatsAppNoBaseline(pool, auditId, locationId, whatsapp);
    } catch (error) {
      console.error('[outbox] no se pudo encolar WhatsApp (sin línea base)', error);
    }
  }

  const summary = await sendManagerNotice(pool, {
    auditId,
    locationId,
    title: 'Revisa el cierre de ayer',
    body: 'No hay cierre de ayer para comparar la apertura de hoy. Revisa si faltó registrar el cierre.',
    severity: 'MEDIUM',
    deepLink: `alohawin://alertas/${auditId}`,
  });

  if (summary.failed > 0) {
    throw new Error(`FCM falló en ${summary.failed} entrega(s); se reintentará`);
  }
}

/**
 * Procesa como máximo un evento. Devuelve true si procesó algo.
 */
export async function processOutboxOnce(
  pool: Pool,
  whatsapp?: WhatsAppConfig,
): Promise<boolean> {
  // Recupera eventos que quedaron atascados si el worker murió a mitad.
  await pool.query(
    `UPDATE notification_outbox
        SET status = 'PENDING', available_at = now()
      WHERE status = 'PROCESSING'
        AND locked_at < now() - interval '5 minutes'`,
  );

  const claimed = await pool.query<OutboxRow>(
    `UPDATE notification_outbox o
        SET status = 'PROCESSING',
            attempts = o.attempts + 1,
            locked_at = now()
      WHERE o.id = (
        SELECT id
          FROM notification_outbox
         WHERE status = 'PENDING'
           AND available_at <= now()
         ORDER BY id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING o.id, o.event_type, o.aggregate_id, o.payload, o.attempts`,
  );

  const row = claimed.rows[0];
  if (!row) return false;

  try {
    switch (row.event_type) {
      case 'REPORT_SEALED':
        await handleReportSealed(pool, row);
        break;
      case 'ALERTS_CREATED':
        await handleAlertsCreated(pool, row, whatsapp);
        break;
      case 'AUDIT_NO_BASELINE':
        await handleNoBaseline(pool, row, whatsapp);
        break;
      default:
        // Evento desconocido: se marca como fallido para no bloquear la cola.
        throw new Error(`Evento de outbox desconocido: ${row.event_type}`);
    }

    await pool.query(
      `UPDATE notification_outbox
          SET status = 'DONE', processed_at = now(), last_error = NULL
        WHERE id = $1`,
      [row.id],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (row.attempts >= MAX_ATTEMPTS) {
      await pool.query(
        `UPDATE notification_outbox
            SET status = 'FAILED', last_error = $2
          WHERE id = $1`,
        [row.id, message],
      );
    } else {
      // 15 s, 30 s, 60 s, 120 s…
      const delaySeconds = Math.min(15 * 2 ** (row.attempts - 1), 300);
      await pool.query(
        `UPDATE notification_outbox
            SET status = 'PENDING',
                available_at = now() + make_interval(secs => $2),
                last_error = $3
          WHERE id = $1`,
        [row.id, delaySeconds, message],
      );
    }
  }

  return true;
}

export async function startOutboxWorker(
  pool: Pool,
  options: { idleMs?: number; signal?: AbortSignal; whatsapp?: WhatsAppConfig } = {},
): Promise<void> {
  const idleMs = options.idleMs ?? 5_000;

  while (!options.signal?.aborted) {
    const processed = await processOutboxOnce(pool, options.whatsapp);
    if (!processed) {
      await sleep(idleMs, undefined, { signal: options.signal }).catch(() => undefined);
    }
  }
}
