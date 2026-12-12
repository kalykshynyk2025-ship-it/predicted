import type {
  AnalogSku,
  CategoryAnalysis,
  ComparisonMetricRow,
  DataSufficiencyStatus,
  DictionaryField,
  LaunchAnalysisResult,
  LaunchDecisionCode,
  LaunchForecast,
  LaunchInput,
  ModelCoefficients,
  RangeEstimate,
  RiskItem,
  SkuRecord,
  ValidationMetric,
  ValidationSummary,
} from '../types/launch';

const intFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const dec1Formatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec3Formatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export function formatInt(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return intFormatter.format(n);
}

export function formatDec1(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return dec1Formatter.format(n);
}

export function formatDec3(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return dec3Formatter.format(n);
}

export function formatMoney(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${sign}${dec1Formatter.format(abs / 1_000_000_000)} млрд ₽`;
  if (abs >= 1_000_000) return `${sign}${dec1Formatter.format(abs / 1_000_000)} млн ₽`;
  if (abs >= 1_000) return `${sign}${intFormatter.format(abs / 1_000)} тыс. ₽`;
  return `${sign}${intFormatter.format(abs)} ₽`;
}

export function formatRubles(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${intFormatter.format(n)} ₽`;
}

export function formatPercent(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${dec1Formatter.format(n * 100)}%`;
}

export function quantile(values: Array<number | null | undefined>, q: number): number | null {
  const clean = values
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const idx = (clean.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return clean[lo] + (clean[hi] - clean[lo]) * (idx - lo);
}

export function median(values: Array<number | null | undefined>): number | null {
  return quantile(values, 0.5);
}

export function mean(values: Array<number | null | undefined>): number | null {
  const clean = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  if (clean.length === 0) return null;
  return clean.reduce((sum, v) => sum + v, 0) / clean.length;
}

export function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
}

export function getUniqueCategories(rows: SkuRecord[]): string[] {
  return uniqueSorted(rows.map((r) => r.category));
}

export function getUniqueGroups(rows: SkuRecord[], category?: string): string[] {
  const subset = category ? rows.filter((r) => r.category === category) : rows;
  return uniqueSorted(subset.map((r) => r.group));
}

export function getUniqueWays(rows: SkuRecord[], category?: string, group?: string): string[] {
  const subset = rows.filter(
    (r) => (!category || r.category === category) && (!group || r.group === group)
  );
  return uniqueSorted(subset.map((r) => r.way));
}

export function getUniqueSeasons(rows: SkuRecord[]): string[] {
  return uniqueSorted(rows.map((r) => r.season));
}

export function getUniquePeriods(rows: SkuRecord[]): string[] {
  return uniqueSorted(rows.map((r) => r.date.slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)));
}

export interface AnalyticsFilterState {
  category: string;
  group: string;
  season: string;
  periodMonth: string;
  search: string;
}

export function filterRows(rows: SkuRecord[], filters: Partial<AnalyticsFilterState>): SkuRecord[] {
  const q = (filters.search || '').trim().toLowerCase();
  return rows.filter((r) => {
    if (filters.category && r.category !== filters.category) return false;
    if (filters.group && r.group !== filters.group) return false;
    if (filters.season && r.season !== filters.season) return false;
    if (filters.periodMonth && !r.date.startsWith(filters.periodMonth)) return false;
    if (q) {
      const hit =
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        String(r.id).includes(q);
      if (!hit) return false;
    }
    return true;
  });
}

export interface CategoryAggregate {
  category: string;
  skuCount: number;
  groupCount: number;
  totalRevenue: number;
  medianRevenue: number;
  meanQuantity: number;
  medianMarginRate: number;
  medianPrice: number;
  successShare: number;
  successCount: number;
  weakCount: number;
}

export function aggregateByCategory(rows: SkuRecord[]): CategoryAggregate[] {
  return getUniqueCategories(rows)
    .map((category) => {
      const subset = rows.filter((r) => r.category === category);
      const successCount = subset.filter((r) => r.target === 1).length;
      return {
        category,
        skuCount: subset.length,
        groupCount: new Set(subset.map((r) => r.group).filter(Boolean)).size,
        totalRevenue: subset.reduce((s, r) => s + r.revenue, 0),
        medianRevenue: median(subset.map((r) => r.revenue)) ?? 0,
        meanQuantity: mean(subset.map((r) => r.quantity)) ?? 0,
        medianMarginRate: median(subset.map((r) => r.rate)) ?? 0,
        medianPrice: median(subset.map((r) => r.price)) ?? 0,
        successShare: subset.length > 0 ? successCount / subset.length : 0,
        successCount,
        weakCount: subset.length - successCount,
      };
    })
    .sort((a, b) => b.totalRevenue - a.totalRevenue);
}

export function buildEmpiricalCoefficients(rows: SkuRecord[]): ModelCoefficients {
  if (rows.length === 0) return { cat: {}, group: {}, way: {}, intercept: 0 };
  const globalRate = Math.min(0.98, Math.max(0.02, mean(rows.map((r) => r.target)) ?? 0.5));
  const intercept = Math.log(globalRate / (1 - globalRate));

  const smoothedDelta = (subset: SkuRecord[], prior = 5) => {
    const pos = subset.reduce((s, r) => s + r.target, 0);
    const smoothed = (pos + prior * globalRate) / (subset.length + prior);
    const clipped = Math.min(0.98, Math.max(0.02, smoothed));
    return Math.log(clipped / (1 - clipped)) - intercept;
  };

  const cat: Record<string, number> = {};
  for (const c of getUniqueCategories(rows)) {
    cat[c] = smoothedDelta(rows.filter((r) => r.category === c));
  }
  const group: Record<string, number> = {};
  for (const g of uniqueSorted(rows.map((r) => r.group))) {
    group[g] = smoothedDelta(rows.filter((r) => r.group === g)) * 0.6;
  }
  const way: Record<string, number> = {};
  for (const w of uniqueSorted(rows.map((r) => r.way))) {
    way[w] = smoothedDelta(rows.filter((r) => r.way === w)) * 0.35;
  }
  return { cat, group, way, intercept };
}

function computeBinaryMetrics(yTrue: number[], probs: number[]): ValidationMetric {
  const n = yTrue.length;
  if (n === 0) {
    return {
      auc: 0.5,
      ap: 0,
      brier: 0,
      accuracy: 0,
      precision: 0,
      recall: 0,
      f1: 0,
      confusion: [
        [0, 0],
        [0, 0],
      ],
    };
  }

  let tn = 0;
  let fp = 0;
  let fn = 0;
  let tp = 0;
  let brierSum = 0;

  for (let i = 0; i < n; i += 1) {
    const y = yTrue[i];
    const p = Math.min(1, Math.max(0, probs[i]));
    brierSum += (p - y) * (p - y);
    const pred = p >= 0.5 ? 1 : 0;
    if (y === 1 && pred === 1) tp += 1;
    else if (y === 0 && pred === 1) fp += 1;
    else if (y === 1 && pred === 0) fn += 1;
    else tn += 1;
  }

  const totalPos = tp + fn;
  const totalNeg = tn + fp;
  const indexed = probs.map((p, i) => ({ p, y: yTrue[i] })).sort((a, b) => b.p - a.p);

  let auc = 0.5;
  let ap = totalPos > 0 ? totalPos / n : 0;

  if (totalPos > 0 && totalNeg > 0) {
    let cumTp = 0;
    let cumFp = 0;
    let prevTpr = 0;
    let prevFpr = 0;
    let aucAccum = 0;
    let apAccum = 0;
    let i = 0;
    while (i < indexed.length) {
      let j = i;
      while (j < indexed.length && indexed[j].p === indexed[i].p) {
        if (indexed[j].y === 1) cumTp += 1;
        else cumFp += 1;
        j += 1;
      }
      const tpr = cumTp / totalPos;
      const fpr = cumFp / totalNeg;
      aucAccum += ((fpr - prevFpr) * (tpr + prevTpr)) / 2;
      apAccum += (tpr - prevTpr) * (cumTp / (cumTp + cumFp));
      prevTpr = tpr;
      prevFpr = fpr;
      i = j;
    }
    auc = aucAccum;
    ap = apAccum;
  }

  const accuracy = (tp + tn) / n;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    auc,
    ap,
    brier: brierSum / n,
    accuracy,
    precision,
    recall,
    f1,
    confusion: [
      [tn, fp],
      [fn, tp],
    ],
  };
}

export function computeChronologicalValidation(rows: SkuRecord[], isBuiltin: boolean): ValidationSummary {
  if (rows.length < 20) {
    const emptyMetric = computeBinaryMetrics([], []);
    return {
      sufficientForTesting: false,
      insufficientReason: `В активной базе всего ${rows.length} SKU (требуется минимум 20 записей для честного хронологического разделения train/test).`,
      trainCount: rows.length,
      testCount: 0,
      testPos: 0,
      testNeg: 0,
      splitLabel: 'Недостаточно данных для хронологической проверки',
      global: emptyMetric,
      category: emptyMetric,
      model: emptyMetric,
      isBuiltinBaseline: isBuiltin,
    };
  }

  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const splitIdx = Math.max(10, Math.floor(sorted.length * 0.7));
  const trainRows = sorted.slice(0, splitIdx);
  const testRows = sorted.slice(splitIdx);
  const testY = testRows.map((r) => r.target);
  const testPos = testY.filter((v) => v === 1).length;
  const testNeg = testY.length - testPos;

  if (testPos === 0 || testNeg === 0) {
    const emptyMetric = computeBinaryMetrics([], []);
    return {
      sufficientForTesting: false,
      insufficientReason:
        'В отложенной тестовой выборке представлен только один класс (либо все успешные, либо все слабые) — метрики ROC-AUC не могут быть рассчитаны.',
      trainCount: trainRows.length,
      testCount: testRows.length,
      testPos,
      testNeg,
      splitLabel: `Train: ${trainRows.length} · Test: ${testRows.length}`,
      global: emptyMetric,
      category: emptyMetric,
      model: emptyMetric,
      isBuiltinBaseline: isBuiltin,
    };
  }

  const trainGlobalRate = Math.min(0.98, Math.max(0.02, mean(trainRows.map((r) => r.target)) ?? 0.5));
  const trainCoef = buildEmpiricalCoefficients(trainRows);

  const catCounts = new Map<string, { pos: number; total: number }>();
  for (const r of trainRows) {
    const entry = catCounts.get(r.category) || { pos: 0, total: 0 };
    entry.total += 1;
    entry.pos += r.target;
    catCounts.set(r.category, entry);
  }

  const globalProbs = testRows.map(() => trainGlobalRate);
  const catProbs = testRows.map((r) => {
    const entry = catCounts.get(r.category);
    return entry ? (entry.pos + 5 * trainGlobalRate) / (entry.total + 5) : trainGlobalRate;
  });
  const modelProbs = testRows.map((r) => {
    const z =
      trainCoef.intercept +
      (trainCoef.cat[r.category] || 0) +
      (trainCoef.group[r.group] || 0) +
      (trainCoef.way[r.way] || 0);
    return 1 / (1 + Math.exp(-z));
  });

  const splitDate = testRows[0]?.date || 'срез';
  return {
    sufficientForTesting: true,
    trainCount: trainRows.length,
    testCount: testRows.length,
    testPos,
    testNeg,
    splitLabel: `Обучение: первые 70% (${trainRows.length} SKU) · Тест: от ${splitDate} (${testRows.length} SKU)`,
    global: computeBinaryMetrics(testY, globalProbs),
    category: computeBinaryMetrics(testY, catProbs),
    model: computeBinaryMetrics(testY, modelProbs),
    isBuiltinBaseline: isBuiltin,
  };
}

function tokenize(text: string): Set<string> {
  const matches = text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z0-9]+/g) || [];
  return new Set(matches.filter((w) => w.length > 2));
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / Math.max(1, new Set([...setA, ...setB]).size);
}

function computeRange(values: Array<number | null | undefined>, scaleFactor = 1): RangeEstimate {
  const p25 = quantile(values, 0.25);
  const med = median(values);
  const p75 = quantile(values, 0.75);
  return {
    low: p25 !== null ? p25 * scaleFactor : null,
    median: med !== null ? med * scaleFactor : null,
    high: p75 !== null ? p75 * scaleFactor : null,
  };
}

export function analyzeNewProduct(
  input: LaunchInput,
  activeRows: SkuRecord[],
  sourceLabel: string,
  validation: ValidationSummary
): LaunchAnalysisResult {
  const effectiveCategory = input.useCustomCategory ? input.customCategory.trim() : input.category;
  const effectiveGroup = input.useCustomCategory ? input.customGroup.trim() : input.group;

  const categoryRows = effectiveCategory
    ? activeRows.filter((r) => r.category.toLowerCase() === effectiveCategory.toLowerCase())
    : [];

  const groupRows = effectiveGroup
    ? categoryRows.filter((r) => r.group.toLowerCase() === effectiveGroup.toLowerCase())
    : [];

  const existsInDb = categoryRows.length > 0;

  // 7.1 Category analysis
  const successCount = categoryRows.filter((r) => r.target === 1).length;
  const uniqueGroupsInCat = new Set(categoryRows.map((r) => r.group).filter(Boolean)).size;
  const competitionLevel: CategoryAnalysis['competitionLevel'] = !existsInDb
    ? 'Нет данных'
    : categoryRows.length >= 60
    ? 'Высокая'
    : categoryRows.length >= 15
    ? 'Умеренная'
    : 'Низкая';

  const categoryAnalysis: CategoryAnalysis = {
    existsInDb,
    categoryName: effectiveCategory || 'Новая категория',
    historicalCount: categoryRows.length,
    groupCount: uniqueGroupsInCat,
    successfulCount: successCount,
    weakCount: categoryRows.length - successCount,
    medianRevenue: median(categoryRows.map((r) => r.revenue)),
    meanQuantity: mean(categoryRows.map((r) => r.quantity)),
    medianMarginRate: median(categoryRows.map((r) => r.rate)),
    medianPrice: median(categoryRows.map((r) => r.price)),
    competitionLevel,
  };

  // 7.2 Find up to 10 closest real analogs from active database
  const queryText = `${input.name} ${input.description} ${input.competitiveAdvantages}`.trim();
  const candidateRows = existsInDb ? categoryRows : activeRows;

  const scoredAnalogs: AnalogSku[] = candidateRows
    .map((r) => {
      let score = 0;
      const reasons: string[] = [];

      if (effectiveCategory && r.category.toLowerCase() === effectiveCategory.toLowerCase()) {
        score += 3.0;
        reasons.push('категория');
      }
      if (effectiveGroup && r.group.toLowerCase() === effectiveGroup.toLowerCase()) {
        score += 2.5;
        reasons.push('товарная группа');
      }
      if (input.season && r.season === input.season) {
        score += 0.8;
        reasons.push('сезон');
      }
      if (input.price > 0 && r.price > 0) {
        const diffRatio = Math.abs(input.price - r.price) / Math.max(input.price, r.price);
        if (diffRatio <= 0.25) {
          score += 1.4 * (1 - diffRatio);
          reasons.push('близкая цена');
        }
      }
      if (input.stores > 0 && r.stores > 0) {
        const storeRatio = Math.abs(input.stores - r.stores) / Math.max(input.stores, r.stores);
        if (storeRatio <= 0.4) {
          score += 0.9 * (1 - storeRatio);
          reasons.push('похожий охват ТТ');
        }
      }
      if (input.costPrice > 0 && r.costPrice !== null && r.costPrice > 0) {
        const costRatio = Math.abs(input.costPrice - r.costPrice) / Math.max(input.costPrice, r.costPrice);
        if (costRatio <= 0.3) {
          score += 0.7 * (1 - costRatio);
          reasons.push('близкая себестоимость');
        }
      }
      const textSim = jaccardSimilarity(queryText, `${r.name} ${r.description || ''}`);
      if (textSim > 0) {
        score += textSim * 3.0;
        reasons.push('совпадение названия/описания');
      }

      return {
        ...r,
        similarityScore: score,
        matchReasons: reasons,
      };
    })
    .filter((r) => (existsInDb ? r.similarityScore > 0 : r.similarityScore >= 1.2))
    .sort((a, b) => b.similarityScore - a.similarityScore || b.revenue - a.revenue)
    .slice(0, 10);

  // Pool used for statistical ranges: prefer groupRows if >= 5, else categoryRows, else scoredAnalogs if >= 3
  const benchmarkPool =
    groupRows.length >= 5
      ? groupRows
      : categoryRows.length >= 3
      ? categoryRows
      : scoredAnalogs;

  const sufficiency: DataSufficiencyStatus =
    !existsInDb || benchmarkPool.length < 5
      ? 'Недостаточно данных'
      : groupRows.length >= 5 || categoryRows.length >= 15
      ? 'Достаточно данных'
      : 'Ограниченная выборка';

  const sufficiencyDetail =
    sufficiency === 'Достаточно данных'
      ? `В активной базе найдено ${benchmarkPool.length} релевантных исторических SKU.`
      : sufficiency === 'Ограниченная выборка'
      ? `Найдено ${benchmarkPool.length} SKU в категории «${effectiveCategory}»; диапазон прогноза имеет повышенную неопределённость.`
      : !existsInDb
      ? `Категория «${effectiveCategory || 'не указана'}» отсутствует в загруженной базе.`
      : `Слишком мало исторических позиций (${benchmarkPool.length} SKU) для статистически устойчивого ориентира.`;

  // 7.3 Forecast with ranges
  const plannedUnitMarginRate =
    input.price > 0 && input.costPrice >= 0 && input.costPrice < input.price
      ? (input.price - input.costPrice) / input.price
      : input.price > 0 && input.costPrice >= input.price
      ? (input.price - input.costPrice) / input.price
      : null;

  const poolMedianStores = median(benchmarkPool.map((r) => r.stores)) || 0;
  // Mild scale adjustment clamped to [0.4, 2.0] when store count is specified
  const rawScaleRatio =
    input.stores > 0 && poolMedianStores > 0 ? input.stores / poolMedianStores : 1;
  const boundedScale = Math.min(2.0, Math.max(0.4, 0.5 + 0.5 * rawScaleRatio));

  const coef = buildEmpiricalCoefficients(activeRows);
  let mlProxyScore: number | null = null;
  if (existsInDb && benchmarkPool.length >= 5 && validation.sufficientForTesting) {
    const z =
      coef.intercept +
      (coef.cat[effectiveCategory] || 0) +
      (coef.group[effectiveGroup] || 0) +
      (coef.way[input.way] || 0);
    mlProxyScore = 1 / (1 + Math.exp(-z));
  }

  const expectedRevenue30 =
    benchmarkPool.length > 0 ? computeRange(benchmarkPool.map((r) => r.r30), boundedScale) : { low: null, median: null, high: null };
  const expectedRevenue60 =
    benchmarkPool.length > 0 ? computeRange(benchmarkPool.map((r) => r.r60), boundedScale) : { low: null, median: null, high: null };
  const expectedRevenue90 =
    benchmarkPool.length > 0 ? computeRange(benchmarkPool.map((r) => r.revenue), boundedScale) : { low: null, median: null, high: null };

  const expectedQuantity =
    benchmarkPool.length > 0
      ? computeRange(
          benchmarkPool.map((r) => {
            if (r.quantity > 0) return r.quantity;
            return input.price > 0 ? r.revenue / input.price : r.price > 0 ? r.revenue / r.price : 0;
          }),
          boundedScale
        )
      : { low: null, median: null, high: null };

  const analogMedianMarginRate = median(benchmarkPool.map((r) => r.rate));
  const effectiveMarginRate = plannedUnitMarginRate ?? analogMedianMarginRate;

  const expectedGrossProfit: RangeEstimate = {
    low:
      expectedRevenue90.low !== null && effectiveMarginRate !== null
        ? expectedRevenue90.low * effectiveMarginRate
        : null,
    median:
      expectedRevenue90.median !== null && effectiveMarginRate !== null
        ? expectedRevenue90.median * effectiveMarginRate
        : null,
    high:
      expectedRevenue90.high !== null && effectiveMarginRate !== null
        ? expectedRevenue90.high * effectiveMarginRate
        : null,
  };

  const forecast: LaunchForecast = {
    methodLabel:
      mlProxyScore !== null
        ? 'Статистический диапазон по аналогам (P25–P75) + пре-лонч логистический прокси-скор'
        : 'Статистический ориентир по аналогам (P25–P75)',
    mlProxyScore,
    expectedQuantity,
    expectedRevenue30,
    expectedRevenue60,
    expectedRevenue90,
    expectedGrossProfit,
    expectedMarginRate: effectiveMarginRate,
    plannedUnitMarginRate,
  };

  // 7.4 Risk analysis
  const risks: RiskItem[] = [];
  const priceP25 = quantile(benchmarkPool.map((r) => r.price), 0.25);
  const priceP75 = quantile(benchmarkPool.map((r) => r.price), 0.75);
  const storesP25 = quantile(benchmarkPool.map((r) => r.stores), 0.25);
  const storesP75 = quantile(benchmarkPool.map((r) => r.stores), 0.75);
  const marginP25 = quantile(benchmarkPool.map((r) => r.rate), 0.25);

  if (input.price > 0 && priceP75 !== null && priceP75 > 0 && input.price > priceP75 * 1.25) {
    risks.push({
      code: 'high_price',
      severity: 'high',
      title: 'Слишком высокая цена относительно аналогов',
      detail: `Плановая цена ${formatRubles(input.price)} заметно выше верхнего квартиля аналогов (${formatRubles(priceP75)}).`,
    });
  }

  if (plannedUnitMarginRate !== null && plannedUnitMarginRate <= 0.15) {
    risks.push({
      code: 'critical_margin',
      severity: 'high',
      title: 'Критически низкая или отрицательная маржинальность',
      detail: `По заданной цене и себестоимости маржинальность составляет ${formatPercent(plannedUnitMarginRate)}.`,
    });
  } else if (
    plannedUnitMarginRate !== null &&
    (plannedUnitMarginRate < 0.28 || (marginP25 !== null && plannedUnitMarginRate < marginP25))
  ) {
    risks.push({
      code: 'low_margin',
      severity: 'warn',
      title: 'Низкая маржинальность относительно категории',
      detail: `Плановая маржа ${formatPercent(plannedUnitMarginRate)} ниже нижней границы аналогов (${formatPercent(marginP25)}).`,
    });
  }

  if (existsInDb && categoryRows.length >= 5 && successCount / categoryRows.length < 0.5) {
    risks.push({
      code: 'weak_category',
      severity: 'high',
      title: 'Слабая историческая выживаемость в категории',
      detail: `Лишь ${formatPercent(successCount / categoryRows.length)} исторических новинок категории показали положительную динамику.`,
    });
  }

  const seasonMatches = (existsInDb ? categoryRows : activeRows).filter((r) => r.season === input.season);
  if (seasonMatches.length < 5) {
    risks.push({
      code: 'season_risk',
      severity: 'warn',
      title: `Недостаточно данных по сезону «${input.season}»`,
      detail: `В базе найдено только ${seasonMatches.length} SKU для сезона «${input.season}». Возможен сезонный сдвиг спроса.`,
    });
  }

  if (scoredAnalogs.length < 5) {
    risks.push({
      code: 'few_analogs',
      severity: 'warn',
      title: 'Мало близких исторических аналогов',
      detail: `Найдено ${scoredAnalogs.length} сопоставимых позиций. Оценка не может полностью опираться на историю.`,
    });
  }

  if (input.stores > 0 && storesP25 !== null && storesP75 !== null) {
    if (input.stores < Math.min(30, storesP25 * 0.5)) {
      risks.push({
        code: 'small_scale',
        severity: 'warn',
        title: 'Слишком узкий масштаб запуска',
        detail: `Запланировано ${formatInt(input.stores)} тт (ниже P25 аналогов ${formatInt(storesP25)} тт) — высокая дисперсия продаж.`,
      });
    } else if (input.stores > storesP75 * 1.6 && scoredAnalogs.length < 5) {
      risks.push({
        code: 'oversized_scale',
        severity: 'warn',
        title: 'Агрессивный масштаб для слабо подтверждённого концепта',
        detail: `Запланировано ${formatInt(input.stores)} тт при малом числе прямых аналогов.`,
      });
    }
  }

  const ratedAnalogs = benchmarkPool.filter((r) => r.rating !== null && r.rating > 0);
  if (benchmarkPool.length > 0 && ratedAnalogs.length === 0) {
    risks.push({
      code: 'no_ratings',
      severity: 'info',
      title: 'Отсутствуют покупательские оценки у аналогов',
      detail: 'В загруженной таблице нет данных по рейтингу/отзывам для проверки удовлетворённости качеством.',
    });
  }

  if (sufficiency !== 'Достаточно данных') {
    risks.push({
      code: 'insufficient_sample',
      severity: 'warn',
      title: 'Недостаточная историческая выборка',
      detail: sufficiencyDetail,
    });
  }

  // 8. Comparison rows
  const analogMedianRevenue = median(benchmarkPool.map((r) => r.revenue));
  const analogMedianQty = median(benchmarkPool.map((r) => r.quantity));
  const analogMedianPrice = median(benchmarkPool.map((r) => r.price));
  const analogMedianMargin = median(benchmarkPool.map((r) => r.rate));
  const analogMedianStores = median(benchmarkPool.map((r) => r.stores));

  const comparisonRows: ComparisonMetricRow[] = [
    {
      metric: 'Цена',
      newProductValue: input.price > 0 ? formatRubles(input.price) : 'Не задана',
      analogMedianValue: formatRubles(analogMedianPrice),
      newNumeric: input.price > 0 ? input.price : null,
      analogNumeric: analogMedianPrice,
      unit: '₽',
    },
    {
      metric: 'Выручка 90 дней',
      newProductValue:
        expectedRevenue90.median !== null ? `прогноз ~${formatMoney(expectedRevenue90.median)}` : '—',
      analogMedianValue: formatMoney(analogMedianRevenue),
      newNumeric: expectedRevenue90.median,
      analogNumeric: analogMedianRevenue,
      unit: '₽',
    },
    {
      metric: 'Продажи (шт.)',
      newProductValue:
        expectedQuantity.median !== null ? `прогноз ~${formatInt(expectedQuantity.median)} шт.` : '—',
      analogMedianValue: analogMedianQty !== null ? `${formatInt(analogMedianQty)} шт.` : '—',
      newNumeric: expectedQuantity.median,
      analogNumeric: analogMedianQty,
      unit: 'шт.',
    },
    {
      metric: 'Маржинальность',
      newProductValue:
        effectiveMarginRate !== null ? formatPercent(effectiveMarginRate) : 'Не задана',
      analogMedianValue: formatPercent(analogMedianMargin),
      newNumeric: effectiveMarginRate !== null ? effectiveMarginRate * 100 : null,
      analogNumeric: analogMedianMargin !== null ? analogMedianMargin * 100 : null,
      unit: '%',
    },
    {
      metric: 'Магазины',
      newProductValue: input.stores > 0 ? `план ${formatInt(input.stores)} тт` : 'Не задано',
      analogMedianValue: analogMedianStores !== null ? `${formatInt(analogMedianStores)} тт` : '—',
      newNumeric: input.stores > 0 ? input.stores : null,
      analogNumeric: analogMedianStores,
      unit: 'тт',
    },
  ];

  // 7.5 Final multi-criteria decision engine
  const decision = buildLaunchDecision({
    input,
    sufficiency,
    categoryAnalysis,
    analogsCount: scoredAnalogs.length,
    forecast,
    risks,
    priceP25,
    priceP75,
    marginP25,
  });

  return {
    analyzedAt: new Date().toISOString(),
    sourceLabel,
    inputSnapshot: input,
    sufficiency,
    sufficiencyDetail,
    categoryAnalysis,
    analogs: scoredAnalogs,
    forecast,
    risks,
    comparisonRows,
    decision,
  };
}

function buildLaunchDecision(ctx: {
  input: LaunchInput;
  sufficiency: DataSufficiencyStatus;
  categoryAnalysis: CategoryAnalysis;
  analogsCount: number;
  forecast: LaunchForecast;
  risks: RiskItem[];
  priceP25: number | null;
  priceP75: number | null;
  marginP25: number | null;
}): LaunchAnalysisResult['decision'] {
  const { input, sufficiency, categoryAnalysis, analogsCount, forecast, risks, priceP75 } = ctx;
  const why: string[] = [];
  const riskLines = risks.map((r) => `${r.title}: ${r.detail}`);
  const recommendations: string[] = [];
  const contradictions: string[] = [];

  if (sufficiency === 'Недостаточно данных' && !categoryAnalysis.existsInDb && analogsCount < 3) {
    return {
      code: 'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ',
      why: [
        `Категория «${categoryAnalysis.categoryName}» не представлена в активной базе данных.`,
        'В загруженных таблицах найдено менее 3 сопоставимых исторических аналогов.',
      ],
      risks: riskLines.length > 0 ? riskLines : ['Отсутствует историческая база для прогноза.'],
      recommendations: [
        'Загрузите релевантные исторические таблицы в разделе «База данных» либо выберите ближайшую категорию для ориентира.',
        'При наличии бизнес-гипотезы проведите ограниченный пилот в 20–50 торговых точках и соберите фактические продажи за 30 дней.',
      ],
      contradictions: [],
    };
  }

  const catSuccessShare =
    categoryAnalysis.historicalCount > 0
      ? categoryAnalysis.successfulCount / categoryAnalysis.historicalCount
      : 0;
  const unitMargin = forecast.plannedUnitMarginRate;
  const catMargin = categoryAnalysis.medianMarginRate;
  const priceTooHigh = Boolean(input.price > 0 && priceP75 !== null && priceP75 > 0 && input.price > priceP75 * 1.25);
  const criticalMargin = unitMargin !== null && unitMargin <= 0.15;
  const lowMargin = unitMargin !== null && unitMargin < 0.28;
  const strongCategory = categoryAnalysis.existsInDb && catSuccessShare >= 0.65 && categoryAnalysis.historicalCount >= 10;
  const weakCategory = categoryAnalysis.existsInDb && categoryAnalysis.historicalCount >= 5 && catSuccessShare < 0.45;

  // Detect contradictions explicitly
  if (strongCategory && (criticalMargin || lowMargin)) {
    contradictions.push(
      `Противоречие: категория показывает сильную историю (${formatPercent(catSuccessShare)} успешных), но плановая маржинальность новинки низкая (${formatPercent(unitMargin)}).`
    );
  }
  if (strongCategory && priceTooHigh) {
    contradictions.push(
      `Противоречие: категория перспективна, но плановая цена (${formatRubles(input.price)}) превышает 75-й перцентиль аналогов (${formatRubles(priceP75)}).`
    );
  }
  if (weakCategory && unitMargin !== null && unitMargin >= 0.45) {
    contradictions.push(
      `Противоречие: высокая расчётная маржа (${formatPercent(unitMargin)}) сочетается со слабой исторической выживаемостью категории (${formatPercent(catSuccessShare)}).`
    );
  }

  let code: LaunchDecisionCode;

  if (criticalMargin && weakCategory) {
    code = 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push('Плановая экономика не обеспечивает достаточной маржи (≤ 15%).');
    why.push(`Категория демонстрирует низкую долю успешных запусков (${formatPercent(catSuccessShare)}).`);
    recommendations.push('Отказаться от запуска в текущей конфигурации или радикально пересмотреть рецептуру и закупочную цену.');
  } else if (criticalMargin || (priceTooHigh && lowMargin)) {
    code = 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ';
    why.push(
      criticalMargin
        ? `Себестоимость (${formatRubles(input.costPrice)}) при цене (${formatRubles(input.price)}) даёт неприемлемую маржу ${formatPercent(unitMargin)}.`
        : 'Одновременно завышена цена относительно аналогов и снижена расчётная маржинальность.'
    );
    if (strongCategory) why.push('Сама категория при этом востребована — потенциал есть при корректировке цены/себестоимости.');
    recommendations.push('Пересчитать себестоимость с поставщиком или скорректировать полочную цену до диапазона аналогов.');
    recommendations.push('Повторно проанализировать новинку после изменения цены или себестоимости.');
  } else if (weakCategory && analogsCount < 5) {
    code = 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push(`Слабые исторические показатели категории (${formatPercent(catSuccessShare)}).`);
    why.push('Отсутствуют сильные аналоги, подтверждающие устойчивый спрос.');
    recommendations.push('Не запускать в сеть без дополнительного качественного исследования покупательского спроса.');
  } else if (
    strongCategory &&
    analogsCount >= 5 &&
    sufficiency === 'Достаточно данных' &&
    !priceTooHigh &&
    !lowMargin &&
    (unitMargin === null || catMargin === null || unitMargin >= catMargin * 0.85) &&
    risks.filter((r) => r.severity === 'high').length === 0
  ) {
    code = 'РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push(`Категория показывает сильные исторические результаты (${formatPercent(catSuccessShare)} успешных на ${categoryAnalysis.historicalCount} SKU).`);
    if (unitMargin !== null) why.push(`Плановая маржинальность (${formatPercent(unitMargin)}) соответствует экономике категории.`);
    why.push(`Найдено ${analogsCount} сопоставимых исторических аналогов в базе.`);
    if (!priceTooHigh && input.price > 0) why.push('Плановая цена попадает в конкурентный рыночный диапазон аналогов.');
    recommendations.push('Утвердить запуск согласно плановой географии, обеспечив контроль доступности на полке в первые 30 дней.');
    recommendations.push('Зафиксировать параметры ТЗ и проверить фактическую динамику на 30-й и 60-й день.');
  } else if (priceTooHigh || lowMargin) {
    code = 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ';
    if (priceTooHigh) why.push(`Плановая цена (${formatRubles(input.price)}) выше диапазона большинства аналогов.`);
    if (lowMargin) why.push(`Маржинальность (${formatPercent(unitMargin)}) ниже целевого порога категории.`);
    recommendations.push('Сблизить цену или себестоимость с медианой аналогов перед выходом на тест.');
    recommendations.push('После корректировки провести тестовый запуск в ограниченном числе магазинов.');
  } else {
    code = 'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК';
    if (categoryAnalysis.existsInDb) {
      why.push(`Категория «${categoryAnalysis.categoryName}» имеет ${categoryAnalysis.historicalCount} исторических SKU (успешных: ${formatPercent(catSuccessShare)}).`);
    }
    if (analogsCount > 0) why.push(`Подобраны ${analogsCount} сопоставимых аналогов из актуальной базы.`);
    if (unitMargin !== null) why.push(`Прогнозируемая маржинальность (${formatPercent(unitMargin)}) находится на приемлемом уровне.`);
    if (sufficiency !== 'Достаточно данных') why.push('Объём исторических наблюдений ограничен, поэтому широкий запуск преждевременен.');
    recommendations.push(`Начать с ограниченного пилота (${Math.min(120, Math.max(30, Math.round((input.stores || 100) * 0.4)))} торговых точек).`);
    recommendations.push('Проверить скорость оборота, повторные покупки и отзывы за первые 30 дней.');
    recommendations.push('Оценить фактическую маржу с учётом промо и списаний перед масштабированием.');
  }

  return {
    code,
    why,
    risks: riskLines,
    recommendations,
    contradictions,
  };
}

export const DATA_DICTIONARY: DictionaryField[] = [
  {
    field: 'product_name / sku_name',
    description: 'Название товара / SKU',
    preLaunch: true,
    note: 'Используется для поиска текстовых аналогов.',
  },
  {
    field: 'category / product_group / way',
    description: 'Иерархия каталога: категория, товарная группа и направление',
    preLaunch: true,
    note: 'Ключевые признаки группировки и пре-лонч модели.',
  },
  {
    field: 'price / cost_price',
    description: 'Плановая розничная цена и себестоимость единицы товара',
    preLaunch: true,
    note: 'Определяет ценовой сегмент и юнит-маржинальность.',
  },
  {
    field: 'season / establishment_dt',
    description: 'Сезон и дата заведения карточки / периода',
    preLaunch: true,
    note: 'Используется для хронологического разделения train/test.',
  },
  {
    field: 'revenue_30 / revenue_60 / revenue_90',
    description: 'Накопленная выручка за окна 30, 60 и 90 дней',
    preLaunch: false,
    note: 'Пост-фактум метрика; запрещена как вход пре-лонч прогноза (исключение утечки).',
  },
  {
    field: 'quantity_30 / quantity_60 / quantity_90',
    description: 'Количество проданных единиц за 30, 60 и 90 дней',
    preLaunch: false,
    note: 'Используется для оценки спроса и прокси-прироста 61–90 дн.',
  },
  {
    field: 'margin_amt_90 / margin_rate_90',
    description: 'Валовая прибыль и относительная маржинальность (%)',
    preLaunch: false,
    note: 'Ключевая коммерческая метрика эффективности.',
  },
  {
    field: 'store_cnt_90 / rating_avg_90 / review_cnt_90',
    description: 'Количество торговых точек, средний рейтинг и число отзывов',
    preLaunch: false,
    note: 'Используется при анализе рисков и поиске аналогов.',
  },
];
