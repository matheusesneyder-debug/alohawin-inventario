import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';
import type { Pool } from 'pg';
import {
  buildPushCopy,
  type AlertKind,
  type AlertSeverity,
} from '../audits/audit-copy.js';

/**
 * Envío de notificaciones con FCM HTTP v1.
 *
 * · Una notificación por auditoría y jefe (no una por bebida).
 * · Deduplicación por push_deliveries.dedupe_key.
 * · Los tokens inválidos se desactivan.
 * · Si hay fallos, el worker reintenta el evento con backoff; los envíos ya
 *   exitosos se omiten por la clave de deduplicación.
 */

export interface PushAlert {
  id: string;
  beverageName: string;
  kind: AlertKind;
  expectedQty: number;
  countedQty: number;
  differenceQty: number;
  severity: AlertSeverity;
}

export interface SendAuditPushInput {
  auditId: string;
  locationId: string;
  alerts: PushAlert[];
  gapDays: number;
}

export interface ManagerNoticeInput {
  auditId: string;
  locationId: string;
  title: string;
  body: string;
  severity: AlertSeverity;
  deepLink: string;
}

export interface PushSummary {
  sent: number;
  failed: number;
  skipped: number;
}

interface RecipientRow {
  user_id: string;
  device_token_id: string;
  fcm_token: string;
}

interface DeliveryRow {
  id: string;
  status: string;
  attempts: number;
  fcm_token: string;
  device_token_id: string;
}

interface DispatchInput {
  auditId: string;
  locationId: string;
  title: string;
  body: string;
  severity: AlertSeverity;
  deepLink: string;
  dedupePrefix: string;
}

const MAX_ATTEMPTS = 3;
const BATCH_SIZE = 500;

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function getMessagingClient() {
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault() });
  }
  return getMessaging();
}

function isInvalidTokenError(code: string | undefined): boolean {
  return (
    code === 'messaging/registration-token-not-registered' ||
    code === 'messaging/invalid-registration-token' ||
    code === 'messaging/invalid-argument'
  );
}

async function dispatchToManagers(
  pool: Pool,
  input: DispatchInput,
): Promise<PushSummary> {
  const recipients = await pool.query<RecipientRow>(
    `SELECT u.id AS user_id,
            dt.id AS device_token_id,
            dt.fcm_token
       FROM users u
       JOIN roles r ON r.id = u.role_id AND r.code = 'MANAGER'
       JOIN user_locations ul ON ul.user_id = u.id AND ul.location_id = $1
       JOIN device_tokens dt
         ON dt.user_id = u.id
        AND dt.is_active
        AND dt.notifications_enabled
      WHERE u.is_active
      ORDER BY u.id, dt.id`,
    [input.locationId],
  );

  if (!recipients.rowCount) {
    return { sent: 0, failed: 0, skipped: 0 };
  }

  const deliveries: DeliveryRow[] = [];
  let skipped = 0;

  for (const recipient of recipients.rows) {
    const dedupeKey = `${input.dedupePrefix}:${input.auditId}:${recipient.user_id}:${recipient.device_token_id}`;

    const existing = await pool.query<{ id: string; status: string; attempts: number }>(
      `SELECT id, status, attempts
         FROM push_deliveries
        WHERE dedupe_key = $1`,
      [dedupeKey],
    );

    const current = existing.rows[0];
    if (current) {
      if (current.status === 'SENT' || current.status === 'SKIPPED') {
        skipped += 1;
        continue;
      }
      if (current.attempts >= MAX_ATTEMPTS) {
        skipped += 1;
        continue;
      }
      deliveries.push({
        id: current.id,
        status: current.status,
        attempts: current.attempts,
        fcm_token: recipient.fcm_token,
        device_token_id: recipient.device_token_id,
      });
      continue;
    }

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO push_deliveries
         (audit_id, recipient_id, device_token_id, dedupe_key,
          title, body, deep_link, severity, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'QUEUED')
       RETURNING id`,
      [
        input.auditId,
        recipient.user_id,
        recipient.device_token_id,
        dedupeKey,
        input.title,
        input.body,
        input.deepLink,
        input.severity,
      ],
    );

    deliveries.push({
      id: inserted.rows[0]!.id,
      status: 'QUEUED',
      attempts: 0,
      fcm_token: recipient.fcm_token,
      device_token_id: recipient.device_token_id,
    });
  }

  if (deliveries.length === 0) {
    return { sent: 0, failed: 0, skipped };
  }

  const messaging = getMessagingClient();
  const invalidTokenIds: string[] = [];
  let sent = 0;
  let failed = 0;

  for (let offset = 0; offset < deliveries.length; offset += BATCH_SIZE) {
    const chunk = deliveries.slice(offset, offset + BATCH_SIZE);

    await pool.query(
      `UPDATE push_deliveries
          SET attempts = attempts + 1, status = 'QUEUED', last_error = NULL
        WHERE id = ANY($1::uuid[])`,
      [chunk.map((delivery) => delivery.id)],
    );

    const message: MulticastMessage = {
      tokens: chunk.map((delivery) => delivery.fcm_token),
      notification: {
        title: input.title,
        body: input.body,
      },
      data: {
        type: 'DISCREPANCY',
        auditId: input.auditId,
        severity: input.severity,
        deepLink: input.deepLink,
      },
      android: {
        priority: 'high',
        ttl: 86_400_000,
        collapseKey: `descuadres-${input.auditId}`,
        notification: {
          channelId: 'descuadres',
          sound: 'default',
          clickAction: 'OPEN_ALERTS',
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
          'apns-collapse-id': `descuadres-${input.auditId}`.slice(0, 64),
        },
        payload: {
          aps: {
            sound: 'default',
            badge: 1,
            'thread-id': 'descuadres',
            'interruption-level': 'time-sensitive',
          } as never,
        },
      },
    };

    try {
      const response = await messaging.sendEachForMulticast(message);
      const updates: Promise<unknown>[] = [];

      response.responses.forEach((result, index) => {
        const delivery = chunk[index]!;
        if (result.success) {
          sent += 1;
          updates.push(
            pool.query(
              `UPDATE push_deliveries
                  SET status = 'SENT', fcm_message_id = $2,
                      sent_at = now(), last_error = NULL
                WHERE id = $1`,
              [delivery.id, result.messageId],
            ),
          );
        } else {
          failed += 1;
          const code = result.error?.code;
          if (isInvalidTokenError(code)) invalidTokenIds.push(delivery.device_token_id);
          updates.push(
            pool.query(
              `UPDATE push_deliveries
                  SET status = 'FAILED', last_error = $2
                WHERE id = $1`,
              [delivery.id, `${code ?? 'FCM_ERROR'}: ${result.error?.message ?? 'sin detalle'}`],
            ),
          );
        }
      });

      await Promise.all(updates);
    } catch (error) {
      failed += chunk.length;
      await pool.query(
        `UPDATE push_deliveries
            SET status = 'FAILED', last_error = $2
          WHERE id = ANY($1::uuid[])`,
        [chunk.map((delivery) => delivery.id), (error as Error).message],
      );
      throw error;
    }
  }

  if (invalidTokenIds.length > 0) {
    await pool.query(
      `UPDATE device_tokens SET is_active = false WHERE id = ANY($1::uuid[])`,
      [invalidTokenIds],
    );
  }

  return { sent, failed, skipped };
}

export async function sendAuditPush(
  pool: Pool,
  input: SendAuditPushInput,
): Promise<PushSummary> {
  const copy = buildPushCopy(
    input.alerts.map((alert) => ({
      beverageName: alert.beverageName,
      kind: alert.kind,
      expectedQty: alert.expectedQty,
      countedQty: alert.countedQty,
      differenceQty: alert.differenceQty,
      severity: alert.severity,
      gapDays: input.gapDays,
    })),
    input.gapDays,
  );

  return dispatchToManagers(pool, {
    auditId: input.auditId,
    locationId: input.locationId,
    title: copy.title,
    body: copy.body,
    severity: input.alerts.reduce<AlertSeverity>(
      (max, alert) =>
        SEVERITY_RANK[alert.severity] > SEVERITY_RANK[max] ? alert.severity : max,
      'LOW',
    ),
    deepLink: `alohawin://alertas/${input.auditId}`,
    dedupePrefix: 'ALERT_GROUP',
  });
}

export async function sendManagerNotice(
  pool: Pool,
  input: ManagerNoticeInput,
): Promise<PushSummary> {
  return dispatchToManagers(pool, {
    auditId: input.auditId,
    locationId: input.locationId,
    title: input.title,
    body: input.body,
    severity: input.severity,
    deepLink: input.deepLink,
    dedupePrefix: 'NOTICE',
  });
}
