import {
  areUnitDimensionsCompatible,
  computeUnitPrices,
} from './units';
import type {
  AnalogClassification,
  AnalogSku,
  CategoryAnalysis,
  ComparisonMetricRow,
  DataSufficiencyStatus,
  DictionaryField,
  ExpertAssessmentRecord,
  ExplainabilityReport,
  ExternalAnalogResult,
  ExternalProductRecord,
  ExternalSourceCheckLog,
  LaunchAnalysisResult,
  LaunchDecisionCode,
  LaunchForecast,
  LaunchInput,
  ModelCoefficients,
  RangeEstimate,
  RiskItem,
  SkuRecord,
  StructuredConclusion,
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
        (r.ingredients || '').toLowerCase().includes(q) ||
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
      insufficientReason: `В активной базе ${rows.length} SKU (для честного хронологического разделения train/test требуется минимум 20 записей).`,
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
        'В отложенной тестовой выборке представлен только один класс (все успешные или все слабые) — метрики ROC-AUC не могут быть рассчитаны.',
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

const STOP_WORDS = new Set([
  'без',
  'для',
  'или',
  'при',
  'под',
  'над',
  'новый',
  'новая',
  'новое',
  'продукт',
  'товар',
  'вкус',
  'вкусом',
  'натуральный',
  'натуральная',
  'состав',
]);

function stemToken(word: string): string {
  const w = word.toLowerCase().replace(/ё/g, 'е');
  if (w.length <= 4) return w;
  return w.slice(0, Math.min(w.length, 6));
}

function tokenize(text: string): Set<string> {
  const matches = text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z0-9]+/g) || [];
  return new Set(matches.filter((w) => w.length > 2 && !STOP_WORDS.has(w)).map(stemToken));
}

function tokenOverlapCount(a: Set<string>, b: Set<string>): number {
  let hits = 0;
  for (const t of a) {
    if (b.has(t)) hits += 1;
  }
  return hits;
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 && setB.size === 0) return 0;
  const intersection = tokenOverlapCount(setA, setB);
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

function classifyCandidateAnalog(params: {
  inputCategory: string;
  inputNameTokens: Set<string>;
  inputIngredientTokens: Set<string>;
  candidateCategory: string;
  candidateNameAndDesc: string;
  candidateIngredients: string;
  unitCompatible: boolean;
}): { classification: AnalogClassification; reasons: string[]; score: number } {
  const {
    inputCategory,
    inputNameTokens,
    inputIngredientTokens,
    candidateCategory,
    candidateNameAndDesc,
    candidateIngredients,
    unitCompatible,
  } = params;

  const reasons: string[] = [];
  let score = 0;

  const candCatLower = candidateCategory.toLowerCase();
  const inCatLower = inputCategory.toLowerCase();
  const sameCategory = Boolean(
    inCatLower &&
      candCatLower &&
      (candCatLower === inCatLower ||
        candCatLower.includes(inCatLower) ||
        inCatLower.includes(candCatLower))
  );

  const candNameTokens = tokenize(candidateNameAndDesc);
  const candIngTokens = tokenize(`${candidateNameAndDesc} ${candidateIngredients}`);
  const nameOverlap = tokenOverlapCount(inputNameTokens, candNameTokens);
  const ingOverlap = tokenOverlapCount(inputIngredientTokens, candIngTokens);

  // Check if primary noun / first key product word from input name appears in candidate
  const firstInputNoun = Array.from(inputNameTokens)[0];
  const coreTypeMatch = Boolean(firstInputNoun && candNameTokens.has(firstInputNoun));

  if (sameCategory) {
    score += 3.0;
    reasons.push('совпадение категории');
  }
  if (coreTypeMatch) {
    score += 2.6;
    reasons.push('основной тип продукта');
  }
  if (nameOverlap > 0) {
    score += Math.min(2.4, nameOverlap * 1.1);
    reasons.push('сходное название/концепция');
  }
  if (ingOverlap > 0) {
    score += Math.min(2.2, ingOverlap * 0.9);
    reasons.push('похожий состав/ингредиенты');
  }
  if (unitCompatible) {
    score += 0.6;
    reasons.push('сопоставимая единица измерения');
  }

  let classification: AnalogClassification = 'trend';
  if ((sameCategory || coreTypeMatch) && (unitCompatible || score >= 3.2)) {
    classification = 'direct';
  } else if (sameCategory || coreTypeMatch || (ingOverlap >= 2 && score >= 2.0)) {
    classification = 'indirect';
  } else {
    classification = 'trend';
  }

  return { classification, reasons, score };
}

export function analyzeNewProduct(
  input: LaunchInput,
  activeRows: SkuRecord[],
  sourceLabel: string,
  validation: ValidationSummary,
  externalContext?: {
    syncedRecords?: ExternalProductRecord[];
    liveSearchResults?: ExternalProductRecord[];
    sourceLogs?: ExternalSourceCheckLog[];
    pastExpertAssessments?: ExpertAssessmentRecord[];
  }
): LaunchAnalysisResult {
  const effectiveCategory = input.useCustomCategory ? input.customCategory.trim() : input.category;
  const effectiveGroup = input.useCustomCategory ? input.customGroup.trim() : input.group;
  const inputUnitBreakdown = computeUnitPrices(input.price, input.packageSize, input.packageUnit);

  const categoryRows = effectiveCategory
    ? activeRows.filter(
        (r) =>
          r.category.toLowerCase() === effectiveCategory.toLowerCase() ||
          r.category.toLowerCase().includes(effectiveCategory.toLowerCase())
      )
    : [];

  const groupRows = effectiveGroup
    ? categoryRows.filter((r) => r.group.toLowerCase() === effectiveGroup.toLowerCase())
    : [];

  const existsInDb = categoryRows.length > 0;

  // 7.1 Category Analysis strictly from internal uploaded database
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
    categoryName: effectiveCategory || 'Не указана',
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

  // Tokenize input for Stage 1 & Stage 2 analog matching
  const inputNameTokens = tokenize(input.name);
  const inputIngredientTokens = tokenize(
    `${input.ingredients} ${input.description} ${input.competitiveAdvantages}`
  );
  const queryText = `${input.name} ${input.ingredients} ${input.description} ${input.competitiveAdvantages}`.trim();

  // Stage 1: Internal DB Analogs (direct, indirect, trend)
  const scoredInternal: AnalogSku[] = activeRows
    .map((r) => {
      const unitCompatible = areUnitDimensionsCompatible(input.packageUnit, r.packageUnit);
      const unitBreakdown = computeUnitPrices(r.price, r.packageSize, r.packageUnit);
      const base = classifyCandidateAnalog({
        inputCategory: effectiveCategory,
        inputNameTokens,
        inputIngredientTokens,
        candidateCategory: r.category,
        candidateNameAndDesc: `${r.name} ${r.group} ${r.description || ''}`,
        candidateIngredients: r.ingredients || '',
        unitCompatible,
      });

      let score = base.score;
      const reasons = [...base.reasons];

      if (effectiveGroup && r.group.toLowerCase() === effectiveGroup.toLowerCase()) {
        score += 2.2;
        reasons.push('товарная группа');
      }
      if (input.season && r.season === input.season) {
        score += 0.6;
        reasons.push('сезон');
      }

      // Compare standard unit price when both units are compatible, else package price only if unit compatible
      if (
        unitCompatible &&
        inputUnitBreakdown.perBasePrice !== null &&
        unitBreakdown.perBasePrice !== null
      ) {
        const ratio =
          Math.abs(inputUnitBreakdown.perBasePrice - unitBreakdown.perBasePrice) /
          Math.max(inputUnitBreakdown.perBasePrice, unitBreakdown.perBasePrice);
        if (ratio <= 0.3) {
          score += 1.4 * (1 - ratio);
          reasons.push(`близкая цена ${unitBreakdown.perBaseLabel || ''}`.trim());
        }
      } else if (input.price > 0 && r.price > 0 && (!r.packageUnit || unitCompatible)) {
        const diffRatio = Math.abs(input.price - r.price) / Math.max(input.price, r.price);
        if (diffRatio <= 0.25) {
          score += 1.0 * (1 - diffRatio);
          reasons.push('близкая цена упаковки');
        }
      }

      const jacc = jaccardSimilarity(
        queryText,
        `${r.name} ${r.ingredients || ''} ${r.description || ''}`
      );
      if (jacc > 0) {
        score += jacc * 2.5;
      }

      return {
        ...r,
        similarityScore: score,
        matchReasons: uniqueSorted(reasons),
        classification: base.classification,
        unitCompatible,
        unitBreakdown,
      };
    })
    .filter((r) => r.similarityScore >= 1.2)
    .sort((a, b) => {
      const rank = { direct: 0, indirect: 1, trend: 2 };
      return rank[a.classification] - rank[b.classification] || b.similarityScore - a.similarityScore;
    })
    .slice(0, 10);

  // Stage 2: External Sources Analogs (deduplicated synced + live fetched records)
  const rawExternalPool: ExternalProductRecord[] = [];
  const extSeen = new Set<string>();
  for (const item of [
    ...(externalContext?.liveSearchResults || []),
    ...(externalContext?.syncedRecords || []),
  ]) {
    const k = `${item.name.toLowerCase()}|${item.sourceUrl}`;
    if (extSeen.has(k)) continue;
    extSeen.add(k);
    rawExternalPool.push(item);
  }

  const scoredExternal: ExternalAnalogResult[] = rawExternalPool
    .map((ext) => {
      const unitCompatible = areUnitDimensionsCompatible(input.packageUnit, ext.packageUnit);
      const unitBreakdown = computeUnitPrices(ext.price, ext.packageSize, ext.packageUnit);
      const base = classifyCandidateAnalog({
        inputCategory: effectiveCategory,
        inputNameTokens,
        inputIngredientTokens,
        candidateCategory: ext.category,
        candidateNameAndDesc: `${ext.name} ${ext.brand}`,
        candidateIngredients: ext.ingredients,
        unitCompatible,
      });

      return {
        ...ext,
        similarityScore: base.score,
        matchReasons: uniqueSorted(base.reasons),
        classification: base.classification,
        unitCompatible,
        unitBreakdown,
      };
    })
    .filter((ext) => ext.similarityScore >= 0.8)
    .sort((a, b) => {
      const rank = { direct: 0, indirect: 1, trend: 2 };
      return rank[a.classification] - rank[b.classification] || b.similarityScore - a.similarityScore;
    })
    .slice(0, 15);

  // Direct & indirect internal analogs form the statistical benchmark pool (never mix unrelated trend items!)
  const directOrIndirectInternal = scoredInternal.filter((r) => r.classification !== 'trend');
  const benchmarkPool =
    groupRows.length >= 5
      ? groupRows
      : categoryRows.length >= 3
      ? categoryRows
      : directOrIndirectInternal;

  const directAnalogsTotal =
    directOrIndirectInternal.filter((r) => r.classification === 'direct').length +
    scoredExternal.filter((r) => r.classification === 'direct').length;

  const sufficiency: DataSufficiencyStatus =
    activeRows.length === 0 && scoredExternal.length === 0
      ? 'Недостаточно данных'
      : benchmarkPool.length >= 15 || (existsInDb && groupRows.length >= 5)
      ? 'Достаточно данных'
      : benchmarkPool.length >= 3 || scoredExternal.length >= 2
      ? 'Ограниченная выборка'
      : 'Недостаточно данных';

  const sufficiencyDetail =
    activeRows.length === 0 && scoredExternal.length === 0
      ? 'Внутренняя база пуста и внешние источники не дали релевантных записей. Недостаточно данных для достоверной оценки.'
      : sufficiency === 'Достаточно данных'
      ? `Во внутренней базе найдено ${benchmarkPool.length} релевантных SKU категории «${effectiveCategory}».`
      : sufficiency === 'Ограниченная выборка'
      ? `Внутренняя выборка: ${benchmarkPool.length} SKU; внешние аналоги: ${scoredExternal.length}. Расчёт носит характер предварительной оценки.`
      : `Критически мало исторических данных по категории «${effectiveCategory || 'не указана'}» (${benchmarkPool.length} SKU).`;

  // Unit margin calculation
  const plannedUnitMarginRate =
    input.price > 0 && input.costPrice >= 0 ? (input.price - input.costPrice) / input.price : null;

  const poolMedianStores = median(benchmarkPool.map((r) => r.stores)) || 0;
  const rawScaleRatio = input.stores > 0 && poolMedianStores > 0 ? input.stores / poolMedianStores : 1;
  const boundedScale = Math.min(2.0, Math.max(0.4, 0.5 + 0.5 * rawScaleRatio));

  const coef = buildEmpiricalCoefficients(activeRows);
  let mlProxyScore: number | null = null;
  if (existsInDb && benchmarkPool.length >= 10 && validation.sufficientForTesting) {
    const z =
      coef.intercept +
      (coef.cat[effectiveCategory] || 0) +
      (coef.group[effectiveGroup] || 0) +
      (coef.way[input.way] || 0);
    mlProxyScore = 1 / (1 + Math.exp(-z));
  }

  const hasReliableHistory = benchmarkPool.length >= 3;
  const isPreliminaryEstimate = benchmarkPool.length < 15 || !existsInDb;

  const expectedRevenue30 = hasReliableHistory
    ? computeRange(benchmarkPool.map((r) => r.r30), boundedScale)
    : { low: null, median: null, high: null };
  const expectedRevenue60 = hasReliableHistory
    ? computeRange(benchmarkPool.map((r) => r.r60), boundedScale)
    : { low: null, median: null, high: null };
  const expectedRevenue90 = hasReliableHistory
    ? computeRange(benchmarkPool.map((r) => r.revenue), boundedScale)
    : { low: null, median: null, high: null };

  const expectedQuantity = hasReliableHistory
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

  // Price comparison using ONLY unit-compatible direct/indirect analogs (internal + external with prices)
  const compatiblePricedInternal = directOrIndirectInternal.filter(
    (r) => r.price > 0 && (r.unitCompatible || r.packageUnit === null)
  );
  const compatiblePricedExternal = scoredExternal.filter(
    (ext) => ext.classification !== 'trend' && ext.price !== null && ext.price > 0 && ext.unitCompatible
  );

  const packagePricesPool = [
    ...compatiblePricedInternal.filter((r) => r.unitCompatible || !input.packageSize).map((r) => r.price),
    ...compatiblePricedExternal.map((e) => e.price as number),
  ];

  const unitPer100Pool = [
    ...directOrIndirectInternal
      .filter((r) => r.unitCompatible && r.unitBreakdown.per100Price !== null)
      .map((r) => r.unitBreakdown.per100Price as number),
    ...compatiblePricedExternal
      .filter((e) => e.unitBreakdown.per100Price !== null)
      .map((e) => e.unitBreakdown.per100Price as number),
  ];

  const unitPerBasePool = [
    ...directOrIndirectInternal
      .filter((r) => r.unitCompatible && r.unitBreakdown.perBasePrice !== null)
      .map((r) => r.unitBreakdown.perBasePrice as number),
    ...compatiblePricedExternal
      .filter((e) => e.unitBreakdown.perBasePrice !== null)
      .map((e) => e.unitBreakdown.perBasePrice as number),
  ];

  const analogMedianPer100 = median(unitPer100Pool);
  const analogMedianPerBase = median(unitPerBasePool);
  const analogMedianPrice = median(packagePricesPool.length > 0 ? packagePricesPool : benchmarkPool.map((r) => r.price));

  const demandLevel: LaunchForecast['demandLevel'] =
    expectedQuantity.median === null
      ? 'Неопределённый / низкий'
      : expectedQuantity.median >= 5000
      ? 'Высокий (прогноз)'
      : 'Умеренный (прогноз)';

  const forecast: LaunchForecast = {
    isPreliminaryEstimate,
    methodLabel:
      !hasReliableHistory
        ? 'Недостаточно исторических продаж — расчёт ограничен экономикой ТЗ и внешними аналогами'
        : mlProxyScore !== null
        ? 'Статистический прогноз по аналогам (P25–P75) + ML-модель на исторических продажах'
        : 'Предварительная экспертно-расчётная оценка по доступным аналогам (P25–P75)',
    mlProxyScore,
    expectedQuantity,
    expectedRevenue30,
    expectedRevenue60,
    expectedRevenue90,
    expectedGrossProfit,
    expectedMarginRate: effectiveMarginRate,
    plannedUnitMarginRate,
    estimatedPriceBand: {
      packageLow: quantile(packagePricesPool, 0.25),
      packageHigh: quantile(packagePricesPool, 0.75),
      unitLow: quantile(unitPerBasePool, 0.25),
      unitHigh: quantile(unitPerBasePool, 0.75),
      unitLabel: inputUnitBreakdown.perBaseLabel,
    },
    demandLevel,
  };

  // Risks check
  const risks: RiskItem[] = [];
  const priceP25 = quantile(packagePricesPool, 0.25);
  const priceP75 = quantile(packagePricesPool, 0.75);
  const unitBaseP75 = quantile(unitPerBasePool, 0.75);
  const unitBaseP25 = quantile(unitPerBasePool, 0.25);
  const storesP25 = quantile(benchmarkPool.map((r) => r.stores), 0.25);
  const storesP75 = quantile(benchmarkPool.map((r) => r.stores), 0.75);
  const marginP25 = quantile(benchmarkPool.map((r) => r.rate), 0.25);

  const unitPriceTooHigh =
    inputUnitBreakdown.perBasePrice !== null &&
    unitBaseP75 !== null &&
    unitBaseP75 > 0 &&
    inputUnitBreakdown.perBasePrice > unitBaseP75 * 1.25;

  const pkgPriceTooHigh =
    input.price > 0 && priceP75 !== null && priceP75 > 0 && input.price > priceP75 * 1.25;

  if (unitPriceTooHigh || pkgPriceTooHigh) {
    risks.push({
      code: 'high_price',
      severity: 'high',
      title: 'Цена выше конкурентного диапазона сопоставимых аналогов',
      detail: unitPriceTooHigh
        ? `Удельная цена ${formatRubles(inputUnitBreakdown.perBasePrice)} ${inputUnitBreakdown.perBaseLabel || ''} выше верхнего квартиля аналогов (${formatRubles(unitBaseP75)}).`
        : `Цена упаковки ${formatRubles(input.price)} заметно выше P75 аналогов (${formatRubles(priceP75)}).`,
    });
  }

  if (plannedUnitMarginRate !== null && plannedUnitMarginRate <= 0.15) {
    risks.push({
      code: 'critical_margin',
      severity: 'high',
      title: 'Критически низкая или отрицательная маржинальность',
      detail: `При цене ${formatRubles(input.price)} и себестоимости ${formatRubles(input.costPrice)} маржа составляет ${formatPercent(plannedUnitMarginRate)}.`,
    });
  } else if (
    plannedUnitMarginRate !== null &&
    (plannedUnitMarginRate < 0.28 || (marginP25 !== null && plannedUnitMarginRate < marginP25))
  ) {
    risks.push({
      code: 'low_margin',
      severity: 'warn',
      title: 'Сниженная маржинальность относительно аналогов',
      detail: `Плановая маржа ${formatPercent(plannedUnitMarginRate)} ниже целевого порога (${marginP25 !== null ? formatPercent(marginP25) : '28%'}).`,
    });
  }

  if (existsInDb && categoryRows.length >= 5 && successCount / categoryRows.length < 0.5) {
    risks.push({
      code: 'weak_category',
      severity: 'high',
      title: 'Слабая историческая устойчивость в категории',
      detail: `Только ${formatPercent(successCount / categoryRows.length)} SKU категории показали положительную динамику 61–90 дн.`,
    });
  }

  const seasonMatches = (existsInDb ? categoryRows : activeRows).filter((r) => r.season === input.season);
  if (activeRows.length > 0 && seasonMatches.length < 5) {
    risks.push({
      code: 'season_risk',
      severity: 'warn',
      title: `Недостаточно данных по сезону «${input.season}»`,
      detail: `В активной базе только ${seasonMatches.length} SKU для сезона «${input.season}».`,
    });
  }

  if (directAnalogsTotal < 3) {
    risks.push({
      code: 'few_direct_analogs',
      severity: 'warn',
      title: 'Мало прямых аналогов (высокая вкусовая/рыночная новизна)',
      detail: `Найдено ${directAnalogsTotal} прямых аналогов. Спрос на необычную рецептуру или формат не подтверждён прямыми продажами.`,
    });
  }

  if (input.stores > 0 && storesP25 !== null && storesP75 !== null) {
    if (input.stores < Math.min(30, storesP25 * 0.5)) {
      risks.push({
        code: 'small_scale',
        severity: 'warn',
        title: 'Узкий охват запуска',
        detail: `Запланировано ${formatInt(input.stores)} тт (ниже P25 аналогов ${formatInt(storesP25)} тт).`,
      });
    } else if (input.stores > storesP75 * 1.6 && directAnalogsTotal < 5) {
      risks.push({
        code: 'oversized_scale',
        severity: 'warn',
        title: 'Высокий риск широкого старта без прямых аналогов',
        detail: `Запланирован охват ${formatInt(input.stores)} тт при недостатке прямых подтверждённых аналогов.`,
      });
    }
  }

  if (sufficiency !== 'Достаточно данных') {
    risks.push({
      code: 'insufficient_sample',
      severity: activeRows.length === 0 ? 'high' : 'warn',
      title: 'Недостаточный объём исторических данных',
      detail: sufficiencyDetail,
    });
  }

  // Comparison rows including normalized unit price metrics!
  const analogMedianRevenue = median(benchmarkPool.map((r) => r.revenue));
  const analogMedianQty = median(benchmarkPool.map((r) => r.quantity));
  const analogMedianMargin = median(benchmarkPool.map((r) => r.rate));
  const analogMedianStores = median(benchmarkPool.map((r) => r.stores));

  const comparisonRows: ComparisonMetricRow[] = [
    {
      metric: 'Цена за упаковку',
      newProductValue: input.price > 0 ? formatRubles(input.price) : 'Не задана',
      analogMedianValue: formatRubles(analogMedianPrice),
      newNumeric: input.price > 0 ? input.price : null,
      analogNumeric: analogMedianPrice,
      unit: '₽',
      originNote: 'Сопоставление в одной размерности упаковки',
    },
    ...(inputUnitBreakdown.per100Label
      ? [
          {
            metric: `Цена ${inputUnitBreakdown.per100Label}`,
            newProductValue:
              inputUnitBreakdown.per100Price !== null ? formatRubles(inputUnitBreakdown.per100Price) : '—',
            analogMedianValue:
              analogMedianPer100 !== null ? formatRubles(analogMedianPer100) : 'Нет сопоставимой фасовки',
            newNumeric: inputUnitBreakdown.per100Price,
            analogNumeric: analogMedianPer100,
            unit: '₽',
            originNote: 'Пересчёт по весу/объёму',
          },
        ]
      : []),
    ...(inputUnitBreakdown.perBaseLabel
      ? [
          {
            metric: `Цена ${inputUnitBreakdown.perBaseLabel}`,
            newProductValue:
              inputUnitBreakdown.perBasePrice !== null ? formatRubles(inputUnitBreakdown.perBasePrice) : '—',
            analogMedianValue:
              analogMedianPerBase !== null ? formatRubles(analogMedianPerBase) : 'Нет сопоставимой фасовки',
            newNumeric: inputUnitBreakdown.perBasePrice,
            analogNumeric: analogMedianPerBase,
            unit: '₽',
            originNote: 'Приведённая базовая стоимость',
          },
        ]
      : []),
    {
      metric: 'Выручка 90 дней',
      newProductValue:
        expectedRevenue90.median !== null ? `ориентир ~${formatMoney(expectedRevenue90.median)}` : 'Нет базы',
      analogMedianValue: formatMoney(analogMedianRevenue),
      newNumeric: expectedRevenue90.median,
      analogNumeric: analogMedianRevenue,
      unit: '₽',
    },
    {
      metric: 'Продажи (шт.)',
      newProductValue:
        expectedQuantity.median !== null ? `ориентир ~${formatInt(expectedQuantity.median)} шт.` : 'Нет базы',
      analogMedianValue: analogMedianQty !== null ? `${formatInt(analogMedianQty)} шт.` : '—',
      newNumeric: expectedQuantity.median,
      analogNumeric: analogMedianQty,
      unit: 'шт.',
    },
    {
      metric: 'Маржинальность',
      newProductValue: effectiveMarginRate !== null ? formatPercent(effectiveMarginRate) : 'Не задана',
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

  // Final multi-criteria decision
  const decision = buildLaunchDecision({
    input,
    activeRowsCount: activeRows.length,
    sufficiency,
    categoryAnalysis,
    directAnalogsTotal,
    externalAnalogsCount: scoredExternal.length,
    forecast,
    risks,
    priceTooHigh: unitPriceTooHigh || pkgPriceTooHigh,
  });

  // Price position label
  let pricePosition: StructuredConclusion['pricePosition'] = 'Недостаточно данных для сравнения';
  if (inputUnitBreakdown.perBasePrice !== null && unitBaseP25 !== null && unitBaseP75 !== null) {
    pricePosition =
      inputUnitBreakdown.perBasePrice < unitBaseP25
        ? 'Ниже аналогов'
        : inputUnitBreakdown.perBasePrice > unitBaseP75
        ? 'Выше аналогов'
        : 'В пределах аналогов';
  } else if (input.price > 0 && priceP25 !== null && priceP75 !== null) {
    pricePosition =
      input.price < priceP25
        ? 'Ниже аналогов'
        : input.price > priceP75
        ? 'Выше аналогов'
        : 'В пределах аналогов';
  }

  // Contradictions across internal/external/economics
  const contradictions = [...decision.contradictions];
  const extPriced = compatiblePricedExternal.filter((e) => e.unitBreakdown.perBasePrice !== null);
  if (extPriced.length > 0 && unitPerBasePool.length > 0 && analogMedianPerBase !== null) {
    const extMed = median(extPriced.map((e) => e.unitBreakdown.perBasePrice));
    if (
      extMed !== null &&
      analogMedianPerBase > 0 &&
      Math.abs(extMed - analogMedianPerBase) / analogMedianPerBase > 0.35
    ) {
      contradictions.push(
        `Расхождение между источниками: приведённая цена во внешних источниках (${formatRubles(extMed)} ${
          inputUnitBreakdown.perBaseLabel || ''
        }) заметно отличается от медианы внутренней базы.`
      );
    }
  }

  const pastInCat = (externalContext?.pastExpertAssessments || []).filter(
    (e) => e.categoryName.toLowerCase() === (effectiveCategory || '').toLowerCase()
  );
  const expertContextNote =
    pastInCat.length > 0
      ? `В памяти системы сохранено ${pastInCat.length} прошлых экспертных решений менеджеров в категории «${effectiveCategory}» (последнее: «${pastInCat[0].managerDecision}»).`
      : null;

  const missingData: string[] = [];
  if (activeRows.length === 0) missingData.push('Не загружена внутренняя таблица исторических продаж.');
  if (!existsInDb && activeRows.length > 0) missingData.push(`Категория «${effectiveCategory}» отсутствует во внутренней БД.`);
  if (input.packageSize <= 0) missingData.push('Не указан вес или объём упаковки для пересчёта на 100 г / 1 кг.');
  if (input.price <= 0 || input.costPrice <= 0) missingData.push('Не заданы цена или себестоимость для расчёта маржи.');
  if ((externalContext?.sourceLogs || []).length === 0 && rawExternalPool.length === 0) {
    missingData.push('Внешние источники не подключены или не синхронизированы.');
  } else if (scoredExternal.some((e) => e.price === null)) {
    missingData.push('Часть внешних каталогов (например, Open Food Facts) не содержит розничных цен и объёмов продаж.');
  }

  const externalLogs = externalContext?.sourceLogs || [];
  const dataBasis: string[] = [
    activeRows.length > 0
      ? `Внутренняя база «${sourceLabel}»: ${formatInt(activeRows.length)} SKU (в категории: ${categoryRows.length})`
      : 'Внутренняя база: не загружена (0 SKU)',
    `Внешние записи для сопоставления: ${rawExternalPool.length} (найдено релевантных: ${scoredExternal.length})`,
    ...(inputUnitBreakdown.per100Price !== null || inputUnitBreakdown.perBasePrice !== null
      ? [
          `Пересчёт единиц измерения (${inputUnitBreakdown.packageDisplay}): ${
            inputUnitBreakdown.per100Price !== null
              ? `${formatRubles(inputUnitBreakdown.per100Price)} ${inputUnitBreakdown.per100Label}, `
              : ''
          }${formatRubles(inputUnitBreakdown.perBasePrice)} ${inputUnitBreakdown.perBaseLabel || ''}`,
        ]
      : []),
  ];

  const reliabilityLabel: ExplainabilityReport['reliabilityLabel'] =
    sufficiency === 'Достаточно данных' && activeRows.length >= 20
      ? 'Высокая (историческая БД)'
      : sufficiency === 'Ограниченная выборка'
      ? 'Умеренная (смешанные данные)'
      : 'Низкая (предварительная экспертная оценка)';

  const advantages: string[] = [];
  if (input.competitiveAdvantages.trim()) {
    advantages.push(input.competitiveAdvantages.trim());
  }
  if (input.ingredients.trim()) {
    advantages.push(`Указанный состав/ингредиенты: ${input.ingredients.trim()}`);
  }
  if (plannedUnitMarginRate !== null && plannedUnitMarginRate >= 0.4) {
    advantages.push(`Высокая расчётная маржинальность единицы (${formatPercent(plannedUnitMarginRate)})`);
  }
  if (pricePosition === 'Ниже аналогов') {
    advantages.push('Конкурентная цена ниже нижнего квартиля сопоставимых аналогов');
  }
  if (scoredExternal.filter((e) => e.classification === 'trend').length > 0) {
    advantages.push('Во внешних источниках присутствуют товары с похожим нишевым/растительным трендом');
  }
  if (advantages.length === 0) {
    advantages.push('Потенциальная новизна для полки — требует подтверждения качественными данными и дегустацией');
  }

  const whatToCheck: string[] = [
    'Провести дегустацию и фокус-опрос покупателей по вкусу, составу и внешнему виду.',
    ...(input.stores > 0
      ? [`Ограничить пилотную партию (${Math.min(80, Math.max(20, Math.round(input.stores * 0.35)))} тт) на 30 дней.`]
      : ['Зафиксировать минимальный пилотный охват (20–50 тт) и целевое списание на старте.']),
    ...(missingData.length > 0 ? ['Дополнить недостающие данные (вес/цена/исторические продажи категории).'] : []),
  ];

  const structuredConclusion: StructuredConclusion = {
    productTitle: input.name || 'Новый продукт',
    marketAnalogsSummary:
      scoredInternal.length + scoredExternal.length > 0
        ? `Найдено ${scoredInternal.length} во внутренней базе и ${scoredExternal.length} во внешних источниках (прямых: ${directAnalogsTotal}).`
        : 'Прямые рыночные аналоги не найдены ни во внутренней базе, ни в подключённых внешних источниках.',
    internalDbSummary:
      activeRows.length === 0
        ? 'Внутренняя база данных не загружена.'
        : existsInDb
        ? `Категория «${categoryAnalysis.categoryName}»: ${categoryAnalysis.historicalCount} SKU, медиана выручки ${formatMoney(
            categoryAnalysis.medianRevenue
          )}, медиана маржи ${formatPercent(categoryAnalysis.medianMarginRate)}.`
        : `Категория «${categoryAnalysis.categoryName}» отсутствует во внутренней базе (${activeRows.length} SKU).`,
    externalMarketSummary:
      scoredExternal.length > 0
        ? `Внешние источники (${uniqueSorted(scoredExternal.map((e) => e.sourceName)).join(', ')}): ${scoredExternal.length} товаров (прямых: ${
            scoredExternal.filter((e) => e.classification === 'direct').length
          }, косвенных: ${scoredExternal.filter((e) => e.classification === 'indirect').length}, трендовых: ${
            scoredExternal.filter((e) => e.classification === 'trend').length
          }).`
        : externalLogs.length > 0
        ? 'Проверенные внешние источники не вернули релевантных товаров или были недоступны.'
        : 'Внешние источники не подключены или не проверялись.',
    pricePosition,
    advantages,
    risks: risks.map((r) => `${r.title}: ${r.detail}`),
    whatToCheck,
    preliminaryRecommendation: `${decision.code}. ${decision.why.join(' ')}`,
  };

  const explainability: ExplainabilityReport = {
    dataBasis,
    internalAnalogsUsedCount: scoredInternal.length,
    externalAnalogsUsedCount: scoredExternal.length,
    externalSourcesChecked: externalLogs,
    missingData,
    reliabilityLabel,
    contradictions,
    expertContextNote,
    provenanceBreakdown: {
      factualInternal: [
        activeRows.length > 0
          ? `${categoryAnalysis.historicalCount} исторических SKU категории из «${sourceLabel}»`
          : 'Исторические продажи отсутствуют',
        ...(analogMedianRevenue !== null ? [`Медианная фактическая выручка аналогов 90 дн.: ${formatMoney(analogMedianRevenue)}`] : []),
      ],
      externalMarket: [
        `${scoredExternal.length} реальных карточек из внешних каталогов/API`,
        ...(extPriced.length > 0
          ? [`Цены найдены у ${extPriced.length} внешних аналогов`]
          : ['Цены во внешних источниках отсутствуют или не сопоставимы по фасовке']),
      ],
      calculated: [
        ...(plannedUnitMarginRate !== null
          ? [`Расчётная юнит-маржа из цены и себестоимости: ${formatPercent(plannedUnitMarginRate)}`]
          : []),
        ...(inputUnitBreakdown.per100Price !== null
          ? [`Приведённая стоимость: ${formatRubles(inputUnitBreakdown.per100Price)} ${inputUnitBreakdown.per100Label}`]
          : []),
        ...(inputUnitBreakdown.perBasePrice !== null
          ? [`Приведённая базовая стоимость: ${formatRubles(inputUnitBreakdown.perBasePrice)} ${inputUnitBreakdown.perBaseLabel}`]
          : []),
      ],
      forecastedOrAssumed: [
        forecast.isPreliminaryEstimate
          ? 'Диапазоны выручки/спроса имеют статус предварительной экспертной оценки из-за ограниченной выборки.'
          : 'Прогноз выручки P25–P75 рассчитан по историческим когортам похожих SKU.',
      ],
    },
  };

  return {
    analyzedAt: new Date().toISOString(),
    sourceLabel,
    inputSnapshot: input,
    inputUnitBreakdown,
    sufficiency,
    sufficiencyDetail,
    categoryAnalysis,
    analogs: scoredInternal,
    externalAnalogs: scoredExternal,
    forecast,
    risks,
    comparisonRows,
    structuredConclusion,
    explainability,
    decision: {
      ...decision,
      contradictions,
    },
  };
}

function buildLaunchDecision(ctx: {
  input: LaunchInput;
  activeRowsCount: number;
  sufficiency: DataSufficiencyStatus;
  categoryAnalysis: CategoryAnalysis;
  directAnalogsTotal: number;
  externalAnalogsCount: number;
  forecast: LaunchForecast;
  risks: RiskItem[];
  priceTooHigh: boolean;
}): LaunchAnalysisResult['decision'] {
  const {
    input,
    activeRowsCount,
    sufficiency,
    categoryAnalysis,
    directAnalogsTotal,
    externalAnalogsCount,
    forecast,
    risks,
    priceTooHigh,
  } = ctx;
  const why: string[] = [];
  const riskLines = risks.map((r) => `${r.title}: ${r.detail}`);
  const recommendations: string[] = [];
  const contradictions: string[] = [];

  if (
    sufficiency === 'Недостаточно данных' &&
    activeRowsCount === 0 &&
    externalAnalogsCount === 0
  ) {
    return {
      code: 'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ',
      why: [
        'Внутренняя база данных не загружена, а внешние источники не подключены или не вернули аналоги.',
        'Без фактических продаж или рыночных цен выдача достоверного прогноза невозможна.',
      ],
      risks: riskLines,
      recommendations: [
        'Загрузите Excel/CSV-таблицу продаж или подключите внешние источники в разделе «База данных».',
        'После подключения данных повторно запустите анализ новинки.',
      ],
      contradictions: [],
    };
  }

  if (
    sufficiency === 'Недостаточно данных' &&
    !categoryAnalysis.existsInDb &&
    directAnalogsTotal < 2 &&
    externalAnalogsCount < 2
  ) {
    return {
      code: 'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ',
      why: [
        `Категория «${categoryAnalysis.categoryName}» отсутствует во внутренней базе данных.`,
        'Во внутренних и внешних источниках недостаточно прямых аналогов для достоверного вывода.',
      ],
      risks: riskLines,
      recommendations: [
        'Подключите дополнительные таблицы продаж или внешние каталоги с ценами по этой категории.',
        'При наличии бизнес-гипотезы проведите закрытую дегустацию и пилот в 20–40 магазинах.',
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
  const criticalMargin = unitMargin !== null && unitMargin <= 0.15;
  const lowMargin = unitMargin !== null && unitMargin < 0.28;
  const strongCategory =
    categoryAnalysis.existsInDb && catSuccessShare >= 0.65 && categoryAnalysis.historicalCount >= 10;
  const weakCategory =
    categoryAnalysis.existsInDb && categoryAnalysis.historicalCount >= 5 && catSuccessShare < 0.45;

  if (strongCategory && (criticalMargin || lowMargin)) {
    contradictions.push(
      `Противоречие: категория показывает сильную динамику (${formatPercent(catSuccessShare)} успешных), но расчётная маржа новинки низкая (${formatPercent(unitMargin)}).`
    );
  }
  if (strongCategory && priceTooHigh) {
    contradictions.push(
      'Противоречие: категория востребована, однако цена новинки (за упаковку или за 100 г/1 кг) выше верхнего квартиля аналогов.'
    );
  }
  if (weakCategory && unitMargin !== null && unitMargin >= 0.45) {
    contradictions.push(
      `Противоречие: высокая плановая маржа (${formatPercent(unitMargin)}) при слабой исторической выживаемости категории (${formatPercent(catSuccessShare)}).`
    );
  }

  let code: LaunchDecisionCode;

  if (criticalMargin && weakCategory) {
    code = 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push('Плановая экономика не обеспечивает достаточной маржи (≤ 15%).');
    why.push(`Категория показывает низкую долю успешных запусков (${formatPercent(catSuccessShare)}).`);
    recommendations.push('Отказаться от запуска или полностью пересмотреть закупочную себестоимость.');
  } else if (criticalMargin || (priceTooHigh && lowMargin)) {
    code = 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ';
    why.push(
      criticalMargin
        ? `Себестоимость (${formatRubles(input.costPrice)}) при цене (${formatRubles(input.price)}) даёт неприемлемую маржу ${formatPercent(unitMargin)}.`
        : 'Цена превышает рынок при недостаточной маржинальности.'
    );
    recommendations.push('Снизить себестоимость либо скорректировать цену / вес упаковки до диапазона аналогов.');
    recommendations.push('Повторно запустить расчёт после изменения параметров.');
  } else if (weakCategory && directAnalogsTotal < 3) {
    code = 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push(`Низкая историческая выживаемость в категории (${formatPercent(catSuccessShare)}).`);
    why.push('Отсутствуют прямые аналоги, подтверждающие устойчивый спрос.');
    recommendations.push('Не выводить в сеть без предварительного тестирования концепции на фокус-группе.');
  } else if (
    strongCategory &&
    directAnalogsTotal >= 4 &&
    sufficiency === 'Достаточно данных' &&
    !priceTooHigh &&
    !lowMargin &&
    (unitMargin === null || catMargin === null || unitMargin >= catMargin * 0.85) &&
    risks.filter((r) => r.severity === 'high').length === 0
  ) {
    code = 'РЕКОМЕНДУЕТСЯ ЗАПУСК';
    why.push(
      `Категория показывает сильные исторические результаты (${formatPercent(catSuccessShare)} успешных на ${categoryAnalysis.historicalCount} SKU).`
    );
    if (unitMargin !== null) {
      why.push(`Плановая маржинальность (${formatPercent(unitMargin)}) соответствует экономике категории.`);
    }
    why.push(`Найдено ${directAnalogsTotal} прямых сопоставимых аналогов.`);
    recommendations.push('Утвердить запуск с контролем доступности на полке в первые 30 дней.');
  } else if (priceTooHigh || lowMargin) {
    code = 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ';
    if (priceTooHigh) why.push('Цена (в пересчёте на упаковку или базовую единицу) выше конкурентного диапазона аналогов.');
    if (lowMargin) why.push(`Маржинальность (${formatPercent(unitMargin)}) ниже целевого уровня.`);
    recommendations.push('Сблизить цену или фасовку (вес/объём) с медианой прямых аналогов.');
    recommendations.push('После корректировки параметров провести тестовый запуск в ограниченном числе магазинов.');
  } else {
    code = 'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК';
    if (categoryAnalysis.existsInDb) {
      why.push(
        `Во внутренней базе категория «${categoryAnalysis.categoryName}» содержит ${categoryAnalysis.historicalCount} SKU (успешных: ${formatPercent(catSuccessShare)}).`
      );
    }
    if (externalAnalogsCount > 0) {
      why.push(`Во внешних источниках найдено ${externalAnalogsCount} похожих/трендовых товаров.`);
    }
    if (unitMargin !== null) {
      why.push(`Плановая маржинальность (${formatPercent(unitMargin)}) позволяет протестировать экономику.`);
    }
    if (forecast.isPreliminaryEstimate) {
      why.push('Прямых исторических аналогов недостаточно для уверенного тиражирования — нужен тест спроса.');
    }
    recommendations.push(
      `Провести дегустацию и тестовую партию в ${Math.min(
        100,
        Math.max(20, Math.round((input.stores || 80) * 0.4))
      )} торговых точках.`
    );
    recommendations.push('Оценить скорость оборота, повторные покупки и отзывы за 30 дней до масштабирования.');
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
    field: 'product_name / ingredients',
    description: 'Название товара и состав / ингредиенты',
    preLaunch: true,
    note: 'Используется для поиска прямых, косвенных и трендовых аналогов.',
  },
  {
    field: 'weight / package_unit (г, мл, шт, кг, л)',
    description: 'Вес / объём упаковки и единица измерения',
    preLaunch: true,
    note: 'Определяет пересчёт стоимости на 100 г / 1 кг, 100 мл / 1 л или 1 шт.',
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
    note: 'Определяет ценовую позицию и юнит-маржинальность.',
  },
  {
    field: 'season / establishment_dt',
    description: 'Сезон и дата заведения карточки / периода',
    preLaunch: true,
    note: 'Используется для хронологического разделения train/test.',
  },
  {
    field: 'revenue_30 / revenue_60 / revenue_90',
    description: 'Накопленная выручка за окна 30, 60 и 90 дней (внутренняя БД)',
    preLaunch: false,
    note: 'Пост-фактум метрика; запрещена как вход пре-лонч прогноза.',
  },
  {
    field: 'margin_amt_90 / margin_rate_90',
    description: 'Валовая прибыль и относительная маржинальность (%)',
    preLaunch: false,
    note: 'Ключевая фактическая метрика коммерческой эффективности.',
  },
  {
    field: 'external_source (dataOrigin = external)',
    description: 'Данные внешних каталогов, сайтов производителей и открытых API',
    preLaunch: true,
    note: 'Хранятся и отображаются отдельно от фактических внутренних продаж.',
  },
];
