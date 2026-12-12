import type { MeasureUnit, UnitDimension, UnitPriceBreakdown } from '../types/launch';

export const ALL_MEASURE_UNITS: MeasureUnit[] = ['г', 'мл', 'шт', 'кг', 'л'];

export function normalizeMeasureUnit(raw: unknown): MeasureUnit | null {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\./g, '');
  if (!s) return null;
  if (s === 'г' || s === 'гр' || s === 'g' || s === 'gram' || s === 'grams' || s === 'грамм') return 'г';
  if (s === 'кг' || s === 'kg' || s === 'kilogram' || s === 'килограмм') return 'кг';
  if (s === 'мл' || s === 'ml' || s === 'миллилитр') return 'мл';
  if (s === 'л' || s === 'l' || s === 'литр' || s === 'литров') return 'л';
  if (s === 'шт' || s === 'pcs' || s === 'pc' || s === 'штук' || s === 'штука' || s === 'уп') return 'шт';
  return null;
}

export function getUnitDimension(unit: MeasureUnit | null): UnitDimension {
  if (unit === 'г' || unit === 'кг') return 'mass';
  if (unit === 'мл' || unit === 'л') return 'volume';
  if (unit === 'шт') return 'piece';
  return 'unknown';
}

export function areUnitDimensionsCompatible(
  unitA: MeasureUnit | null,
  unitB: MeasureUnit | null
): boolean {
  const dimA = getUnitDimension(unitA);
  const dimB = getUnitDimension(unitB);
  if (dimA === 'unknown' || dimB === 'unknown') return false;
  return dimA === dimB;
}

export function parseQuantityAndUnit(
  rawText: unknown,
  explicitUnit?: unknown
): { size: number | null; unit: MeasureUnit | null } {
  const forcedUnit = explicitUnit ? normalizeMeasureUnit(explicitUnit) : null;
  if (typeof rawText === 'number' && Number.isFinite(rawText) && rawText > 0) {
    return { size: rawText, unit: forcedUnit };
  }

  const text = String(rawText ?? '').trim();
  if (!text) return { size: null, unit: forcedUnit };

  // Match patterns like "200 г", "0,5 кг", "330мл", "1.5 л", "10 шт" (avoid \b because Cyrillic is non-\w in JS)
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(кг|мл|шт|гр|г|л|kg|ml|g|l|pcs)(?=$|[\s.,;)/])/i);
  if (match) {
    const size = Number(match[1].replace(',', '.'));
    const unit = normalizeMeasureUnit(match[2]) || forcedUnit;
    if (Number.isFinite(size) && size > 0) {
      return { size, unit };
    }
  }

  // Fallback pure number string
  const numOnly = Number(text.replace(/\s+/g, '').replace(',', '.'));
  if (Number.isFinite(numOnly) && numOnly > 0 && forcedUnit) {
    return { size: numOnly, unit: forcedUnit };
  }

  return { size: null, unit: forcedUnit };
}

export function computeUnitPrices(
  price: number | null | undefined,
  size: number | null | undefined,
  unit: MeasureUnit | null | undefined
): UnitPriceBreakdown {
  const cleanSize = size != null && Number.isFinite(size) && size > 0 ? size : null;
  const cleanUnit = unit || null;
  const cleanPrice = price != null && Number.isFinite(price) && price > 0 ? price : null;
  const dimension = getUnitDimension(cleanUnit);

  const packageDisplay =
    cleanSize !== null && cleanUnit ? `${cleanSize} ${cleanUnit}` : 'Не указано';

  if (cleanSize === null || !cleanUnit || dimension === 'unknown') {
    return {
      dimension,
      originalSize: cleanSize,
      originalUnit: cleanUnit,
      packageDisplay,
      per100Label: null,
      per100Price: null,
      perBaseLabel: null,
      perBasePrice: null,
    };
  }

  if (dimension === 'mass') {
    const grams = cleanUnit === 'кг' ? cleanSize * 1000 : cleanSize;
    return {
      dimension,
      originalSize: cleanSize,
      originalUnit: cleanUnit,
      packageDisplay,
      per100Label: 'за 100 г',
      per100Price: cleanPrice !== null ? (cleanPrice / grams) * 100 : null,
      perBaseLabel: 'за 1 кг',
      perBasePrice: cleanPrice !== null ? (cleanPrice / grams) * 1000 : null,
    };
  }

  if (dimension === 'volume') {
    const ml = cleanUnit === 'л' ? cleanSize * 1000 : cleanSize;
    return {
      dimension,
      originalSize: cleanSize,
      originalUnit: cleanUnit,
      packageDisplay,
      per100Label: 'за 100 мл',
      per100Price: cleanPrice !== null ? (cleanPrice / ml) * 100 : null,
      perBaseLabel: 'за 1 л',
      perBasePrice: cleanPrice !== null ? (cleanPrice / ml) * 1000 : null,
    };
  }

  // piece
  return {
    dimension: 'piece',
    originalSize: cleanSize,
    originalUnit: cleanUnit,
    packageDisplay,
    per100Label: null,
    per100Price: null,
    perBaseLabel: 'за 1 шт',
    perBasePrice: cleanPrice !== null ? cleanPrice / cleanSize : null,
  };
}
