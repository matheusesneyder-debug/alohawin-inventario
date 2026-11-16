import type { Pool } from 'pg';
import { AppError } from '../../lib/errors.js';
import {
  buildAlertMessage,
  type AlertKind,
  type AlertSeverity,
} from './audit-copy.js';

/**
 * Auditoría de turnos: compara la apertura de hoy con el cierre anterior.
 *
 * Es idempotente:
 *   · shift_audits.opening_report_id es UNIQUE.
 *   · discrepancy_alerts (audit_id, beverage_id) es UNIQUE.
 *   · El evento ALERTS_CREATED usa dedupe_key.
 *
 * Se ejecuta dentro de una transacción. El envío de FCM NO ocurre aquí:
 * se encola ALERTS_CREATED y el worker de push lo procesa.
 */

export interface ComparableLine {
  beverageId: string;
  name: string;
  expected: number | null;
  counted: number | null;
  tolerance: number;
  isActive: boolean;
}

export interface Finding {
  beverageId: string;
  name: string;
  expectedQty: number;
  countedQty: number;
  differenceQty: number;
  kind: AlertKind;
  severity: AlertSeverity;
  message: string;
}

export type AuditOutcome = 'MATCH' | 'MISMATCH' | 'NO_BASELINE' | 'SKIPPED';

export interface ShiftAuditResult {
  auditId: string | null;
  result: AuditOutcome;
  alertsCreated: number;
  gapDays: number;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function severityFor(
  expected: number,
  difference: number,
  kind: AlertKind,
): AlertSeverity {
  const absolute = Math.abs(difference);
  const pct = absolute / Math.max(expected, 1);

  let severity: AlertSeverity;
  if (pct > 0.1 || absolute >= 24) severity = 'CRITICAL';
  else if (pct > 0.05 || absolute >= 12) severity = 'HIGH';
  else if (pct > 0.02 || absolute >= 4) severity = 'MEDIUM';
  else severity = 'LOW';

  if (kind === 'MISSING_COUNT' && SEVERITY_RANK[severity] < SEVERITY_RANK.HIGH) {
    return 'HIGH';
  }
  return severity;
}

/**
 * Función pura y testeable. No toca la base de datos.
 */
export function compareCounts(lines: ComparableLine[], gapDays: number): Finding[] {
  const findings: Finding[] = [];

  for (const line of lines) {
    if (!line.isActive) continue;
    if (line.expected === null) continue; // bebida nueva: no hay base de comparación

    const expected = roundQty(line.expected);

    if (line.counted === null) {
      const difference = -expected;
      const kind: AlertKind = 'MISSING_COUNT';
      const severity = severityFor(expected, difference, kind);
      findings.push({
        beverageId: line.beverageId,
        name: line.name,
        expectedQty: expected,
        countedQty: 0,
        differenceQty: difference,
        kind,
        severity,
        message: buildAlertMessage({
          beverageName: line.name,
          kind,
          expectedQty: expected,
          countedQty: 0,
          differenceQty: difference,
          severity,
          gapDays,
        }),
      });
      continue;
    }

    const counted = roundQty(line.counted);
    const difference = roundQty(counted - expected);
    if (Math.abs(difference) <= line.tolerance) continue;

    const kind: AlertKind = difference < 0 ? 'SHORTAGE' : 'SURPLUS';
    const severity = severityFor(expected, difference, kind);

    findings.push({
      beverageId: line.beverageId,
      name: line.name,
      expectedQty: expected,
      countedQty: counted,
      differenceQty: difference,
      kind,
      severity,
      message: buildAlertMessage({
        beverageName: line.name,
        kind,
        expectedQty: expected,
        countedQty: counted,
        differenceQty: difference,
        severity,
        gapDays,
      }),
    });
  }

  return findings;
}

interface OpeningRow {
  id: string;
  location_id: string;
  employee_id: string;
  business_date: string;
  sealed_at: Date;
}

interface PreviousClosingRow {
  id: string;
  business_date: string;
  employee_id: string;
  gap_days: number;
}

interface ItemRow {
  report_id: string;
  beverage_id: string;
  quantity: number;
  name: string;
  tolerance: number;
  is_active: boolean;
}

interface ExistingAuditRow {
  id: string;
  result: AuditOutcome;
  gap_days: number;
  alert_count: number;
}

async function findExistingAudit(
  client: import('pg').PoolClient,
  openingReportId: string,
): Promise<ExistingAuditRow | null> {
  const result = await client.query<ExistingAuditRow>(
    `SELECT sa.id,
            sa.result,
            sa.gap_days,
            (SELECT COUNT(*)::int FROM discrepancy_alerts da WHERE da.audit_id = sa.id)
              AS alert_count
       FROM shift_audits sa
      WHERE sa.opening_report_id = $1`,
    [openingReportId],
  );
  return result.rows[0] ?? null;
}

function toResult(row: ExistingAuditRow): ShiftAuditResult {
  return {
    auditId: row.id,
    result: row.result,
    alertsCreated: row.alert_count,
    gapDays: row.gap_days,
  };
}

export async function runShiftAudit(
  pool: Pool,
  openingReportId: string,
): Promise<ShiftAuditResult> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const openingResult = await client.query<OpeningRow>(
      `SELECT id, location_id, employee_id, business_date::text, sealed_at
         FROM inventory_reports
        WHERE id = $1
          AND report_type = 'OPENING'
          AND status = 'SEALED'`,
      [openingReportId],
    );
    const opening = openingResult.rows[0];
    if (!opening) {
      await client.query('ROLLBACK');
      return { auditId: null, result: 'SKIPPED', alertsCreated: 0, gapDays: 0 };
    }

    const existing = await findExistingAudit(client, openingReportId);
    if (existing) {
      await client.query('COMMIT');
      return toResult(existing);
    }

    const previousResult = await client.query<PreviousClosingRow>(
      `SELECT id,
              business_date::text,
              employee_id,
              ($1::date - business_date)::int AS gap_days
         FROM inventory_reports
        WHERE location_id = $2
          AND report_type = 'CLOSING'
          AND status = 'SEALED'
          AND business_date < $1::date
          AND business_date >= $1::date - 7
        ORDER BY business_date DESC, sealed_at DESC
        LIMIT 1`,
      [opening.business_date, opening.location_id],
    );
    const previous = previousResult.rows[0];

    // Sin cierre previo: no se inventan diferencias. Se registra la incidencia
    // operativa y se avisa al jefe para que revise el cierre faltante.
    if (!previous) {
      const auditInsert = await client.query<{ id: string }>(
        `INSERT INTO shift_audits
           (location_id, business_date, opening_report_id, closing_report_id,
            gap_days, expected_total, counted_total, difference_total, result)
         VALUES ($1, $2::date, $3, NULL, 0, 0, 0, 0, 'NO_BASELINE')
         ON CONFLICT (opening_report_id) DO NOTHING
         RETURNING id`,
        [opening.location_id, opening.business_date, openingReportId],
      );

      if (!auditInsert.rowCount) {
        const raced = await findExistingAudit(client, openingReportId);
        await client.query('COMMIT');
        return raced
          ? toResult(raced)
          : { auditId: null, result: 'NO_BASELINE', alertsCreated: 0, gapDays: 0 };
      }

      const auditId = auditInsert.rows[0]!.id;
      await client.query(
        `INSERT INTO notification_outbox (event_type, aggregate_id, dedupe_key, payload)
         VALUES ('AUDIT_NO_BASELINE', $1, $2, $3::jsonb)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          auditId,
          `AUDIT_NO_BASELINE:${auditId}`,
          JSON.stringify({
            auditId,
            locationId: opening.location_id,
            businessDate: opening.business_date,
            openingReportId,
          }),
        ],
      );

      await client.query('COMMIT');
      return {
        auditId,
        result: 'NO_BASELINE',
        alertsCreated: 0,
        gapDays: 0,
      };
    }

    const itemResult = await client.query<ItemRow>(
      `SELECT ri.report_id,
              ri.beverage_id,
              ri.quantity::float8 AS quantity,
              b.name,
              b.count_tolerance::float8 AS tolerance,
              b.is_active
         FROM report_items ri
         JOIN beverages b ON b.id = ri.beverage_id
        WHERE ri.report_id = ANY($1::uuid[])`,
      [[openingReportId, previous.id]],
    );

    const meta = new Map<
      string,
      { name: string; tolerance: number; isActive: boolean }
    >();
    const expectedByBeverage = new Map<string, number>();
    const countedByBeverage = new Map<string, number>();

    for (const item of itemResult.rows) {
      meta.set(item.beverage_id, {
        name: item.name,
        tolerance: item.tolerance,
        isActive: item.is_active,
      });
      if (item.report_id === previous.id) {
        expectedByBeverage.set(item.beverage_id, item.quantity);
      } else {
        countedByBeverage.set(item.beverage_id, item.quantity);
      }
    }

    const beverageIds = new Set<string>([
      ...expectedByBeverage.keys(),
      ...countedByBeverage.keys(),
    ]);

    const comparable: ComparableLine[] = [];
    for (const beverageId of beverageIds) {
      const info = meta.get(beverageId);
      if (!info) continue;
      comparable.push({
        beverageId,
        name: info.name,
        expected: expectedByBeverage.get(beverageId) ?? null,
        counted: countedByBeverage.get(beverageId) ?? null,
        tolerance: info.tolerance,
        isActive: info.isActive,
      });
    }

    const gapDays = previous.gap_days;
    const findings = compareCounts(comparable, gapDays);

    // Los totales reflejan exactamente las líneas que la auditoría evalúa:
    // bebidas activas con un cierre previo comparable.
    const auditable = comparable.filter(
      (line) => line.isActive && line.expected !== null,
    );
    const expectedTotal = auditable.reduce(
      (sum, line) => sum + (line.expected ?? 0),
      0,
    );
    const countedTotal = auditable.reduce(
      (sum, line) => sum + (line.counted ?? 0),
      0,
    );
    const differenceTotal = roundQty(countedTotal - expectedTotal);
    const result: AuditOutcome = findings.length > 0 ? 'MISMATCH' : 'MATCH';

    const auditInsert = await client.query<{ id: string }>(
      `INSERT INTO shift_audits
         (location_id, business_date, opening_report_id, closing_report_id,
          gap_days, expected_total, counted_total, difference_total, result)
       VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (opening_report_id) DO NOTHING
       RETURNING id`,
      [
        opening.location_id,
        opening.business_date,
        openingReportId,
        previous.id,
        gapDays,
        expectedTotal,
        countedTotal,
        differenceTotal,
        result,
      ],
    );

    if (!auditInsert.rowCount) {
      const raced = await findExistingAudit(client, openingReportId);
      await client.query('COMMIT');
      return raced
        ? toResult(raced)
        : { auditId: null, result, alertsCreated: 0, gapDays };
    }

    const auditId = auditInsert.rows[0]!.id;
    const alertIds: string[] = [];
    let maxSeverity: AlertSeverity = 'LOW';

    for (const finding of findings) {
      if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[maxSeverity]) {
        maxSeverity = finding.severity;
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO discrepancy_alerts
           (audit_id, beverage_id, expected_qty, counted_qty,
            kind, severity, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (audit_id, beverage_id) DO NOTHING
         RETURNING id`,
        [
          auditId,
          finding.beverageId,
          finding.expectedQty,
          finding.countedQty,
          finding.kind,
          finding.severity,
          finding.message,
        ],
      );
      if (inserted.rows[0]) alertIds.push(inserted.rows[0].id);
    }

    if (alertIds.length > 0) {
      await client.query(
        `INSERT INTO notification_outbox (event_type, aggregate_id, dedupe_key, payload)
         VALUES ('ALERTS_CREATED', $1, $2, $3::jsonb)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          auditId,
          `ALERTS_CREATED:${auditId}`,
          JSON.stringify({
            auditId,
            locationId: opening.location_id,
            openingReportId,
            closingReportId: previous.id,
            alertIds,
            severity: maxSeverity,
            gapDays,
          }),
        ],
      );
    }

    await client.query('COMMIT');
    return {
      auditId,
      result,
      alertsCreated: alertIds.length,
      gapDays,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw error;
  } finally {
    client.release();
  }
}
