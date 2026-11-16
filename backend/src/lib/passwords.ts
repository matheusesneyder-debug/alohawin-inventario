import { Algorithm, hash, verify } from '@node-rs/argon2';

/**
 * Argon2id con parámetros OWASP (19 MiB, 2 iteraciones, 1 lane).
 * El hash incluye sal y parámetros; no hace falta almacenarlos aparte.
 */
const OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password, OPTIONS);
  } catch {
    return false;
  }
}

export interface PasswordPolicyIssue {
  message: string;
}

/** Reglas mínimas; el texto se comparte con la PWA. */
export function validatePassword(password: string): PasswordPolicyIssue[] {
  const issues: PasswordPolicyIssue[] = [];
  if (password.length < 10) issues.push({ message: 'Usa al menos 10 caracteres.' });
  if (password.length > 128) issues.push({ message: 'La contraseña es demasiado larga.' });
  if (!/[A-Za-z]/.test(password)) issues.push({ message: 'Incluye al menos una letra.' });
  if (!/[0-9]/.test(password)) issues.push({ message: 'Incluye al menos un número.' });
  return issues;
}
