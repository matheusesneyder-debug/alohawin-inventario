import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { AppError } from './errors.js';
import { verifyAccessToken } from './tokens.js';
import type { AuthUser, RoleCode } from '../types.js';

interface UserRow {
  id: string;
  username: string;
  full_name: string;
  role_code: RoleCode;
  phone: string | null;
  whatsapp_alerts_enabled: boolean;
  must_change_password: boolean;
}

export interface AuthService {
  authenticate(request: FastifyRequest): Promise<void>;
  requireRole(...roles: RoleCode[]): (request: FastifyRequest) => Promise<void>;
  loadUser(userId: string): Promise<AuthUser | null>;
  listLocations(userId: string): Promise<AuthUser['locationIds']>;
}

/**
 * Carga el usuario desde la base en cada request autenticado.
 *
 * Así una desactivación o cambio de rol surte efecto de inmediato, sin esperar
 * a que caduque el access token. El costo es una consulta indexada por PK.
 */
export function createAuthService(config: Config, pool: Pool): AuthService {
  async function loadUser(userId: string): Promise<AuthUser | null> {
    const result = await pool.query<UserRow>(
      `SELECT u.id,
              u.username::text,
              u.full_name,
              r.code AS role_code,
              u.phone,
              u.whatsapp_alerts_enabled,
              u.must_change_password
         FROM users u
         JOIN roles r ON r.id = u.role_id
        WHERE u.id = $1
          AND u.is_active`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) return null;

    const locations = await pool.query<{ location_id: string; is_default: boolean }>(
      `SELECT location_id, is_default
         FROM user_locations
        WHERE user_id = $1
        ORDER BY is_default DESC, created_at`,
      [userId],
    );

    return {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role_code,
      phone: row.phone,
      whatsappAlertsEnabled: row.whatsapp_alerts_enabled,
      mustChangePassword: row.must_change_password,
      mustChangePasswordUntil: row.must_change_password ? 'required' : null,
      locationIds: locations.rows.map((location) => location.location_id),
      defaultLocationId: locations.rows.find((location) => location.is_default)?.location_id ?? null,
    };
  }

  async function authenticate(request: FastifyRequest): Promise<void> {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 401, 'Inicia sesión para continuar.');
    }

    const payload = await verifyAccessToken(config, header.slice(7).trim());
    if (!payload) {
      throw new AppError('TOKEN_INVALID', 401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
    }

    const user = await loadUser(payload.sub);
    if (!user) {
      throw new AppError('ACCOUNT_DISABLED', 403, 'Tu cuenta está desactivada.');
    }

    request.authUser = user;
  }

  function requireRole(...roles: RoleCode[]) {
    return async (request: FastifyRequest): Promise<void> => {
      if (!request.authUser) {
        throw new AppError('UNAUTHORIZED', 401, 'Inicia sesión para continuar.');
      }
      if (!roles.includes(request.authUser.role)) {
        throw new AppError('ROLE_FORBIDDEN', 403, 'No tienes permiso para esta acción.');
      }
    };
  }

  async function listLocations(userId: string): Promise<string[]> {
    const result = await pool.query<{ location_id: string }>(
      'SELECT location_id FROM user_locations WHERE user_id = $1',
      [userId],
    );
    return result.rows.map((row) => row.location_id);
  }

  return { authenticate, requireRole, loadUser, listLocations };
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthUser;
  }
  interface FastifyReply {
    _unused?: never;
  }
}

export type { FastifyReply };
