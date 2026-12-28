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

  const updatedContact = await app.inject({
    method: 'PATCH',
    url: `/v1/users/${body.user.id}`,
    headers: auth(owner.accessToken),
    payload: { phone: '+593 98 167 6990', whatsappAlertsEnabled: true },
  });
  assert.equal(updatedContact.statusCode, 200, updatedContact.body);
  assert.equal(json(updatedContact).phone, '+593981676990');
  assert.equal(json(updatedContact).whatsappAlertsEnabled, true);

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

test('cada usuario actualiza su propio perfil', async () => {
  const employee = await login('empleado_test', 'EmpleadoTest2026!');

  const updated = await app.inject({
    method: 'PATCH',
    url: '/v1/me',
    headers: auth(employee.accessToken),
    payload: {
      fullName: 'Empleado Actualizado',
      phone: '55 1111 2222',
      whatsappAlertsEnabled: false,
    },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  const body = json(updated);
  assert.equal(body.fullName, 'Empleado Actualizado');
  assert.equal(body.phone, '+525511112222');
  assert.equal(body.whatsappAlertsEnabled, false);
  assert.equal(body.role, 'EMPLOYEE');
  assert.equal(body.locations.length, 1);

  const invalid = await app.inject({
    method: 'PATCH',
    url: '/v1/me',
    headers: auth(employee.accessToken),
    payload: { phone: 'abc' },
  });
  assert.equal(invalid.statusCode, 422, invalid.body);

  const withPhoneAndAlerts = await app.inject({
    method: 'PATCH',
    url: '/v1/me',
    headers: auth(employee.accessToken),
    payload: { phone: '+593 98 167 6990', whatsappAlertsEnabled: true },
  });
  assert.equal(withPhoneAndAlerts.statusCode, 200, withPhoneAndAlerts.body);
  assert.equal(json(withPhoneAndAlerts).phone, '+593981676990');
  assert.equal(json(withPhoneAndAlerts).whatsappAlertsEnabled, true);

  const me = await app.inject({
    method: 'GET',
    url: '/v1/me',
    headers: auth(employee.accessToken),
  });
  assert.equal(me.statusCode, 200);
  assert.equal(json(me).fullName, 'Empleado Actualizado');

  const owner = await login('dueno_test', 'DuenoTest2026!');
  const forbidden = await app.inject({
    method: 'PATCH',
    url: `/v1/users/${owner.user.id}`,
    headers: auth(employee.accessToken),
    payload: { fullName: 'No permitido' },
  });
  assert.equal(forbidden.statusCode, 403);
});

test('destinatarios de WhatsApp según sucursal', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');
  const employee = await login('empleado_test', 'EmpleadoTest2026!');

  const otherLocation = randomUUID();
  await pool.query(
    `INSERT INTO locations (id, name, timezone, currency)
     VALUES ($1, 'Sucursal Norte', 'America/Mexico_City', 'MXN')`,
    [otherLocation],
  );
  const otherManagerId = randomUUID();
  const otherHash = await hashPassword('GerenteNorte2026!');
  await pool.query(
    `INSERT INTO users (id, username, password_hash, full_name, role_id, phone)
     VALUES ($1, 'gerente_norte', $2, 'Gerente Norte',
             (SELECT id FROM roles WHERE code = 'MANAGER'), '+525598765432')`,
    [otherManagerId, otherHash],
  );
  await pool.query(
    `INSERT INTO user_locations (user_id, location_id, is_default) VALUES ($1, $2, true)`,
    [otherManagerId, otherLocation],
  );

  const employeeRecipients = await app.inject({
    method: 'GET',
    url: '/v1/whatsapp/recipients',
    headers: auth(employee.accessToken),
  });
  assert.equal(employeeRecipients.statusCode, 200, employeeRecipients.body);
  const employeeList = json(employeeRecipients).recipients;
  assert.deepEqual(
    employeeList.map((item: any) => item.fullName),
    ['Dueño Test'],
  );
  assert.equal(employeeList[0].phone, '+5215512345678');
  assert.equal(employeeList[0].waPhone, '5215512345678');

  const crossLocation = await app.inject({
    method: 'GET',
    url: `/v1/whatsapp/recipients?locationId=${otherLocation}`,
    headers: auth(employee.accessToken),
  });
  assert.equal(crossLocation.statusCode, 403);

  const managerRecipients = await app.inject({
    method: 'GET',
    url: '/v1/whatsapp/recipients',
    headers: auth(owner.accessToken),
  });
  assert.equal(managerRecipients.statusCode, 200);
  assert.ok(
    json(managerRecipients).recipients.some((item: any) => item.fullName === 'Gerente Norte'),
  );

  const filtered = await app.inject({
    method: 'GET',
    url: `/v1/whatsapp/recipients?locationId=${LOCATION_ID}`,
    headers: auth(owner.accessToken),
  });
  assert.equal(filtered.statusCode, 200);
  assert.ok(
    json(filtered).recipients.every((item: any) => item.fullName !== 'Gerente Norte'),
  );
});

test('estado del día, reportes propios y permiso del gerente', async () => {
  const owner = await login('dueno_test', 'DuenoTest2026!');
  const employee = await login('empleado_test', 'EmpleadoTest2026!');

  const statusBefore = await app.inject({
    method: 'GET',
    url: `/v1/reports/status?locationId=${LOCATION_ID}`,
    headers: auth(employee.accessToken),
  });
  assert.equal(statusBefore.statusCode, 200, statusBefore.body);
  const status0 = json(statusBefore);
  assert.equal(status0.locationId, LOCATION_ID);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(status0.businessDate));
  assert.equal(status0.progress.entriesCount, 0);

  if (!status0.progress.openingDone) {
    await seal(employee.accessToken, 'OPENING', status0.businessDate, 25, 40);
  }
  await seal(employee.accessToken, 'ENTRY', status0.businessDate, 5, 3);

  const statusAfter = await app.inject({
    method: 'GET',
    url: '/v1/reports/status',
    headers: auth(employee.accessToken),
  });
  assert.equal(statusAfter.statusCode, 200);
  assert.equal(json(statusAfter).progress.openingDone, true);
  assert.ok(json(statusAfter).progress.entriesCount >= 1);

  await seal(employee.accessToken, 'CLOSING', status0.businessDate, 20, 35);
  const statusClosed = await app.inject({
    method: 'GET',
    url: '/v1/reports/status',
    headers: auth(employee.accessToken),
  });
  assert.equal(json(statusClosed).progress.closingDone, true);

  const managerSeal = await app.inject({
    method: 'POST',
    url: '/v1/reports/seal',
    headers: auth(owner.accessToken),
    payload: {
      clientUuid: randomUUID(),
      type: 'ENTRY',
      locationId: LOCATION_ID,
      deviceId: 'owner-device',
      appVersion: '1.1.0',
      items: [{ beverageId: CLUB, quantity: 1 }],
    },
  });
  assert.equal(managerSeal.statusCode, 403);
  assert.equal(json(managerSeal).error.code, 'ROLE_FORBIDDEN');

  const otherEmployeeHash = await hashPassword('OtroEmpleado2026!');
  await pool.query(
    `INSERT INTO users (username, password_hash, full_name, role_id)
     VALUES ('otro_empleado', $1, 'Otro Empleado',
             (SELECT id FROM roles WHERE code = 'EMPLOYEE'))`,
    [otherEmployeeHash],
  );
  await pool.query(
    `INSERT INTO user_locations (user_id, location_id, is_default)
     SELECT id, $1, true FROM users WHERE username = 'otro_empleado'`,
    [LOCATION_ID],
  );
  const otherEmployee = await login('otro_empleado', 'OtroEmpleado2026!');
  const otherReport = await seal(
    otherEmployee.accessToken,
    'OPENING',
    '2026-01-03',
    10,
    10,
  );

  const ownList = await app.inject({
    method: 'GET',
    url: `/v1/reports?locationId=${LOCATION_ID}&from=${status0.businessDate}&to=${status0.businessDate}`,
    headers: auth(employee.accessToken),
  });
  assert.equal(ownList.statusCode, 200, ownList.body);
  assert.ok(json(ownList).reports.length >= 3);
  assert.ok(
    json(ownList).reports.every(
      (report: any) => report.employee.fullName === 'Empleado Actualizado',
    ),
  );

  const forbiddenReport = await app.inject({
    method: 'GET',
    url: `/v1/reports/${otherReport.id}`,
    headers: auth(employee.accessToken),
  });
  assert.equal(forbiddenReport.statusCode, 403);

  const verify = await app.inject({
    method: 'GET',
    url: `/v1/reports/${otherReport.id}/verify`,
    headers: auth(owner.accessToken),
  });
  assert.equal(verify.statusCode, 200, verify.body);
  assert.equal(json(verify).valid, true);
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
