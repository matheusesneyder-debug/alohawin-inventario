import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import { resolveLocation } from '../../lib/access.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';

const optionalUuid = z.string().uuid().nullable().optional();

const beverageBaseSchema = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9._-]{2,40}$/, 'El SKU admite letras, números, punto, guion y guion bajo.'),
  name: z.string().trim().min(2).max(160),
  categoryId: optionalUuid,
  supplierId: optionalUuid,
  unitLabel: z.string().trim().min(1).max(40).default('botella'),
  unitsPerCase: z.coerce.number().int().min(1).max(10_000).default(1),
  criticalStock: z.coerce.number().min(0).max(1_000_000).default(0),
  targetCoverDays: z.coerce.number().int().min(1).max(60).default(7),
  redMaxCoverDays: z.coerce.number().int().min(0).max(60).default(3),
  yellowMaxCoverDays: z.coerce.number().int().min(0).max(60).default(7),
  countTolerance: z.coerce.number().min(0).max(1_000_000).default(0),
  costPerUnit: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  imageUrl: z.string().url().max(2048).nullable().optional(),
  isActive: z.boolean().optional(),
});

const beverageSchema = beverageBaseSchema.superRefine((value, ctx) => {
  if (value.redMaxCoverDays > value.yellowMaxCoverDays) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['redMaxCoverDays'],
      message: 'El umbral rojo no puede ser mayor que el amarillo.',
    });
  }
});

interface BeverageRow {
  id: string;
  sku: string;
  name: string;
  category_id: string | null;
  category_name: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  unit_label: string;
  units_per_case: number;
  critical_stock: string;
  target_cover_days: number;
  red_max_cover_days: number;
  yellow_max_cover_days: number;
  count_tolerance: string;
  cost_per_unit: string | null;
  image_url: string | null;
  is_active: boolean;
  stock_qty: number | null;
  avg_14: number | null;
  days_of_cover: number | null;
  stock_status: string | null;
}

function mapBeverage(row: BeverageRow) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    unitLabel: row.unit_label,
    unitsPerCase: row.units_per_case,
    criticalStock: Number(row.critical_stock),
    targetCoverDays: row.target_cover_days,
    redMaxCoverDays: row.red_max_cover_days,
    yellowMaxCoverDays: row.yellow_max_cover_days,
    countTolerance: Number(row.count_tolerance),
    costPerUnit: row.cost_per_unit === null ? null : Number(row.cost_per_unit),
    imageUrl: row.image_url,
    isActive: row.is_active,
    stockQty: row.stock_qty,
    avgDailySales: row.avg_14,
    daysOfCover: row.days_of_cover,
    stockStatus: row.stock_status ?? 'NO_DATA',
  };
}

export function registerCatalogRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool } = deps;
  const managerOnly = { preHandler: [auth.authenticate, auth.requireRole('MANAGER')] };

  app.get('/v1/catalog', { preHandler: auth.authenticate }, async (request) => {
    const query = z
      .object({ locationId: z.string().uuid().optional(), includeInactive: z.enum(['true', 'false']).optional() })
      .parse(request.query ?? {});
    const locationId = await resolveLocation(pool, request.authUser, query.locationId);

    const [location, categories, suppliers, beverages, version] = await Promise.all([
      pool.query<{ id: string; name: string; timezone: string; currency: string }>(
        'SELECT id, name, timezone, currency FROM locations WHERE id = $1',
        [locationId],
      ),
      pool.query<{ id: string; name: string; color_hex: string; icon: string | null }>(
        'SELECT id, name, color_hex, icon FROM categories ORDER BY name',
      ),
      pool.query<{
        id: string;
        name: string;
        contact_name: string | null;
        phone: string | null;
        lead_time_days: number;
        is_active: boolean;
      }>(
        'SELECT id, name, contact_name, phone, lead_time_days, is_active FROM suppliers ORDER BY name',
      ),
      pool.query<BeverageRow>(
        `SELECT b.id, b.sku::text AS sku, b.name, b.category_id, c.name AS category_name,
                b.supplier_id, s.name AS supplier_name, b.unit_label, b.units_per_case,
                b.critical_stock::text, b.target_cover_days, b.red_max_cover_days,
                b.yellow_max_cover_days, b.count_tolerance::text, b.cost_per_unit::text,
                b.image_url, b.is_active,
                st.stock_qty::float8, st.avg_14::float8, st.days_of_cover::float8,
                st.status AS stock_status
           FROM beverages b
           LEFT JOIN categories c ON c.id = b.category_id
           LEFT JOIN suppliers s ON s.id = b.supplier_id
           LEFT JOIN v_stock_status st
             ON st.beverage_id = b.id AND st.location_id = $1
          WHERE ($2::boolean OR b.is_active)
          ORDER BY b.is_active DESC, b.name`,
        [locationId, query.includeInactive === 'true'],
      ),
      pool.query<{ version: Date | null }>(
        `SELECT GREATEST(
           (SELECT max(updated_at) FROM beverages),
           (SELECT max(created_at) FROM categories),
           (SELECT max(updated_at) FROM suppliers)
         ) AS version`,
      ),
    ]);

    return {
      version: version.rows[0]?.version?.toISOString() ?? 'empty',
      location: location.rows[0] ?? null,
      categories: categories.rows.map((row) => ({
        id: row.id,
        name: row.name,
        colorHex: row.color_hex,
        icon: row.icon,
      })),
      suppliers: suppliers.rows.map((row) => ({
        id: row.id,
        name: row.name,
        contactName: row.contact_name,
        phone: row.phone,
        leadTimeDays: row.lead_time_days,
        isActive: row.is_active,
      })),
      beverages: beverages.rows.map(mapBeverage),
    };
  });

  app.get('/v1/beverages', { preHandler: auth.authenticate }, async (request) => {
    const query = z
      .object({
        locationId: z.string().uuid().optional(),
        q: z.string().trim().max(120).optional(),
        categoryId: z.string().uuid().optional(),
        active: z.enum(['true', 'false', 'all']).default('true'),
      })
      .parse(request.query ?? {});

    const locationId = await resolveLocation(pool, request.authUser, query.locationId);
    const values: unknown[] = [locationId];
    const conditions = ['($2::text IS NULL OR b.name ILIKE $2 OR b.sku::text ILIKE $2)'];
    values.push(query.q ? `%${query.q}%` : null);
    if (query.categoryId) {
      values.push(query.categoryId);
      conditions.push(`b.category_id = $${values.length}`);
    }
    if (query.active !== 'all') {
      values.push(query.active === 'true');
      conditions.push(`b.is_active = $${values.length}`);
    }

    const result = await pool.query<BeverageRow>(
      `SELECT b.id, b.sku::text AS sku, b.name, b.category_id, c.name AS category_name,
              b.supplier_id, s.name AS supplier_name, b.unit_label, b.units_per_case,
              b.critical_stock::text, b.target_cover_days, b.red_max_cover_days,
              b.yellow_max_cover_days, b.count_tolerance::text, b.cost_per_unit::text,
              b.image_url, b.is_active,
              st.stock_qty::float8, st.avg_14::float8, st.days_of_cover::float8,
              st.status AS stock_status
         FROM beverages b
         LEFT JOIN categories c ON c.id = b.category_id
         LEFT JOIN suppliers s ON s.id = b.supplier_id
         LEFT JOIN v_stock_status st
           ON st.beverage_id = b.id AND st.location_id = $1
        WHERE ${conditions.join(' AND ')}
        ORDER BY b.name`,
      values,
    );

    return { beverages: result.rows.map(mapBeverage), locationId };
  });

  app.post('/v1/beverages', managerOnly, async (request, reply) => {
    const body = beverageSchema.parse(request.body ?? {});

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO beverages
         (sku, name, category_id, supplier_id, unit_label, units_per_case,
          critical_stock, target_cover_days, red_max_cover_days, yellow_max_cover_days,
          count_tolerance, cost_per_unit, image_url, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        body.sku,
        body.name,
        body.categoryId ?? null,
        body.supplierId ?? null,
        body.unitLabel,
        body.unitsPerCase,
        body.criticalStock,
        body.targetCoverDays,
        body.redMaxCoverDays,
        body.yellowMaxCoverDays,
        body.countTolerance,
        body.costPerUnit ?? null,
        body.imageUrl ?? null,
        body.isActive ?? true,
      ],
    );
    const beverageId = inserted.rows[0]!.id;

    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'BEVERAGE_CREATED', 'beverage', $2, $3::jsonb, $4)`,
      [request.authUser.id, beverageId, JSON.stringify({ sku: body.sku, name: body.name }), request.id],
    );

    const created = await pool.query<BeverageRow>(
      `SELECT b.id, b.sku::text AS sku, b.name, b.category_id, c.name AS category_name,
              b.supplier_id, s.name AS supplier_name, b.unit_label, b.units_per_case,
              b.critical_stock::text, b.target_cover_days, b.red_max_cover_days,
              b.yellow_max_cover_days, b.count_tolerance::text, b.cost_per_unit::text,
              b.image_url, b.is_active,
              NULL::float8 AS stock_qty, NULL::float8 AS avg_14,
              NULL::float8 AS days_of_cover, 'NO_DATA'::text AS stock_status
         FROM beverages b
         LEFT JOIN categories c ON c.id = b.category_id
         LEFT JOIN suppliers s ON s.id = b.supplier_id
        WHERE b.id = $1`,
      [beverageId],
    );

    reply.status(201);
    return { beverage: mapBeverage(created.rows[0]!) };
  });

  app.patch('/v1/beverages/:id', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = beverageBaseSchema.partial().parse(request.body ?? {});

    const current = await pool.query<{ red_max_cover_days: number; yellow_max_cover_days: number }>(
      'SELECT red_max_cover_days, yellow_max_cover_days FROM beverages WHERE id = $1',
      [id],
    );
    if (!current.rowCount) {
      throw new AppError('BEVERAGE_NOT_FOUND', 404, 'El producto no existe.');
    }
    const red = body.redMaxCoverDays ?? current.rows[0]!.red_max_cover_days;
    const yellow = body.yellowMaxCoverDays ?? current.rows[0]!.yellow_max_cover_days;
    if (red > yellow) {
      throw new AppError(
        'INVALID_THRESHOLDS',
        422,
        'El umbral rojo no puede ser mayor que el amarillo.',
      );
    }

    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (body.sku !== undefined) push('sku', body.sku);
    if (body.name !== undefined) push('name', body.name);
    if (body.categoryId !== undefined) push('category_id', body.categoryId);
    if (body.supplierId !== undefined) push('supplier_id', body.supplierId);
    if (body.unitLabel !== undefined) push('unit_label', body.unitLabel);
    if (body.unitsPerCase !== undefined) push('units_per_case', body.unitsPerCase);
    if (body.criticalStock !== undefined) push('critical_stock', body.criticalStock);
    if (body.targetCoverDays !== undefined) push('target_cover_days', body.targetCoverDays);
    if (body.redMaxCoverDays !== undefined) push('red_max_cover_days', body.redMaxCoverDays);
    if (body.yellowMaxCoverDays !== undefined) push('yellow_max_cover_days', body.yellowMaxCoverDays);
    if (body.countTolerance !== undefined) push('count_tolerance', body.countTolerance);
    if (body.costPerUnit !== undefined) push('cost_per_unit', body.costPerUnit);
    if (body.imageUrl !== undefined) push('image_url', body.imageUrl);
    if (body.isActive !== undefined) push('is_active', body.isActive);

    if (!sets.length) throw new AppError('NOTHING_TO_UPDATE', 422, 'No enviaste cambios.');

    values.push(id);
    const updated = await pool.query(
      `UPDATE beverages SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
      values,
    );
    if (!updated.rowCount) {
      throw new AppError('BEVERAGE_NOT_FOUND', 404, 'El producto no existe.');
    }

    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'BEVERAGE_UPDATED', 'beverage', $2, $3::jsonb, $4)`,
      [request.authUser.id, id, JSON.stringify(body), request.id],
    );

    return { ok: true };
  });

  // Nunca se borra un producto con historial: se desactiva.
  app.delete('/v1/beverages/:id', managerOnly, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const updated = await pool.query(
      'UPDATE beverages SET is_active = false WHERE id = $1 RETURNING id',
      [id],
    );
    if (!updated.rowCount) {
      throw new AppError('BEVERAGE_NOT_FOUND', 404, 'El producto no existe.');
    }
    await pool.query(
      `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
       VALUES ($1, 'BEVERAGE_DEACTIVATED', 'beverage', $2, '{}'::jsonb, $3)`,
      [request.authUser.id, id, request.id],
    );
    return { ok: true, isActive: false };
  });

  app.post('/v1/categories', managerOnly, async (request, reply) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#2453D4'),
        icon: z.string().trim().max(40).nullable().optional(),
      })
      .parse(request.body ?? {});

    const inserted = await pool.query<{ id: string }>(
      'INSERT INTO categories (name, color_hex, icon) VALUES ($1, $2, $3) RETURNING id',
      [body.name, body.colorHex, body.icon ?? null],
    );
    reply.status(201);
    return { id: inserted.rows[0]!.id, ...body };
  });

  app.post('/v1/suppliers', managerOnly, async (request, reply) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(120),
        contactName: z.string().trim().max(120).nullable().optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        email: z.string().email().max(160).nullable().optional(),
        leadTimeDays: z.coerce.number().int().min(0).max(60).default(2),
        minOrderUnits: z.coerce.number().min(0).default(0),
      })
      .parse(request.body ?? {});

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO suppliers (name, contact_name, phone, email, lead_time_days, min_order_units)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        body.name,
        body.contactName ?? null,
        body.phone ?? null,
        body.email ?? null,
        body.leadTimeDays,
        body.minOrderUnits,
      ],
    );
    reply.status(201);
    return { id: inserted.rows[0]!.id, ...body };
  });
}
