import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';
import { z } from 'zod';

/**
 * Configuración central de la API.
 *
 * En desarrollo se permiten valores por defecto para arrancar sin fricción.
 * En producción (`NODE_ENV=production`) el arranque falla si faltan secretos.
 */

const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('true')
  .transform((value) => value === 'true');

const severitySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://postgres:alohawin@127.0.0.1:55432/alohawin'),
  DATABASE_SSL: booleanFromEnv.default('false'),

  JWT_SECRET: z.string().min(32).optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  CORS_ORIGIN: z.string().default('*'),
  TRUST_PROXY: booleanFromEnv.default('false'),

  SIGNING_PRIVATE_KEY_PEM: z.string().optional(),
  SIGNING_KEY_ID: z.string().default('dev-2026-11'),

  WORKERS_ENABLED: booleanFromEnv.default('true'),

  WHATSAPP_ENABLED: booleanFromEnv.default('true'),
  WHATSAPP_DRY_RUN: booleanFromEnv.default('true'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_TEMPLATE_NAME: z.string().default('alohawin_alerta_descuadre'),
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('es_MX'),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  WHATSAPP_MIN_SEVERITY: severitySchema.default('HIGH'),
  WHATSAPP_DEFAULT_COUNTRY_CODE: z.string().regex(/^\d{1,3}$/).default('52'),
});

export type Config = z.infer<typeof envSchema> & {
  signingPrivateKeyPem: string;
  jwtSecret: string;
};

let ephemeralSigningKey: string | null = null;

function getSigningKeyPem(env: NodeJS.ProcessEnv, isProduction: boolean): string {
  if (env.SIGNING_PRIVATE_KEY_PEM) {
    return env.SIGNING_PRIVATE_KEY_PEM.replace(/\\n/g, '\n');
  }

  if (isProduction) {
    throw new Error('SIGNING_PRIVATE_KEY_PEM es obligatorio en producción.');
  }

  // Clave efímera para desarrollo. Las firmas dejan de verificar al reiniciar,
  // lo cual es aceptable en local pero nunca en producción.
  if (!ephemeralSigningKey) {
    const { privateKey } = generateKeyPairSync('ed25519');
    ephemeralSigningKey = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  }
  return ephemeralSigningKey;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida: ${issues}`);
  }

  const base = parsed.data;
  const isProduction = base.NODE_ENV === 'production';

  if (isProduction && !base.JWT_SECRET) {
    throw new Error('JWT_SECRET es obligatorio en producción (mínimo 32 caracteres).');
  }
  if (isProduction && !base.DATABASE_SSL) {
    // Cloud SQL normalmente exige TLS; solo advertimos para no bloquear proxies.
    // El operador puede habilitarlo con DATABASE_SSL=true.
    console.warn('[config] DATABASE_SSL=false en producción; verifica la conexión a Cloud SQL.');
  }
  if (isProduction && base.WHATSAPP_DRY_RUN) {
    console.warn('[config] WHATSAPP_DRY_RUN=true en producción: no se enviarán mensajes reales.');
  }

  return {
    ...base,
    jwtSecret:
      base.JWT_SECRET ?? 'alohawin-dev-secret-no-usar-en-produccion-0123456789',
    signingPrivateKeyPem: getSigningKeyPem(env, isProduction),
  };
}
