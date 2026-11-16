import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { resolveLocation } from '../../lib/access.js';
import type { AuthService } from '../../lib/auth-service.js';

export function registerDashboardRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool } = deps;

  app.get(
    '/v1/dashboard',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request) => {
      const query = z
        .object({
          locationId: z.string().uuid().optional(),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(request.query ?? {});

      const locationId = await resolveLocation(pool, request.authUser, query.locationId);

      const location = await pool.query<{
        id: string;
        name: string;
        timezone: string;
        currency: string;
      }>('SELECT id, name, timezone, currency FROM locations WHERE id = $1', [locationId]);

      const today = await pool.query<{ business_date: string }>(
        `SELECT (now() AT TIME ZONE $1::text)::date::text AS business_date`,
        [location.rows[0]!.timezone],
      );
      const businessDate = query.date ?? today.rows[0]!.business_date;

      const [sales, stock, alerts, team, reports, week] = await Promise.all([
        pool.query<{
          beverage_id: string;
          name: string;
          estimated_sold_qty: string | null;
          opening_qty: string | null;
          entries_qty: string | null;
          closing_qty: string | null;
        }>(
          `SELECT f.beverage_id, b.name, f.estimated_sold_qty::text,
                  f.opening_qty::text, f.entries_qty::text, f.closing_qty::text
             FROM v_daily_beverage_flow f
             JOIN beverages b ON b.id = f.beverage_id
            WHERE f.location_id = $1 AND f.business_date = $2::date
            ORDER BY f.estimated_sold_qty DESC NULLS LAST`,
          [locationId, businessDate],
        ),
        pool.query<{ status: string; total: string }>(
          `SELECT status, COUNT(*)::text AS total
             FROM v_stock_status
            WHERE location_id = $1
            GROUP BY status`,
          [locationId],
        ),
        pool.query<{
          id: string;
          beverage_name: string;
          severity: string;
          status: string;
          message: string;
          created_at: Date;
        }>(
          `SELECT id, beverage_name, severity, status, message, created_at
             FROM v_alert_inbox
            WHERE location_id = $1
              AND status IN ('OPEN', 'ACKNOWLEDGED')
            ORDER BY
              CASE severity WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2
                            WHEN 'MEDIUM' THEN 3 ELSE 4 END,
              created_at DESC
            LIMIT 5`,
          [locationId],
        ),
        pool.query<{
          employee_id: string;
          full_name: string;
          accuracy_pct: string | null;
          incidents_30d: string;
        }>(
          `SELECT v.employee_id, v.full_name, v.accuracy_pct::text, v.incidents_30d::text
             FROM v_employee_shift_accuracy v
             JOIN user_locations ul ON ul.user_id = v.employee_id AND ul.location_id = $1
             JOIN users u ON u.id = v.employee_id AND u.is_active
            ORDER BY v.accuracy_pct DESC NULLS LAST, v.full_name`,
          [locationId],
        ),
        pool.query<{ report_type: string; status: string; total: string }>(
          `SELECT report_type, status, COUNT(*)::text AS total
             FROM inventory_reports
            WHERE location_id = $1 AND business_date = $2::date
            GROUP BY report_type, status`,
          [locationId, businessDate],
        ),
        pool.query<{ previous_units: string | null; current_units: string | null }>(
          `SELECT
             (SELECT SUM(estimated_sold_qty)::text FROM v_daily_beverage_flow
               WHERE location_id = $1 AND business_date = $2::date - 7) AS previous_units,
             (SELECT SUM(estimated_sold_qty)::text FROM v_daily_beverage_flow
               WHERE location_id = $1 AND business_date = $2::date) AS current_units`,
          [locationId, businessDate],
        ),
      ]);

      const currentUnits = Number(week.rows[0]?.current_units ?? 0);
      const previousUnits = week.rows[0]?.previous_units;
      const variationPct =
        previousUnits && Number(previousUnits) !== 0
          ? Number((((currentUnits - Number(previousUnits)) / Number(previousUnits)) * 100).toFixed(1))
          : null;

      const stockByStatus = Object.fromEntries(
        stock.rows.map((row) => [row.status, Number(row.total)]),
      );

      const reportMap = Object.fromEntries(
        reports.rows.map((row) => [`${row.report_type}:${row.status}`, Number(row.total)]),
      );

      return {
        location: location.rows[0]!,
        businessDate,
        sales: {
          estimatedUnits: currentUnits,
          previousWeekUnits: previousUnits === null ? null : Number(previousUnits),
          variationPct,
          formula: 'apertura + entradas − cierre − mermas',
          topBeverages: sales.rows.slice(0, 5).map((row) => ({
            id: row.beverage_id,
            name: row.name,
            estimatedSold: row.estimated_sold_qty === null ? null : Number(row.estimated_sold_qty),
            opening: row.opening_qty === null ? null : Number(row.opening_qty),
            entries: row.entries_qty === null ? null : Number(row.entries_qty),
            closing: row.closing_qty === null ? null : Number(row.closing_qty),
          })),
        },
        stock: {
          counts: {
            red: stockByStatus.RED ?? 0,
            yellow: stockByStatus.YELLOW ?? 0,
            green: stockByStatus.GREEN ?? 0,
            noData: stockByStatus.NO_DATA ?? 0,
          },
        },
        alerts: {
          open: alerts.rows.filter((row) => row.status === 'OPEN').length,
          critical: alerts.rows.filter((row) => row.severity === 'CRITICAL').length,
          recent: alerts.rows.map((row) => ({
            id: row.id,
            beverageName: row.beverage_name,
            severity: row.severity,
            status: row.status,
            message: row.message,
            createdAt: row.created_at.toISOString(),
          })),
        },
        team: {
          employees: team.rows.map((row) => ({
            id: row.employee_id,
            fullName: row.full_name,
            accuracyPct: row.accuracy_pct === null ? null : Number(row.accuracy_pct),
            incidents30d: Number(row.incidents_30d),
          })),
        },
        reports: {
          openingSealed: (reportMap['OPENING:SEALED'] ?? 0) > 0,
          closingSealed: (reportMap['CLOSING:SEALED'] ?? 0) > 0,
          entriesSealed: reportMap['ENTRY:SEALED'] ?? 0,
          specialAudits: reportMap['SPECIAL_AUDIT:SEALED'] ?? 0,
        },
      };
    },
  );

  app.get(
    '/v1/team/scorecard',
    { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] },
    async (request) => {
      const query = z.object({ locationId: z.string().uuid().optional() }).parse(request.query ?? {});
      const locationId = await resolveLocation(pool, request.authUser, query.locationId);

      const result = await pool.query<{
        employee_id: string;
        full_name: string;
        expected_units: string;
        discrepancy_units: string;
        incidents_30d: string;
        audits_compared: string;
        accuracy_pct: string | null;
      }>(
        `SELECT v.employee_id, v.full_name, v.expected_units::text,
                v.discrepancy_units::text, v.incidents_30d::text,
                v.audits_compared::text, v.accuracy_pct::text
           FROM v_employee_shift_accuracy v
           JOIN user_locations ul ON ul.user_id = v.employee_id AND ul.location_id = $1
           JOIN users u ON u.id = v.employee_id AND u.is_active
          ORDER BY v.accuracy_pct DESC NULLS LAST, v.full_name`,
        [locationId],
      );

      return {
        periodDays: 30,
        employees: result.rows.map((row) => ({
          id: row.employee_id,
          fullName: row.full_name,
          expectedUnits: Number(row.expected_units),
          discrepancyUnits: Number(row.discrepancy_units),
          incidents: Number(row.incidents_30d),
          auditsCompared: Number(row.audits_compared),
          accuracyPct: row.accuracy_pct === null ? null : Number(row.accuracy_pct),
        })),
      };
    },
  );
}
