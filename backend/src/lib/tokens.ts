import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { Config } from '../config.js';

export interface AccessTokenPayload {
  sub: string;
  role: 'EMPLOYEE' | 'MANAGER';
  name: string;
}

const ALG = 'HS256';

function secretKey(config: Config): Uint8Array {
  return new TextEncoder().encode(config.jwtSecret);
}

export async function signAccessToken(
  config: Config,
  payload: AccessTokenPayload,
): Promise<{ token: string; expiresIn: number; expiresAt: Date }> {
  const expiresIn = config.ACCESS_TOKEN_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + expiresIn * 1000);

  const token = await new SignJWT({ role: payload.role, name: payload.name })
    .setProtectedHeader({ alg: ALG, typ: 'JWT' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setIssuer('alohawin')
    .setAudience('alohawin-app')
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secretKey(config));

  return { token, expiresIn, expiresAt };
}

export async function verifyAccessToken(
  config: Config,
  token: string,
): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(config), {
      issuer: 'alohawin',
      audience: 'alohawin-app',
      algorithms: [ALG],
    });
    if (typeof payload.sub !== 'string') return null;
    if (payload.role !== 'EMPLOYEE' && payload.role !== 'MANAGER') return null;
    return {
      sub: payload.sub,
      role: payload.role,
      name: typeof payload.name === 'string' ? payload.name : '',
    };
  } catch {
    return null;
  }
}

/** Refresh token opaco: solo se guarda su hash SHA-256 en la base. */
export function createRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(48).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function newId(): string {
  return randomUUID();
}

export function newTempPassword(): string {
  // Sin caracteres ambiguos (0/O, 1/l/I).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  let out = '';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}
