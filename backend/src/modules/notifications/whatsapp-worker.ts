import { setTimeout as sleep } from 'node:timers/promises';
import type { Pool } from 'pg';
import {
  sendWhatsAppTemplate,
  type WhatsAppConfig,
  type Severity,
} from './whatsapp.js';

/**
 * Worker de entregas WhatsApp.
 *
 * Reclama una fila con FOR UPDATE SKIP LOCKED, envía la plantilla y aplica
 * backoff exponencial. Es independiente del worker de FCM: si Meta está caído,
 * las push siguen saliendo y viceversa.
 */

const MAX_ATTEMPTS = 5;

interface DeliveryRow {
  id: string;
  phone_e164: string;
  template_name: string;
  template_language: string;
  variables: unknown;
  severity: Severity;
  attempts: number;
}

function parseVariables(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item));
}

export async function processWhatsAppOnce(
  pool: Pool,
  config: WhatsAppConfig,
): Promise<boolean> {
  await pool.query(
    `UPDATE whatsapp_deliveries
        SET status = 'QUEUED', locked_at = NULL
      WHERE status = 'SENDING'
        AND locked_at < now() - interval '5 minutes'`,
  );

  const claimed = await pool.query<DeliveryRow>(
    `UPDATE whatsapp_deliveries w
        SET status = 'SENDING',
            attempts = w.attempts + 1,
            locked_at = now()
      WHERE w.id = (
        SELECT id
          FROM whatsapp_deliveries
         WHERE status = 'QUEUED'
           AND next_attempt_at <= now()
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING w.id, w.phone_e164, w.template_name, w.template_language,
                w.variables, w.severity, w.attempts`,
  );

  const row = claimed.rows[0];
  if (!row) return false;

  if (!config.enabled) {
    await pool.query(
      `UPDATE whatsapp_deliveries
          SET status = 'SKIPPED', last_error = 'Canal WhatsApp deshabilitado.'
        WHERE id = $1`,
      [row.id],
    );
    return true;
  }

  try {
    const result = await sendWhatsAppTemplate(config, {
      to: row.phone_e164,
      templateName: row.template_name,
      language: row.template_language,
      variables: parseVariables(row.variables),
    });

    await pool.query(
      `UPDATE whatsapp_deliveries
          SET status = 'SENT',
              sent_at = now(),
              provider_message_id = $2,
              error_code = NULL,
              last_error = NULL
        WHERE id = $1`,
      [row.id, result.providerMessageId],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string }).code ?? 'WHATSAPP_ERROR';

    if (row.attempts >= MAX_ATTEMPTS) {
      await pool.query(
        `UPDATE whatsapp_deliveries
            SET status = 'FAILED', error_code = $2, last_error = $3
          WHERE id = $1`,
        [row.id, code, message],
      );
    } else {
      const delaySeconds = Math.min(30 * 2 ** (row.attempts - 1), 900);
      await pool.query(
        `UPDATE whatsapp_deliveries
            SET status = 'QUEUED',
                next_attempt_at = now() + make_interval(secs => $2),
                error_code = $3,
                last_error = $4
          WHERE id = $1`,
        [row.id, delaySeconds, code, message],
      );
    }
  }

  return true;
}

export async function startWhatsAppWorker(
  pool: Pool,
  config: WhatsAppConfig,
  options: { idleMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const idleMs = options.idleMs ?? 5_000;

  while (!options.signal?.aborted) {
    const processed = await processWhatsAppOnce(pool, config);
    if (!processed) {
      await sleep(idleMs, undefined, { signal: options.signal }).catch(() => undefined);
    }
  }
}
