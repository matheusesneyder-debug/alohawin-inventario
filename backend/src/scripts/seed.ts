import { loadConfig } from '../config.js';
import { createPool } from '../lib/db.js';
import { hashPassword } from '../lib/passwords.js';
import { normalizePhone } from '../lib/phone.js';

/**
 * Siembra el primer Jefe y un empleado de prueba.
 *
 * Es idempotente: si el usuario ya existe, no cambia su contraseña salvo que
 * se use SEED_RESET_PASSWORD=true. El Jefe crea al resto desde el panel.
 */

interface SeedUser {
  username: string;
  password: string;
  fullName: string;
  role: 'MANAGER' | 'EMPLOYEE';
  phone: string | null;
  resetPassword: boolean;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config);

  const ownerUsername = (process.env.SEED_OWNER_USERNAME ?? 'dueno').toLowerCase();
  const ownerPassword = process.env.SEED_OWNER_PASSWORD ?? 'AlohaWin2026!';
  const employeeUsername = (process.env.SEED_EMPLOYEE_USERNAME ?? 'empleado').toLowerCase();
  const employeePassword = process.env.SEED_EMPLOYEE_PASSWORD ?? 'Empleado2026!';
  const resetPassword = process.env.SEED_RESET_PASSWORD === 'true';
  const countryCode = config.WHATSAPP_DEFAULT_COUNTRY_CODE;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const location = await client.query<{ id: string }>(
      `SELECT id FROM locations WHERE is_active ORDER BY created_at LIMIT 1`,
    );

    let locationId = location.rows[0]?.id;
    if (!locationId) {
      const created = await client.query<{ id: string }>(
        `INSERT INTO locations (name, timezone, currency)
         VALUES ('Almacén Centro', 'America/Mexico_City', 'MXN')
         RETURNING id`,
      );
      locationId = created.rows[0]!.id;
      console.log('[seed] sucursal creada: Almacén Centro');
    }

    const users: SeedUser[] = [
      {
        username: ownerUsername,
        password: ownerPassword,
        fullName: process.env.SEED_OWNER_NAME ?? 'Dueño AlohaWin',
        role: 'MANAGER',
        phone: process.env.SEED_OWNER_PHONE
          ? normalizePhone(process.env.SEED_OWNER_PHONE, countryCode)
          : null,
        resetPassword,
      },
      {
        username: employeeUsername,
        password: employeePassword,
        fullName: process.env.SEED_EMPLOYEE_NAME ?? 'Empleado de prueba',
        role: 'EMPLOYEE',
        phone: process.env.SEED_EMPLOYEE_PHONE
          ? normalizePhone(process.env.SEED_EMPLOYEE_PHONE, countryCode)
          : null,
        resetPassword,
      },
    ];

    for (const user of users) {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE username = $1',
        [user.username],
      );

      let userId: string;
      if (existing.rows[0]) {
        userId = existing.rows[0].id;
        if (user.resetPassword) {
          await client.query(
            `UPDATE users
                SET password_hash = $2,
                    must_change_password = false,
                    is_active = true,
                    failed_login_attempts = 0,
                    locked_until = NULL
              WHERE id = $1`,
            [userId, await hashPassword(user.password)],
          );
          console.log(`[seed] contraseña restablecida para ${user.username}`);
        } else {
          await client.query('UPDATE users SET is_active = true WHERE id = $1', [userId]);
          console.log(`[seed] usuario existente: ${user.username} (sin cambios de contraseña)`);
        }

        if (user.phone) {
          await client.query('UPDATE users SET phone = $2 WHERE id = $1', [userId, user.phone]);
        }
      } else {
        const created = await client.query<{ id: string }>(
          `INSERT INTO users
             (username, password_hash, full_name, role_id, phone, must_change_password)
           VALUES ($1, $2, $3, (SELECT id FROM roles WHERE code = $4), $5, false)
           RETURNING id`,
          [
            user.username,
            await hashPassword(user.password),
            user.fullName,
            user.role,
            user.phone,
          ],
        );
        userId = created.rows[0]!.id;
        console.log(`[seed] usuario creado: ${user.username} (${user.role})`);
      }

      if (user.role === 'EMPLOYEE') {
        await client.query('DELETE FROM user_locations WHERE user_id = $1', [userId]);
      }
      await client.query(
        `INSERT INTO user_locations (user_id, location_id, is_default)
         VALUES ($1, $2, NOT EXISTS (
           SELECT 1 FROM user_locations WHERE user_id = $1 AND is_default
         ))
         ON CONFLICT (user_id, location_id) DO NOTHING`,
        [userId, locationId],
      );
    }

    await client.query('COMMIT');

    console.log('');
    console.log('  Acceso inicial');
    console.log('  ─────────────────────────────────────────────');
    console.log(`  Jefe:     ${ownerUsername} / ${ownerPassword}`);
    console.log(`  Empleado: ${employeeUsername} / ${employeePassword}`);
    console.log(`  Sucursal: ${locationId}`);
    if (users[0]?.phone) {
      console.log(`  WhatsApp del Jefe: ${users[0].phone}`);
    } else {
      console.log('  WhatsApp del Jefe: sin teléfono (edítalo en Equipo o con SEED_OWNER_PHONE).');
    }
    console.log('');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[seed] error:', error);
  process.exitCode = 1;
});
