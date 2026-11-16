import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

/**
 * Canal WhatsApp Cloud API (Meta).
 *
 * Reglas de negocio:
 *   · Solo se inicia conversación con una plantilla aprobada.
 *   · Se encola en `whatsapp_deliveries` dentro de la misma transacción que
 *     crea la alerta (vía outbox), con deduplicación por alerta/destinatario.
 *   · En desarrollo `WHATSAPP_DRY_RUN=true` registra la entrega sin llamar a Meta.
 */

import type { Config } from '../../config.js';

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface WhatsAppConfig {
  enabled: boolean;
  dryRun: boolean;
  phoneNumberId?: string | undefined;
  accessToken?: string | undefined;
  templateName: string;
  templateLanguage: string;
  apiVersion: string;
  minSeverity: Severity;
}

/** Adapta la configuración general de la API al contrato del canal. */
export function whatsappConfigFrom(config: Config): WhatsAppConfig {
  return {
    enabled: config.WHATSAPP_ENABLED,
    dryRun: config.WHATSAPP_DRY_RUN,
    phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: config.WHATSAPP_ACCESS_TOKEN,
    templateName: config.WHATSAPP_TEMPLATE_NAME,
    templateLanguage: config.WHATSAPP_TEMPLATE_LANGUAGE,
    apiVersion: config.WHATSAPP_API_VERSION,
    minSeverity: config.WHATSAPP_MIN_SEVERITY,
  };
}

const SEVERITY_RANK: Record<Severity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const SEVERITY_LABEL: Record<Severity, string> = {
  LOW: 'Baja',
  MEDIUM: 'Media',
  HIGH: 'Alta',
  CRITICAL: 'Crítica',
};

export interface WhatsAppTemplateMessage {
  to: string;
  templateName: string;
  language: string;
  /** Variables del cuerpo, en orden. */
  variables: string[];
}

export interface WhatsAppSendResult {
  providerMessageId: string;
  dryRun: boolean;
}

export class WhatsAppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'WhatsAppError';
  }
}

export async function sendWhatsAppTemplate(
  config: WhatsAppConfig,
  message: WhatsAppTemplateMessage,
): Promise<WhatsAppSendResult> {
  if (config.dryRun) {
    return { providerMessageId: `dry-run-${randomUUID()}`, dryRun: true };
  }

  if (!config.phoneNumberId || !config.accessToken) {
    throw new WhatsAppError(
      'WHATSAPP_NOT_CONFIGURED',
      'Falta WHATSAPP_PHONE_NUMBER_ID o WHATSAPP_ACCESS_TOKEN.',
    );
  }

  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: message.to,
    type: 'template',
    template: {
      name: message.templateName,
      language: { code: message.language },
      components: [
        {
          type: 'body',
          parameters: message.variables.map((text) => ({ type: 'text', text })),
        },
      ],
    },
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { code?: number; message?: string; type?: string };
  };

  if (!response.ok) {
    throw new WhatsAppError(
      `META_${payload.error?.code ?? response.status}`,
      payload.error?.message ?? `Meta respondió ${response.status}.`,
    );
  }

  const providerMessageId = payload.messages?.[0]?.id;
  if (!providerMessageId) {
    throw new WhatsAppError('META_NO_MESSAGE_ID', 'Meta no devolvió el id del mensaje.');
  }

  return { providerMessageId, dryRun: false };
}

interface AlertForWhatsApp {
  id: string;
  beverage_id: string;
  beverage_name: string;
  message: string;
  severity: Severity;
  business_date: string;
  location_id: string;
  location_name: string;
}

interface RecipientRow {
  id: string;
  phone: string;
}

async function buildRecipients(
  pool: Pool,
  locationId: string,
): Promise<RecipientRow[]> {
  const result = await pool.query<RecipientRow>(
    `SELECT DISTINCT u.id, u.phone
       FROM users u
       JOIN roles r ON r.id = u.role_id AND r.code = 'MANAGER'
       JOIN user_locations ul ON ul.user_id = u.id AND ul.location_id = $1
      WHERE u.is_active
        AND u.whatsapp_alerts_enabled
        AND u.phone IS NOT NULL`,
    [locationId],
  );
  return result.rows.filter((row): row is RecipientRow => Boolean(row.phone));
}

/**
 * Encola un mensaje por alerta y Jefe con teléfono. Es idempotente: el outbox
 * puede reintentar sin duplicar mensajes.
 */
export async function queueWhatsAppForAudit(
  pool: Pool,
  auditId: string,
  config: WhatsAppConfig,
): Promise<{ queued: number; skipped: number; reason?: string }> {
  if (!config.enabled) return { queued: 0, skipped: 0, reason: 'disabled' };

  const alerts = await pool.query<AlertForWhatsApp>(
    `SELECT da.id, da.beverage_id, b.name AS beverage_name, da.message,
            da.severity, sa.business_date::text, sa.location_id,
            l.name AS location_name
       FROM discrepancy_alerts da
       JOIN shift_audits sa ON sa.id = da.audit_id
       JOIN locations l ON l.id = sa.location_id
       JOIN beverages b ON b.id = da.beverage_id
      WHERE da.audit_id = $1
        AND da.status <> 'DISMISSED'`,
    [auditId],
  );

  const relevant = alerts.rows.filter(
    (alert) => SEVERITY_RANK[alert.severity] >= SEVERITY_RANK[config.minSeverity],
  );
  if (relevant.length === 0) {
    return { queued: 0, skipped: alerts.rows.length, reason: 'below_min_severity' };
  }

  const locationId = relevant[0]!.location_id;
  const recipients = await buildRecipients(pool, locationId);
  if (recipients.length === 0) {
    return { queued: 0, skipped: relevant.length, reason: 'no_recipients' };
  }

  let queued = 0;
  for (const alert of relevant) {
    for (const recipient of recipients) {
      const variables = [
        alert.location_name,
        alert.beverage_name,
        alert.message,
        SEVERITY_LABEL[alert.severity],
        alert.business_date,
      ];
      const inserted = await pool.query(
        `INSERT INTO whatsapp_deliveries
           (audit_id, alert_id, recipient_id, phone_e164, dedupe_key,
            template_name, template_language, variables, severity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          auditId,
          alert.id,
          recipient.id,
          recipient.phone,
          `WA:${alert.id}:${recipient.id}`,
          config.templateName,
          config.templateLanguage,
          JSON.stringify(variables),
          alert.severity,
        ],
      );
      queued += inserted.rowCount ?? 0;
    }
  }

  return { queued, skipped: relevant.length * recipients.length - queued };
}

/** Aviso cuando falta el cierre anterior (sin alertas puntuales). */
export async function queueWhatsAppNoBaseline(
  pool: Pool,
  auditId: string,
  locationId: string,
  config: WhatsAppConfig,
): Promise<{ queued: number }> {
  if (!config.enabled) return { queued: 0 };

  const location = await pool.query<{ name: string; business_date: string }>(
    `SELECT l.name, sa.business_date::text
       FROM shift_audits sa
       JOIN locations l ON l.id = sa.location_id
      WHERE sa.id = $1 AND sa.location_id = $2`,
    [auditId, locationId],
  );
  const row = location.rows[0];
  if (!row) return { queued: 0 };

  const recipients = await buildRecipients(pool, locationId);
  let queued = 0;
  for (const recipient of recipients) {
    const inserted = await pool.query(
      `INSERT INTO whatsapp_deliveries
         (audit_id, alert_id, recipient_id, phone_e164, dedupe_key,
          template_name, template_language, variables, severity)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7::jsonb, 'MEDIUM')
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        auditId,
        recipient.id,
        recipient.phone,
        `WA:NO_BASELINE:${auditId}:${recipient.id}`,
        config.templateName,
        config.templateLanguage,
        JSON.stringify([
          row.name,
          'Cierre anterior',
          'No hay cierre de ayer para comparar la apertura de hoy.',
          SEVERITY_LABEL.MEDIUM,
          row.business_date,
        ]),
      ],
    );
    queued += inserted.rowCount ?? 0;
  }
  return { queued };
}
