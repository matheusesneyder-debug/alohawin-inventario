import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../app.js';
import type { AuthService } from '../../lib/auth-service.js';
import { AppError } from '../../lib/errors.js';
import { hashPassword, validatePassword, verifyPassword } from '../../lib/passwords.js';
import {
  createRefreshToken,
  hashRefreshToken,
  signAccessToken,
  type AccessTokenPayload,
} from '../../lib/tokens.js';

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, 'Usa 3–32 caracteres: letras minúsculas, números, punto, guion o guion bajo.');

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(1).max(120).default('web'),
  userAgent: z.string().trim().max(512).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(512),
  deviceId: z.string().trim().min(1).max(120).default('web'),
  userAgent: z.string().trim().max(512).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128),
});

interface LoginUserRow {
  id: string;
  username: string;
  password_hash: string;
  full_name: string;
  role_code: 'EMPLOYEE' | 'MANAGER';
  phone: string | null;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: Date | null;
  must_change_password: boolean;
}

export async function publicUser(deps: AppDeps, auth: AuthService, userId: string) {
  const user = await auth.loadUser(userId);
  if (!user) throw new AppError('ACCOUNT_DISABLED', 403, 'Tu cuenta está desactivada.');

  const locations = await deps.pool.query<{
    id: string;
    name: string;
    timezone: string;
    currency: string;
    is_default: boolean;
  }>(
    `SELECT l.id, l.name, l.timezone, l.currency, ul.is_default
       FROM user_locations ul
       JOIN locations l ON l.id = ul.location_id
      WHERE ul.user_id = $1
      ORDER BY ul.is_default DESC, l.name`,
    [userId],
  );

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    phone: user.phone,
    whatsappAlertsEnabled: user.whatsappAlertsEnabled,
    mustChangePassword: user.mustChangePassword,
    locations: locations.rows.map((row) => ({
      id: row.id,
      name: row.name,
      timezone: row.timezone,
      currency: row.currency,
      isDefault: row.is_default,
    })),
  };
}

async function issueSession(
  deps: AppDeps,
  userId: string,
  role: AccessTokenPayload['role'],
  name: string,
  deviceId: string,
  userAgent: string | null,
) {
  const access = await signAccessToken(deps.config, { sub: userId, role, name });
  const refresh = createRefreshToken();
  const expiresAt = new Date(Date.now() + deps.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000);

  await deps.pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, device_id, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, refresh.hash, deviceId, userAgent, expiresAt],
  );

  return {
    accessToken: access.token,
    tokenType: 'Bearer' as const,
    expiresIn: access.expiresIn,
    refreshToken: refresh.token,
    refreshExpiresAt: expiresAt.toISOString(),
  };
}

export function registerAuthRoutes(app: FastifyInstance, deps: AppDeps, auth: AuthService): void {
  const { pool } = deps;

  app.post(
    '/v1/auth/login',
    { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (request) => {
      const body = loginSchema.parse(request.body ?? {});
      const result = await pool.query<LoginUserRow>(
        `SELECT u.id, u.username::text, u.password_hash, u.full_name,
                r.code AS role_code, u.phone, u.is_active,
                u.failed_login_attempts, u.locked_until, u.must_change_password
           FROM users u
           JOIN roles r ON r.id = u.role_id
          WHERE u.username = $1`,
        [body.username.toLowerCase()],
      );
      const row = result.rows[0];

      if (!row) {
        throw new AppError('INVALID_CREDENTIALS', 401, 'Usuario o contraseña incorrectos.');
      }
      if (!row.is_active) {
        throw new AppError('ACCOUNT_DISABLED', 403, 'Tu cuenta está desactivada.');
      }
      if (row.locked_until && row.locked_until.getTime() > Date.now()) {
        throw new AppError(
          'ACCOUNT_LOCKED',
          423,
          'La cuenta está bloqueada temporalmente por intentos fallidos. Intenta más tarde.',
          { lockedUntil: row.locked_until.toISOString() },
        );
      }

      const passwordOk = await verifyPassword(row.password_hash, body.password);
      if (!passwordOk) {
        const attempts = row.failed_login_attempts + 1;
        const shouldLock = attempts >= deps.config.LOGIN_MAX_ATTEMPTS;
        await pool.query(
          `UPDATE users
              SET failed_login_attempts = $2,
                  locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE NULL END
            WHERE id = $1`,
          [row.id, shouldLock ? 0 : attempts, shouldLock, deps.config.LOGIN_LOCK_MINUTES],
        );

        if (shouldLock) {
          throw new AppError(
            'ACCOUNT_LOCKED',
            423,
            `Demasiados intentos. La cuenta se bloqueó por ${deps.config.LOGIN_LOCK_MINUTES} minutos.`,
          );
        }
        throw new AppError('INVALID_CREDENTIALS', 401, 'Usuario o contraseña incorrectos.');
      }

      await pool.query(
        `UPDATE users
            SET failed_login_attempts = 0,
                locked_until = NULL,
                last_login_at = now()
          WHERE id = $1`,
        [row.id],
      );

      const session = await issueSession(
        deps,
        row.id,
        row.role_code,
        row.full_name,
        body.deviceId,
        body.userAgent ?? request.headers['user-agent'] ?? null,
      );

      return {
        ...session,
        user: await publicUser(deps, auth, row.id),
      };
    },
  );

  app.post(
    '/v1/auth/refresh',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request) => {
      const body = refreshSchema.parse(request.body ?? {});
      const tokenHash = hashRefreshToken(body.refreshToken);

      const result = await pool.query<{
        id: string;
        user_id: string;
        device_id: string;
        revoked_at: Date | null;
        expires_at: Date;
        role_code: 'EMPLOYEE' | 'MANAGER';
        full_name: string;
        is_active: boolean;
      }>(
        `SELECT rt.id, rt.user_id, rt.device_id, rt.revoked_at, rt.expires_at,
                r.code AS role_code, u.full_name, u.is_active
           FROM refresh_tokens rt
           JOIN users u ON u.id = rt.user_id
           JOIN roles r ON r.id = u.role_id
          WHERE rt.token_hash = $1`,
        [tokenHash],
      );
      const row = result.rows[0];

      if (!row) {
        throw new AppError('REFRESH_INVALID', 401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
      }
      if (row.revoked_at) {
        // Reuso de un refresh ya rotado: se cierran todas las sesiones del usuario.
        await pool.query(
          'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [row.user_id],
        );
        throw new AppError('REFRESH_REUSED', 401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
      }
      if (row.expires_at.getTime() <= Date.now()) {
        throw new AppError('REFRESH_EXPIRED', 401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
      }
      if (!row.is_active) {
        throw new AppError('ACCOUNT_DISABLED', 403, 'Tu cuenta está desactivada.');
      }

      const session = await issueSession(
        deps,
        row.user_id,
        row.role_code,
        row.full_name,
        body.deviceId || row.device_id,
        body.userAgent ?? request.headers['user-agent'] ?? null,
      );

      await pool.query(
        `UPDATE refresh_tokens
            SET revoked_at = now(), last_used_at = now()
          WHERE id = $1`,
        [row.id],
      );

      return { ...session, user: await publicUser(deps, auth, row.user_id) };
    },
  );

  app.post('/v1/auth/logout', async (request, reply) => {
    const parsed = z
      .object({ refreshToken: z.string().min(20).max(512).optional() })
      .safeParse(request.body ?? {});
    if (parsed.success && parsed.data.refreshToken) {
      await pool.query(
        `UPDATE refresh_tokens
            SET revoked_at = COALESCE(revoked_at, now())
          WHERE token_hash = $1`,
        [hashRefreshToken(parsed.data.refreshToken)],
      );
    }
    reply.status(204);
    return null;
  });

  app.get('/v1/me', { preHandler: auth.authenticate }, async (request) => {
    return publicUser(deps, auth, request.authUser.id);
  });

  app.post(
    '/v1/me/password',
    { preHandler: auth.authenticate },
    async (request) => {
      const body = changePasswordSchema.parse(request.body ?? {});
      if (body.currentPassword === body.newPassword) {
        throw new AppError('PASSWORD_UNCHANGED', 422, 'La nueva contraseña debe ser diferente.');
      }
      const issues = validatePassword(body.newPassword);
      if (issues.length > 0) {
        throw new AppError('WEAK_PASSWORD', 422, issues[0]!.message, issues);
      }

      const result = await pool.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [request.authUser.id],
      );
      const currentHash = result.rows[0]?.password_hash;
      if (!currentHash || !(await verifyPassword(currentHash, body.currentPassword))) {
        throw new AppError('INVALID_CREDENTIALS', 401, 'Tu contraseña actual no es correcta.');
      }

      const newHash = await hashPassword(body.newPassword);
      await pool.query(
        `UPDATE users
            SET password_hash = $2,
                must_change_password = false,
                failed_login_attempts = 0,
                locked_until = NULL
          WHERE id = $1`,
        [request.authUser.id, newHash],
      );
      await pool.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [request.authUser.id],
      );

      await pool.query(
        `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, request_id)
         VALUES ($1, 'PASSWORD_CHANGED', 'user', $2, '{}'::jsonb, $3)`,
        [request.authUser.id, request.authUser.id, request.id],
      );

      return { ok: true, reLoginRequired: true };
    },
  );

  // Expuesto para que la PWA valide el nombre antes de enviar.
  app.get('/v1/auth/username-available', async (request) => {
    const parsed = z.object({ username: usernameSchema }).safeParse(request.query ?? {});
    if (!parsed.success) return { valid: false, available: false };
    const exists = await pool.query('SELECT 1 FROM users WHERE username = $1', [
      parsed.data.username,
    ]);
    return { valid: true, available: !exists.rowCount };
  });
}
