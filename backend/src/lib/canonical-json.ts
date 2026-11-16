import { createHash } from 'node:crypto';

/**
 * JSON canónico: claves ordenadas, sin espacios, arrays en su orden.
 * Cualquier cambio en el contenido produce un hash distinto.
 *
 * Se usa para calcular content_hash y para verificar la firma. Debe ser
 * idéntico en el sellado y en la verificación; por eso vive en un solo lugar.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) {
    throw new Error('canonicalJson no admite undefined');
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('canonicalJson no admite NaN/Infinity');
    return JSON.stringify(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new Error(`Tipo no soportado en canonicalJson: ${typeof value}`);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
