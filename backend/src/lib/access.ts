import type { Pool } from 'pg';
import { AppError } from './errors.js';
import type { AuthUser } from '../types.js';

/**
 * Nunca se confía en el locationId del cliente: se valida contra
 * user_locations. Si no se envía, se usa la sucursal predeterminada.
 */
export async function resolveLocation(
  pool: Pool,
  user: AuthUser,
  requestedLocationId?: string | null,
): Promise<string> {
  if (requestedLocationId) {
    const access = await pool.query(
      `SELECT 1
         FROM user_locations ul
         JOIN locations l ON l.id = ul.location_id AND l.is_active
        WHERE ul.user_id = $1 AND ul.location_id = $2`,
      [user.id, requestedLocationId],
    );
    if (!access.rowCount) {
      throw new AppError('LOCATION_FORBIDDEN', 403, 'No tienes acceso a esta sucursal.');
    }
    return requestedLocationId;
  }

  if (user.defaultLocationId) return user.defaultLocationId;

  const first = await pool.query<{ location_id: string }>(
    `SELECT ul.location_id
       FROM user_locations ul
       JOIN locations l ON l.id = ul.location_id AND l.is_active
      WHERE ul.user_id = $1
      ORDER BY ul.is_default DESC, ul.created_at
      LIMIT 1`,
    [user.id],
  );
  const locationId = first.rows[0]?.location_id;
  if (!locationId) {
    throw new AppError(
      'LOCATION_REQUIRED',
      409,
      'Tu usuario no tiene una sucursal asignada. Pide al Jefe que te asigne una.',
    );
  }
  return locationId;
}
