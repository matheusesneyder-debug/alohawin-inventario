import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createPool } from '../src/lib/db.js';
import { hashPassword } from '../src/lib/passwords.js';
import { processOutboxOnce } from '../src/modules/notifications/outbox-worker.js';
import { processWhatsAppOnce } from '../src/modules/notifications/whatsapp-worker.js';
import { whatsappConfigFrom } from '../src/modules/notifications/whatsapp.js';
import { runMigrations } from '../src/scripts/migrate.js';

const { Client } = pg;

const TEST_DB = 'alohawin_test';
const ADMIN_URL = 'postgres://postgres:alohawin@127.0.0.1:55432/postgres';
const TEST_URL = `postgres://postgres:alohawin@127.0.0.1:55432/${TEST_DB}`;

const LOCATION_ID = '00000000-0000-0000-0000-000000000001';
const CLUB = '30000000-0000-0000-0000-000000000002';
const COCA = '30000000-0000-0000-0000-000000000001';

const BUSINESS_DATE = '2026-01-06';
const PREVIOUS_DATE = '2026-01-05';

let app: FastifyInstance;
let pool: ReturnType<typeof createPool>;
let config: Config;

function json(response: { body: string }): any {
  return JSON.parse(response.body);
}

async function login(username: string, password: string, deviceId = 'test-device') {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: { username, password, deviceId },
  });
  assert.equal(response.statusCode, 200, response.body);
  return json(response);
}

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function seal(token: string, type: string, businessDate: string, clubQty: number, cocaQty: number) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/reports/seal',
    headers: auth(token),
    payload: {
      clientUuid: randomUUID(),
      type,
      locationId: LOCATION_ID,
      businessDate,
      deviceId: 'phone-test',
      appVersion: '1.1.0',
      items: [
        { beverageId: CLUB, quantity: clubQty },
        { beverageId: COCA, quantity: cocaQty },
      ],
    },
  });
  assert.equal(response.statusCode, 201, response.body);
  return json(response);
}

before(async () => {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid)
         FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [TEST_DB],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = TEST_URL;
  process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-000000';
  process.env.WHATSAPP_ENABLED = 'true';
  process.env.WHATSAPP_DRY_RUN = 'true';
  process.env.WHATSAPP_MIN_SEVERITY = 'HIGH';

  config = loadConfig();
  await runMigrations(TEST_URL);

  pool = createPool(config);

  const ownerHash = await hashPassword('DuenoTest2026!');
  const employeeHash = await hashPassword('EmpleadoTest2026!');

  const owner = await pool.query<{ id: string }>(
    `INSERT INTO users (username, password_hash, full_name, role_id, phone)
     VALUES ('dueno_test', $1, 'Dueño Test', (SELECT id FROM roles WHERE code = 'MANAGER'), '+5215512345678')
     RETURNING id`,
    [ownerHash],
  );
  const employee = await pool.query<{ id: string }>(
    `INSERT INTO users (username, password_hash, full_name, role_id)
     VALUES ('empleado_test', $1, 'Empleado Test', (SELECT id FROM roles WHERE code = 'EMPLOYEE'))
     RETURNING id`,
    [employeeHash],
  );

  await pool.query(
    `INSERT INTO user_locations (user_id, location_id, is_default)
     VALUES ($1, $2, true), ($3, $2, true)`,
    [owner.rows[0]!.id, LOCATION_ID, employee.rows[0]!.id],
  );

  app = await buildApp({ config, pool });
  await app.ready();
});

after(async () => {
  await app?.close();
  await pool?.end();
});

test('salud y login', async () => {
  const health = await app.inject({ method: 'GET', url: '/health/db' });
  assert.equal(health.statusCode, 200);

  const session = await login('dueno_test', 'DuenoTest2026!');
  assert.equal(session.user.role, 'MANAGER');
  assert.equal(session.user.locations.length, 1);
  assert.ok(session.accessToken);
  assert.ok(session.refreshToken);

  const bad = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: { username: 'dueno_test', password: 'incorrecta', deviceId: 'test' },
  });
  assert.equal(bad.statusCode, 401);
  assert.equal(json(bad).error.code, 'INVALID_CREDENTIALS');

  const me = await app.inject({ method: 'GET', url: '/v1/me', headers: auth(session.accessToken) });
  assert.equal(me.statusCode, 200);
  assert.equal(json(me).username, 'dueno_test');
});

test('el Jefe agrega productos y el Empleado no puede', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');
  const employee = await login('empleado_test', 'EmpleadoTest2026!');

  const catalog = await app.inject({
    method: 'GET',
    url: '/v1/catalog',
    headers: auth(owner.accessToken),
  });
  assert.equal(catalog.statusCode, 200);
  const categories = json(catalog).categories;
  const suppliers = json(catalog).suppliers;

  const created = await app.inject({
    method: 'POST',
    url: '/v1/beverages',
    headers: auth(owner.accessToken),
    payload: {
      sku: 'IPA-355',
      name: 'Cerveza IPA 355 ml',
      categoryId: categories[0].id,
      supplierId: suppliers[0].id,
      unitLabel: 'botella',
      unitsPerCase: 12,
      criticalStock: 12,
      targetCoverDays: 7,
      redMaxCoverDays: 3,
      yellowMaxCoverDays: 7,
      costPerUnit: 28.5,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(json(created).beverage.sku, 'IPA-355');

  const forbidden = await app.inject({
    method: 'POST',
    url: '/v1/beverages',
    headers: auth(employee.accessToken),
    payload: { sku: 'NOPE-1', name: 'No permitido' },
  });
  assert.equal(forbidden.statusCode, 403);
  assert.equal(json(forbidden).error.code, 'ROLE_FORBIDDEN');

  const invalid = await app.inject({
    method: 'POST',
    url: '/v1/beverages',
    headers: auth(owner.accessToken),
    payload: { sku: 'x', name: '' },
  });
  assert.equal(invalid.statusCode, 422);

  const usersForbidden = await app.inject({
    method: 'GET',
    url: '/v1/users',
    headers: auth(employee.accessToken),
  });
  assert.equal(usersForbidden.statusCode, 403);
});

test('el Jefe crea usuarios con rol y sucursal', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');

  const created = await app.inject({
    method: 'POST',
    url: '/v1/users',
    headers: auth(owner.accessToken),
    payload: {
      username: 'nuevo.empleado',
      fullName: 'Nuevo Empleado',
      role: 'EMPLOYEE',
      phone: '55 9876 5432',
      locationIds: [LOCATION_ID],
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const body = json(created);
  assert.equal(body.user.phone, '+525598765432');
  assert.ok(body.temporaryPassword);
  assert.equal(body.user.mustChangePassword, true);

  const session = await login('nuevo.empleado', body.temporaryPassword, 'new-device');
  assert.equal(session.user.mustChangePassword, true);

  const disabled = await app.inject({
    method: 'PATCH',
    url: `/v1/users/${body.user.id}`,
    headers: auth(owner.accessToken),
    payload: { isActive: false },
  });
  assert.equal(disabled.statusCode, 200);
  assert.equal(json(disabled).isActive, false);

  const blocked = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: { username: 'nuevo.empleado', password: body.temporaryPassword, deviceId: 'new-device' },
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(json(blocked).error.code, 'ACCOUNT_DISABLED');
});

test('sellado, auditoría y alertas', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');
  const employee = await login('empleado_test', 'EmpleadoTest2026!');

  await seal(employee.accessToken, 'OPENING', PREVIOUS_DATE, 40, 50);
  await seal(employee.accessToken, 'CLOSING', PREVIOUS_DATE, 40, 50);
  const today = await seal(employee.accessToken, 'OPENING', BUSINESS_DATE, 35, 50);

  const verify = await app.inject({
    method: 'GET',
    url: `/v1/reports/${today.id}/verify`,
    headers: auth(owner.accessToken),
  });
  assert.equal(verify.statusCode, 200, verify.body);
  assert.equal(json(verify).valid, true);
  assert.equal(json(verify).contentHashMatches, true);
  assert.equal(json(verify).signatureValid, true);

  // Procesa los eventos pendientes (en producción corre el worker en bucle).
  let iterations = 0;
  while (await processOutboxOnce(pool, whatsappConfigFrom(config))) {
    iterations += 1;
    if (iterations > 20) throw new Error('El outbox no se vació');
  }

  const alerts = await app.inject({
    method: 'GET',
    url: '/v1/alerts',
    headers: auth(owner.accessToken),
  });
  assert.equal(alerts.statusCode, 200, alerts.body);
  const alertList = json(alerts).alerts;
  assert.ok(alertList.length >= 1);
  const shortage = alertList.find((alert: any) => alert.beverageName.includes('Club'));
  assert.ok(shortage, 'Debe existir la alerta de faltante de Club');
  assert.equal(shortage.severity, 'CRITICAL');
  assert.match(shortage.message, /Faltan 5 unidades/);

  const resolve = await app.inject({
    method: 'POST',
    url: `/v1/alerts/${shortage.id}/resolve`,
    headers: auth(owner.accessToken),
    payload: { note: 'Reconteo verificado con el empleado.' },
  });
  assert.equal(resolve.statusCode, 200, resolve.body);
  assert.equal(json(resolve).status, 'RESOLVED');

  const todayView = await app.inject({
    method: 'GET',
    url: `/v1/reports/today?locationId=${LOCATION_ID}`,
    headers: auth(owner.accessToken),
  });
  assert.equal(todayView.statusCode, 200);
});

test('las alertas críticas se encolan y envían por WhatsApp (dry run)', async () => {
  let sent = 0;
  let iterations = 0;
  while (await processWhatsAppOnce(pool, whatsappConfigFrom(config))) {
    iterations += 1;
    if (iterations > 20) throw new Error('La cola de WhatsApp no se vació');
  }

  const deliveries = await pool.query<{ status: string; phone_e164: string; severity: string }>(
    'SELECT status, phone_e164, severity FROM whatsapp_deliveries',
  );
  assert.ok(deliveries.rowCount >= 1, 'Debe haber al menos una entrega WhatsApp');
  sent = deliveries.rows.filter((row) => row.status === 'SENT').length;
  assert.ok(sent >= 1, `Entregas enviadas: ${sent}`);
  assert.ok(deliveries.rows.every((row) => row.phone_e164.startsWith('+52')));
  assert.ok(deliveries.rows.some((row) => row.severity === 'CRITICAL'));

  const owner = await login('dueno_test', 'DuenoTest2026!');
  const status = await app.inject({
    method: 'GET',
    url: '/v1/whatsapp/status',
    headers: auth(owner.accessToken),
  });
  assert.equal(status.statusCode, 200);
  assert.equal(json(status).dryRun, true);
  assert.ok(json(status).counts.SENT >= 1);

  const inbox = await app.inject({
    method: 'GET',
    url: '/v1/notifications',
    headers: auth(owner.accessToken),
  });
  assert.equal(inbox.statusCode, 200);
  assert.ok(json(inbox).notifications.some((item: any) => item.channel === 'WHATSAPP'));
});

test('dashboard y scorecard', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');

  const dashboard = await app.inject({
    method: 'GET',
    url: `/v1/dashboard?locationId=${LOCATION_ID}&date=${BUSINESS_DATE}`,
    headers: auth(owner.accessToken),
  });
  assert.equal(dashboard.statusCode, 200, dashboard.body);
  const data = json(dashboard);
  assert.equal(data.businessDate, BUSINESS_DATE);
  assert.ok(data.stock.counts.red + data.stock.counts.yellow + data.stock.counts.green + data.stock.counts.noData >= 7);
  assert.equal(typeof data.alerts.open, 'number');
  assert.ok(data.sales.formula.includes('apertura'));
  assert.ok(data.team.employees.some((employee: any) => employee.fullName === 'Empleado Test'));

  const scorecard = await app.inject({
    method: 'GET',
    url: `/v1/team/scorecard?locationId=${LOCATION_ID}`,
    headers: auth(owner.accessToken),
  });
  assert.equal(scorecard.statusCode, 200);
  assert.ok(Array.isArray(json(scorecard).employees));
});

test('rotación de refresh token y logout', async () => {
  const employee = await login('empleado_test', 'EmpleadoTest2026!', 'rotation-device');

  const refreshed = await app.inject({
    method: 'POST',
    url: '/v1/auth/refresh',
    payload: { refreshToken: employee.refreshToken, deviceId: 'rotation-device' },
  });
  assert.equal(refreshed.statusCode, 200, refreshed.body);
  assert.notEqual(json(refreshed).refreshToken, employee.refreshToken);

  const reused = await app.inject({
    method: 'POST',
    url: '/v1/auth/refresh',
    payload: { refreshToken: employee.refreshToken, deviceId: 'rotation-device' },
  });
  assert.equal(reused.statusCode, 401);
  assert.equal(json(reused).error.code, 'REFRESH_REUSED');

  const owner = await login('dueno_test', 'DuenoTest2026!', 'logout-device');
  const logout = await app.inject({
    method: 'POST',
    url: '/v1/auth/logout',
    payload: { refreshToken: owner.refreshToken },
  });
  assert.equal(logout.statusCode, 204);

  const afterLogout = await app.inject({
    method: 'POST',
    url: '/v1/auth/refresh',
    payload: { refreshToken: owner.refreshToken, deviceId: 'logout-device' },
  });
  assert.equal(afterLogout.statusCode, 401);
  assert.ok(['REFRESH_INVALID', 'REFRESH_REUSED'].includes(json(afterLogout).error.code));
});
