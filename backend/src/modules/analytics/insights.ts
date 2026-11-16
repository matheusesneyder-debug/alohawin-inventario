/**
 * Analítica didáctica: convierte números en frases que un jefe no técnico
 * puede entender y accionar. La API es la única fuente de estos textos.
 */

const numberFormatter = new Intl.NumberFormat('es-MX', {
  maximumFractionDigits: 1,
});

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

function unitWord(value: number): string {
  return Math.abs(value) === 1 ? 'unidad' : 'unidades';
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// ---------------------------------------------------------------------------
// Ventas
// ---------------------------------------------------------------------------

export interface SalesSentenceInput {
  beverageName: string;
  units: number;
  previousUnits: number | null | undefined;
  weekdayLabel: string; // "jueves"
}

export function buildSalesSentence(input: SalesSentenceInput): string {
  const units = formatNumber(input.units);
  const weekday = input.weekdayLabel.toLowerCase();
  const base = `Hoy se vendieron ${units} ${unitWord(input.units)} de ${input.beverageName}`;

  if (input.previousUnits === null || input.previousUnits === undefined) {
    return `${base}. Es la primera vez que tenemos un ${weekday} para comparar.`;
  }

  if (input.previousUnits === 0) {
    return `${base}. El ${weekday} pasado no tuvimos ventas registradas de esta bebida.`;
  }

  const delta = input.units - input.previousUnits;
  if (delta === 0) {
    return `${base}, la misma cantidad que el ${weekday} pasado.`;
  }

  const pct = Math.round((Math.abs(delta) / input.previousUnits) * 100);
  const direction = delta > 0 ? 'más' : 'menos';
  return `${base}. Esto representa un ${pct}% ${direction} que el ${weekday} pasado.`;
}

// ---------------------------------------------------------------------------
// Pedido sugerido
// ---------------------------------------------------------------------------

export interface PurchaseSuggestionInput {
  beverageName: string;
  currentStock: number;
  avgDailySales: number;
  leadTimeDays: number;
  targetCoverDays: number;
  unitsPerCase: number;
  incomingUnits?: number;
}

export interface PurchaseSuggestionResult {
  beverageName: string;
  daysOfCover: number | null;
  targetDays: number;
  targetUnits: number;
  suggestedUnits: number;
  suggestedCases: number;
  needsOrder: boolean;
  rationale: string;
}

export function buildPurchaseSuggestion(
  input: PurchaseSuggestionInput,
): PurchaseSuggestionResult {
  const incoming = Math.max(0, input.incomingUnits ?? 0);
  const stock = Math.max(0, input.currentStock);
  const avg = Math.max(0, input.avgDailySales);
  const targetDays = input.targetCoverDays + input.leadTimeDays;
  const daysOfCover = avg > 0 ? round1(stock / avg) : null;

  if (avg <= 0) {
    return {
      beverageName: input.beverageName,
      daysOfCover: null,
      targetDays,
      targetUnits: 0,
      suggestedUnits: 0,
      suggestedCases: 0,
      needsOrder: false,
      rationale:
        'Aún no hay suficientes ventas registradas para estimar cuánto pedir. ' +
        'Cuando tengas más cierres, te haremos una sugerencia.',
    };
  }

  const targetUnits = Math.ceil(avg * targetDays);
  const rawNeed = targetUnits - stock - incoming;

  if (rawNeed <= 0) {
    const cover = formatNumber(daysOfCover ?? 0);
    return {
      beverageName: input.beverageName,
      daysOfCover,
      targetDays,
      targetUnits,
      suggestedUnits: 0,
      suggestedCases: 0,
      needsOrder: false,
      rationale:
        `Con tu ritmo de ventas, el stock alcanza para ${cover} días. ` +
        'No necesitas pedir todavía.',
    };
  }

  const suggestedCases = Math.ceil(rawNeed / input.unitsPerCase);
  const suggestedUnits = suggestedCases * input.unitsPerCase;
  const cover = formatNumber(daysOfCover ?? 0);

  return {
    beverageName: input.beverageName,
    daysOfCover,
    targetDays,
    targetUnits,
    suggestedUnits,
    suggestedCases,
    needsOrder: true,
    rationale:
      `Vendes ~${formatNumber(avg)} al día. Te quedan ${formatNumber(stock)} ` +
      `${unitWord(stock)}: ${cover} días. El proveedor tarda ${input.leadTimeDays} ` +
      `días; para cubrir ${targetDays} días, pide ${suggestedCases} ` +
      `${suggestedCases === 1 ? 'caja' : 'cajas'} (${formatNumber(suggestedUnits)} unidades).`,
  };
}

// ---------------------------------------------------------------------------
// Semáforo
// ---------------------------------------------------------------------------

export type StockStatus = 'RED' | 'YELLOW' | 'GREEN' | 'NO_DATA';

export function stockStatusFor(input: {
  stock: number | null;
  daysOfCover: number | null;
  criticalStock: number;
  redMaxCoverDays: number;
  yellowMaxCoverDays: number;
}): StockStatus {
  if (input.stock === null) return 'NO_DATA';
  if (input.stock <= input.criticalStock) return 'RED';
  if (input.daysOfCover === null) return 'NO_DATA';
  if (input.daysOfCover <= input.redMaxCoverDays) return 'RED';
  if (input.daysOfCover <= input.yellowMaxCoverDays) return 'YELLOW';
  return 'GREEN';
}

// ---------------------------------------------------------------------------
// Precisión del empleado
// ---------------------------------------------------------------------------

export type AccuracyTone = 'green' | 'blue' | 'amber' | 'red' | 'gray';

export interface AccuracyClassification {
  label: 'Excelente' | 'Bueno' | 'Requiere revisión' | 'Requiere acompañamiento' | 'Sin datos';
  tone: AccuracyTone;
}

export function classifyAccuracy(accuracyPct: number | null): AccuracyClassification {
  if (accuracyPct === null || Number.isNaN(accuracyPct)) {
    return { label: 'Sin datos', tone: 'gray' };
  }
  if (accuracyPct >= 95) return { label: 'Excelente', tone: 'green' };
  if (accuracyPct >= 85) return { label: 'Bueno', tone: 'blue' };
  if (accuracyPct >= 70) return { label: 'Requiere revisión', tone: 'amber' };
  return { label: 'Requiere acompañamiento', tone: 'red' };
}

export function buildAccuracySentence(input: {
  employeeName: string;
  accuracyPct: number | null;
  incidents: number;
}): string {
  if (input.accuracyPct === null) {
    return `Aún no hay suficientes cierres para calcular la precisión de ${input.employeeName}.`;
  }

  const classification = classifyAccuracy(input.accuracyPct);
  const pct = formatNumber(input.accuracyPct);
  const incidents =
    input.incidents > 0
      ? ` por ${input.incidents} ${input.incidents === 1 ? 'descuadre' : 'descuadres'} este mes`
      : '';

  return `${input.employeeName} tiene ${pct}% de precisión en sus conteos (${classification.label})${incidents}.`;
}
