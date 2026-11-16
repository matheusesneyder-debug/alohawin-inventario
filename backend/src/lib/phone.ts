import { AppError } from './errors.js';

/**
 * Normaliza un teléfono a E.164.
 *
 * Acepta "+52 55 1234 5678", "5512345678" o "525512345678". Si el usuario
 * escribe 10 dígitos se asume el país configurado (México por defecto).
 */
export function normalizePhone(input: string, defaultCountryCode = '52'): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  const hadPlus = trimmed.startsWith('+');

  let normalized: string;
  if (hadPlus) {
    normalized = `+${digits}`;
  } else if (digits.length === 10) {
    normalized = `+${defaultCountryCode}${digits}`;
  } else {
    normalized = `+${digits}`;
  }

  if (!/^\+[1-9][0-9]{7,14}$/.test(normalized)) {
    throw new AppError(
      'INVALID_PHONE',
      422,
      'Escribe el teléfono con lada internacional, por ejemplo +52 55 1234 5678.',
    );
  }
  return normalized;
}

export function formatPhoneDisplay(phone: string | null): string | null {
  if (!phone) return null;
  const match = /^\+52(\d{2})(\d{4})(\d{4})$/.exec(phone);
  if (match) return `+52 ${match[1]} ${match[2]} ${match[3]}`;
  return phone;
}
