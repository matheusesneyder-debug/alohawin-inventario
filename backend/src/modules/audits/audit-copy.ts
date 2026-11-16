/**
 * Mensajes de alerta en lenguaje natural.
 * Una sola fuente para la push, la bandeja in-app y el historial.
 */

export type AlertKind = 'SHORTAGE' | 'SURPLUS' | 'MISSING_COUNT';
export type AlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface AlertCopyInput {
  beverageName: string;
  kind: AlertKind;
  expectedQty: number;
  countedQty: number;
  differenceQty: number;
  severity: AlertSeverity;
  gapDays: number;
}

const numberFormatter = new Intl.NumberFormat('es-MX', {
  maximumFractionDigits: 1,
});

export function formatQty(value: number): string {
  return numberFormatter.format(Math.abs(value));
}

export function unitsLabel(value: number): string {
  return Math.abs(value) === 1 ? 'unidad' : 'unidades';
}

function gapSuffix(gapDays: number): string {
  if (gapDays <= 1) return ' entre el cierre de ayer y la apertura de hoy.';
  return ` respecto al último cierre disponible, de hace ${gapDays} días.`;
}

export function buildAlertMessage(input: AlertCopyInput): string {
  const qtyNumber = Math.abs(input.differenceQty || input.expectedQty);
  const qty = formatQty(qtyNumber);
  const units = unitsLabel(qtyNumber);

  if (input.kind === 'MISSING_COUNT') {
    return `No se contó ${input.beverageName} en la apertura. Ayer cerramos con ${formatQty(
      input.expectedQty,
    )} ${unitsLabel(input.expectedQty)}.`;
  }

  if (input.kind === 'SURPLUS') {
    return `Sobran ${qty} ${units} de ${input.beverageName}${gapSuffix(input.gapDays)}`;
  }

  return `Faltan ${qty} ${units} de ${input.beverageName}${gapSuffix(input.gapDays)}`;
}

/**
 * Cuerpo de la push. Si hay varias bebidas afectadas, se manda un resumen
 * (una sola notificación por auditoría) y el detalle queda en la app.
 */
export function buildPushCopy(
  alerts: AlertCopyInput[],
  gapDays: number,
): { title: string; body: string; severity: AlertSeverity } {
  const ordered = [...alerts].sort((a, b) => {
    const rank: Record<AlertSeverity, number> = {
      CRITICAL: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1,
    };
    return rank[b.severity] - rank[a.severity] || Math.abs(b.differenceQty) - Math.abs(a.differenceQty);
  });

  const top = ordered[0];
  if (!top) {
    return {
      title: 'Alerta de inventario',
      body: 'Hay una diferencia de inventario por revisar.',
      severity: 'MEDIUM',
    };
  }

  const severity = ordered.reduce<AlertSeverity>((max, alert) => {
    const rank: Record<AlertSeverity, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
    return rank[alert.severity] > rank[max] ? alert.severity : max;
  }, 'LOW');

  if (ordered.length === 1) {
    return {
      title: '¡Alerta de descuadre!',
      body: truncate(buildAlertMessage(top), 180),
      severity,
    };
  }

  const rest = ordered.length - 1;
  const restLabel = rest === 1 ? '1 bebida más' : `${rest} bebidas más`;

  let body: string;
  if (top.kind === 'MISSING_COUNT') {
    body = `No se contó ${top.beverageName} y hay ${restLabel} con diferencias. Toca para revisar.`;
  } else if (top.kind === 'SURPLUS') {
    body = `Sobran ${formatQty(top.differenceQty)} ${unitsLabel(
      top.differenceQty,
    )} de ${top.beverageName} y hay ${restLabel}. Toca para revisar.`;
  } else {
    body = `Faltan ${formatQty(top.differenceQty)} ${unitsLabel(
      top.differenceQty,
    )} de ${top.beverageName} y hay ${restLabel}. Toca para revisar.`;
  }

  if (gapDays > 1) {
    body += ' Comparamos con el último cierre disponible.';
  }

  return {
    title: '¡Alerta de descuadre!',
    body: truncate(body, 180),
    severity,
  };
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}
