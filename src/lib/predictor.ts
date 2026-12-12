import rawDataset from '../data/launchDataset.json';
import type {
  AbcTier,
  AnalogSku,
  DatasetFunnelStats,
  DictionaryField,
  EvaluationResult,
  FactorContribution,
  LaunchDataset,
  LaunchInput,
  ModelCoefficients,
  RiskItem,
  SkuRecord,
  ValidationMetric,
  ValidationSummary,
} from '../types/launch';

export const DATASET = rawDataset as unknown as LaunchDataset;
export const DEFAULT_SKU_ROWS: SkuRecord[] = DATASET.rows;

export const DEFAULT_FUNNEL_STATS: DatasetFunnelStats = {
  totalUploaded: 10909,
  startedSales: 4032,
  matureClosed: DEFAULT_SKU_ROWS.length,
  positiveGrowth: DEFAULT_SKU_ROWS.filter((r) => r.target === 1).length,
};

const intFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
});

const dec1Formatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const dec3Formatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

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
  if (abs >= 1_000_000_000) {
    return `${sign}${dec1Formatter.format(abs / 1_000_000_000)} млрд ₽`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${dec1Formatter.format(abs / 1_000_000)} млн ₽`;
  }
  if (abs >= 1_000) {
    return `${sign}${intFormatter.format(abs / 1_000)} тыс. ₽`;
  }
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
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
}

export function getCategories(rows: SkuRecord[] = DEFAULT_SKU_ROWS): string[] {
  return uniqueSorted(rows.map((r) => r.category));
}

export function getGroupsForCategory(category: string, rows: SkuRecord[] = DEFAULT_SKU_ROWS): string[] {
  if (!category) return [];
  return uniqueSorted(rows.filter((r) => r.category === category).map((r) => r.group));
}

export function getWaysForSelection(
  category: string,
  group: string,
  rows: SkuRecord[] = DEFAULT_SKU_ROWS
): string[] {
  if (!category) return [];
  return uniqueSorted(
    rows.filter((r) => r.category === category && (!group || r.group === group)).map((r) => r.way)
  );
}

export function buildEmpiricalCoefficients(rows: SkuRecord[]): ModelCoefficients {
  if (rows.length === 0) return { cat: {}, group: {}, way: {}, intercept: 0 };
  const globalRate = Math.min(0.98, Math.max(0.02, mean(rows.map((r) => r.target)) ?? 0.5));
  const intercept = Math.log(globalRate / (1 - globalRate));

  const smoothedDelta = (subset: SkuRecord[], priorStrength = 5) => {
    const pos = subset.reduce((s, r) => s + r.target, 0);
    const smoothed = (pos + priorStrength * globalRate) / (subset.length + priorStrength);
    const clipped = Math.min(0.98, Math.max(0.02, smoothed));
    return Math.log(clipped / (1 - clipped)) - intercept;
  };

  const cat: Record<string, number> = {};
  for (const c of getCategories(rows)) {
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

  // ROC-AUC and AP via sorted scores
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

      const deltaTp = tpr - prevTpr;
      const precAtCut = cumTp / (cumTp + cumFp);
      apAccum += deltaTp * precAtCut;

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

export function computeChronologicalValidation(
  rows: SkuRecord[],
  isBuiltinBaseline: boolean
): ValidationSummary {
  if (isBuiltinBaseline) {
    return {
      trainCount: DATASET.train,
      testCount: DATASET.test,
      testPos: DATASET.test_pos,
      testNeg: DATASET.test_neg,
      splitLabel: 'Train: 90 дн. < 01.07.2026 · Test: с 01.07.2026',
      global: DATASET.metrics.global,
      category: DATASET.metrics.category,
      model: DATASET.metrics.model,
      isBuiltinBaseline: true,
    };
  }

  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const splitIdx = Math.max(1, Math.floor(sorted.length * 0.7));
  const trainRows = sorted.slice(0, splitIdx);
  const testRows = sorted.slice(splitIdx);

  const testY = testRows.map((r) => r.target);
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
    if (!entry) return trainGlobalRate;
    return (entry.pos + 5 * trainGlobalRate) / (entry.total + 5);
  });
  const modelProbs = testRows.map((r) => {
    const z =
      trainCoef.intercept +
      (trainCoef.cat[r.category] || 0) +
      (trainCoef.group[r.group] || 0) +
      (trainCoef.way[r.way] || 0);
    return 1 / (1 + Math.exp(-z));
  });

  const testPos = testY.filter((v) => v === 1).length;
  const testNeg = testY.length - testPos;
  const splitDate = testRows[0]?.date || 'хронологический срез';

  return {
    trainCount: trainRows.length,
    testCount: testRows.length,
    testPos,
    testNeg,
    splitLabel: `Train: первые 70% (${trainRows.length}) · Test: от ${splitDate} (${testRows.length})`,
    global: computeBinaryMetrics(testY, globalProbs),
    category: computeBinaryMetrics(testY, catProbs),
    model: computeBinaryMetrics(testY, modelProbs),
    isBuiltinBaseline: false,
  };
}

function tokenize(text: string): Set<string> {
  const matches = text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z]+/g) || [];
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
  const unionSize = new Set([...setA, ...setB]).size;
  return intersection / Math.max(1, unionSize);
}

export function evaluateLaunch(
  input: LaunchInput,
  rows: SkuRecord[] = DEFAULT_SKU_ROWS,
  coef: ModelCoefficients = DATASET.coef
): EvaluationResult {
  const isNovelMode = input.mode === 'novel';

  if (isNovelMode) {
    const refRows = input.referenceCategory ? rows.filter((r) => r.category === input.referenceCategory) : [];
    const analogs: AnalogSku[] = (refRows.length > 0 ? refRows : rows)
      .map((r) => ({
        ...r,
        sim:
          jaccardSimilarity(`${input.name} ${input.conceptNote}`, r.name) +
          (r.category === input.referenceCategory ? 0.5 : 0),
      }))
      .filter((r) => r.sim > 0 || refRows.length > 0)
      .sort((a, b) => b.sim - a.sim || b.revenue - a.revenue)
      .slice(0, 6);

    const buildTrajectory = (subset: SkuRecord[]) => ({
      count: subset.length,
      r30: median(subset.map((r) => r.r30)),
      r60: median(subset.map((r) => r.r60)),
      r90: median(subset.map((r) => r.revenue)),
    });

    const abcCounts: Record<AbcTier, number> = { A: 0, B: 0, C: 0 };
    for (const r of refRows) abcCounts[r.abc] += 1;

    const posRef = refRows.filter((r) => r.target === 1);
    const negRef = refRows.filter((r) => r.target === 0);

    const storesQ1 = quantile(refRows.map((r) => r.stores), 0.25);
    const storesQ3 = quantile(refRows.map((r) => r.stores), 0.75);
    const priceQ1 = quantile(refRows.map((r) => r.price), 0.25);
    const priceQ3 = quantile(refRows.map((r) => r.price), 0.75);

    const risks: RiskItem[] = [
      {
        severity: 'warn',
        title: 'Принципиально новый продукт — прямой истории нет',
        detail:
          'Согласно ограничению модели, ВКУСЛАБ не рассчитывает вероятность успеха, если продукт открывает новую нишу без прямых аналогов в базе.',
      },
      {
        severity: 'info',
        title: 'Требуется проверка юнит-экономики и гипотезы спроса',
        detail:
          input.targetMarginRate > 0
            ? `Целевая маржа ТЗ: ${input.targetMarginRate}%. Проверьте себестоимость, сроки годности и списания на малом тесте.`
            : 'Зафиксируйте целевую маржу и допустимую долю списаний до старта пилота.',
      },
    ];

    if (input.stores > 300) {
      risks.push({
        severity: 'warn',
        title: 'Высокий плановый масштаб для первого теста новинки',
        detail: `Задано ${formatInt(input.stores)} тт. Для принципиально нового продукта безопаснее начать с пилота 30–120 тт в 1–2 кластерах.`,
      });
    }

    if (
      refRows.length > 0 &&
      input.price > 0 &&
      priceQ1 !== null &&
      priceQ3 !== null &&
      (input.price < priceQ1 || input.price > priceQ3)
    ) {
      risks.push({
        severity: 'warn',
        title: 'Цена вне диапазона выбранного ценового ориентира',
        detail: `Задано ${formatRubles(input.price)} при IQR ориентира «${input.referenceCategory}» ${formatInt(
          priceQ1
        )}–${formatInt(priceQ3)} ₽.`,
      });
    }

    return {
      adequate: false,
      groupValid: false,
      hasHistory: refRows.length > 0,
      isNovelMode: true,
      scopeLabel: refRows.length > 0 ? `косвенный ориентир: ${input.referenceCategory}` : 'прямых аналогов нет',
      poolSize: refRows.length,
      categorySize: refRows.length,
      groupSize: 0,
      score: null,
      logitZ: coef.intercept,
      intercept: coef.intercept,
      observedTargetShare: refRows.length > 0 ? mean(refRows.map((r) => r.target)) : null,
      revenueMedian: median(refRows.map((r) => r.revenue)),
      revenueQ1: quantile(refRows.map((r) => r.revenue), 0.25),
      revenueQ3: quantile(refRows.map((r) => r.revenue), 0.75),
      marginMedian: median(refRows.map((r) => r.margin)),
      marginRateMedian: median(refRows.map((r) => r.rate)),
      storesQ1,
      storesQ3,
      priceQ1,
      priceQ3,
      abcCounts,
      trajectoryAll: buildTrajectory(refRows),
      trajectoryPositive: buildTrajectory(posRef),
      trajectoryNegative: buildTrajectory(negRef),
      factors: [],
      risks,
      analogs,
      recommendation: {
        tier: 'abstain',
        headline: 'Пилотный запуск малым охватом + экспертная оценка',
        action:
          'Историческая ML-оценка отключена осознанно. Запустите пилот в 30–120 магазинах на 30–60 дней с замером повторных покупок, отзывов и списаний перед масштабированием.',
      },
    };
  }

  const categoryRows = rows.filter((r) => r.category === input.category);
  const groupRows = categoryRows.filter((r) => r.group === input.group && r.way === input.way);

  const groupValid = groupRows.length >= 5;
  const adequate =
    categoryRows.length >= 10 && groupValid && Boolean(input.category) && Boolean(input.group) && Boolean(input.way);
  const pool = groupValid ? groupRows : categoryRows;
  const scopeLabel = groupValid ? 'группа + направление' : 'категория (резервная выборка)';

  if (pool.length === 0) {
    return {
      adequate: false,
      groupValid: false,
      hasHistory: false,
      isNovelMode: false,
      scopeLabel: 'история отсутствует',
      poolSize: 0,
      categorySize: 0,
      groupSize: 0,
      score: null,
      logitZ: coef.intercept,
      intercept: coef.intercept,
      observedTargetShare: null,
      revenueMedian: null,
      revenueQ1: null,
      revenueQ3: null,
      marginMedian: null,
      marginRateMedian: null,
      storesQ1: null,
      storesQ3: null,
      priceQ1: null,
      priceQ3: null,
      abcCounts: { A: 0, B: 0, C: 0 },
      trajectoryAll: { count: 0, r30: null, r60: null, r90: null },
      trajectoryPositive: { count: 0, r30: null, r60: null, r90: null },
      trajectoryNegative: { count: 0, r30: null, r60: null, r90: null },
      factors: [],
      risks: [
        {
          severity: 'warn',
          title: 'Отсутствует сопоставимая история',
          detail:
            'Для выбранной категории нет зрелых исторических SKU. Модель отказывается от оценки.',
        },
        {
          severity: 'info',
          title: 'Требуется экспертная валидация',
          detail: 'При наличии бизнес-гипотезы проведите ограниченный пилот на небольшой группе точек.',
        },
      ],
      analogs: [],
      recommendation: {
        tier: 'abstain',
        headline: 'Отказ модели от оценки',
        action: 'Экспертный разбор и ограниченный тест, если команда считает принципиально новый продукт перспективным.',
      },
    };
  }

  const catCoef = coef.cat[input.category] || 0;
  const groupCoef = coef.group[input.group] || 0;
  const wayCoef = coef.way[input.way] || 0;
  const logitZ = coef.intercept + catCoef + groupCoef + wayCoef;
  const score = adequate ? 1 / (1 + Math.exp(-logitZ)) : null;

  const revenueMedian = median(pool.map((r) => r.revenue));
  const revenueQ1 = quantile(pool.map((r) => r.revenue), 0.25);
  const revenueQ3 = quantile(pool.map((r) => r.revenue), 0.75);
  const marginMedian = median(pool.map((r) => r.margin));
  const marginRateMedian = median(pool.map((r) => r.rate));
  const observedTargetShare = mean(pool.map((r) => r.target));

  const storesQ1 = quantile(pool.map((r) => r.stores), 0.25);
  const storesQ3 = quantile(pool.map((r) => r.stores), 0.75);
  const priceQ1 = quantile(pool.map((r) => r.price), 0.25);
  const priceQ3 = quantile(pool.map((r) => r.price), 0.75);

  const abcCounts: Record<AbcTier, number> = { A: 0, B: 0, C: 0 };
  for (const r of pool) {
    abcCounts[r.abc] += 1;
  }

  const posPool = pool.filter((r) => r.target === 1);
  const negPool = pool.filter((r) => r.target === 0);

  const buildTrajectory = (subset: SkuRecord[]) => ({
    count: subset.length,
    r30: median(subset.map((r) => r.r30)),
    r60: median(subset.map((r) => r.r60)),
    r90: median(subset.map((r) => r.revenue)),
  });

  const analogs: AnalogSku[] = categoryRows
    .map((r) => ({
      ...r,
      sim:
        3 * Number(r.group === input.group) +
        1 * Number(r.way === input.way) +
        jaccardSimilarity(`${input.name} ${input.conceptNote}`, r.name),
    }))
    .sort((a, b) => b.sim - a.sim || a.id - b.id)
    .slice(0, 8);

  const risks: RiskItem[] = [];
  if (!adequate) {
    risks.push({
      severity: 'warn',
      title: `Недостаточно точных аналогов (n=${groupRows.length})`,
      detail: 'Для расчёта ML-оценки требуется ≥ 5 SKU в связке «группа + направление» и ≥ 10 в категории.',
    });
  }
  if (
    input.stores > 0 &&
    storesQ1 !== null &&
    storesQ3 !== null &&
    (input.stores < storesQ1 || input.stores > storesQ3)
  ) {
    risks.push({
      severity: 'warn',
      title: 'Плановый охват вне центральных 50% аналогов',
      detail: `Задано ${formatInt(input.stores)} тт при IQR аналогов ${formatInt(storesQ1)}–${formatInt(
        storesQ3
      )} тт. Сигнал для проверки логистики и полок, не прогноз.`,
    });
  }
  if (
    input.price > 0 &&
    priceQ1 !== null &&
    priceQ3 !== null &&
    (input.price < priceQ1 || input.price > priceQ3)
  ) {
    risks.push({
      severity: 'warn',
      title: 'Плановая цена вне IQR фактических цен аналогов',
      detail: `Задано ${formatRubles(input.price)} при IQR ${formatInt(priceQ1)}–${formatInt(
        priceQ3
      )} ₽. Учитывайте различие цены полки и цены продажи.`,
    });
  }
  risks.push({
    severity: 'info',
    title: 'Отсутствует региональная разбивка и доступность на полке',
    detail: 'В таблице выгрузки нет плановой географии до запуска, магазинодней и фактов out-of-stock.',
  });
  risks.push({
    severity: 'info',
    title: 'Сезонность не включена в ML-коэффициенты',
    detail: 'В исторической базе отсутствуют многолетние сезонные циклы для оценки устойчивости по сезонам.',
  });

  const factors: FactorContribution[] = adequate
    ? [
        { label: 'Категория', valueName: input.category, logit: catCoef },
        { label: 'Группа', valueName: input.group, logit: groupCoef },
        { label: 'Направление', valueName: input.way, logit: wayCoef },
      ].sort((a, b) => Math.abs(b.logit) - Math.abs(a.logit))
    : [];

  let recommendation: EvaluationResult['recommendation'];
  if (!adequate || score === null) {
    recommendation = {
      tier: 'abstain',
      headline: 'Экспертный разбор и ограниченный тест',
      action: 'Опора на историю ненадёжна; проверьте экономику вручную и при уверенности запустите в малой когорте магазинов.',
    };
  } else if (score >= 0.7) {
    recommendation = {
      tier: 'high',
      headline: 'Зелёный сигнал прокси-модели (≥ 70%)',
      action: 'Обсудить планируемый запуск; отдельно подтвердить чистую маржинальность, логистическую доступность и географию.',
    };
  } else if (score >= 0.45) {
    recommendation = {
      tier: 'medium',
      headline: 'Пограничный профиль (45–70%)',
      action: 'Сопоставить с близкими аналогами без прироста на 61–90 дн. и рассмотреть поэтапный региональный ввод.',
    };
  } else {
    recommendation = {
      tier: 'low',
      headline: 'Повышенный риск стагнации (< 45%)',
      action: 'Запросить экспертное объяснение отличия от аналогов и проверить спрос на ограниченном тесте до масштабирования.',
    };
  }

  return {
    adequate,
    groupValid,
    hasHistory: true,
    isNovelMode: false,
    scopeLabel,
    poolSize: pool.length,
    categorySize: categoryRows.length,
    groupSize: groupRows.length,
    score,
    logitZ,
    intercept: coef.intercept,
    observedTargetShare,
    revenueMedian,
    revenueQ1,
    revenueQ3,
    marginMedian,
    marginRateMedian,
    storesQ1,
    storesQ3,
    priceQ1,
    priceQ3,
    abcCounts,
    trajectoryAll: buildTrajectory(pool),
    trajectoryPositive: buildTrajectory(posPool),
    trajectoryNegative: buildTrajectory(negPool),
    factors,
    risks,
    analogs,
    recommendation,
  };
}

export interface CategorySummary {
  category: string;
  count: number;
  medianRevenue: number;
  medianMarginRate: number;
  targetShare: number;
  totalRevenue: number;
}

export function getCategorySummaries(rows: SkuRecord[] = DEFAULT_SKU_ROWS): CategorySummary[] {
  return getCategories(rows)
    .map((category) => {
      const subset = rows.filter((r) => r.category === category);
      return {
        category,
        count: subset.length,
        medianRevenue: median(subset.map((r) => r.revenue)) || 0,
        medianMarginRate: median(subset.map((r) => r.rate)) || 0,
        targetShare: mean(subset.map((r) => r.target)) || 0,
        totalRevenue: subset.reduce((s, r) => s + r.revenue, 0),
      };
    })
    .sort((a, b) => b.count - a.count);
}

export const DATA_DICTIONARY: DictionaryField[] = [
  {
    field: 'establishment_dt',
    description: 'Дата заведения карточки SKU в 1С',
    preLaunch: true,
    note: 'Доступно при формировании ТЗ (с учётом даты заведения).',
  },
  {
    field: 'establishment_month / establishment_season',
    description: 'Месяц и сезон даты заведения: зима (дек–фев), весна (мар–май), лето (июн–авг), осень (сен–ноя)',
    preLaunch: true,
    note: 'Отражает время заведения карточки, не дату первой фактической продажи.',
  },
  {
    field: 'first_sale_dt',
    description: 'Дата первой продажи SKU; от неё отсчитываются окна 30/60/90 дней',
    preLaunch: false,
    note: 'Факт старта продаж.',
  },
  {
    field: 'window_30_closed / window_60_closed / window_90_closed',
    description: 'Окно закрыто, если первая продажа + N дней уже не позже даты выгрузки',
    preLaunch: false,
    note: 'База анализа модели: window_90_closed = true.',
  },
  {
    field: 'revenue_30 / revenue_60 / revenue_90',
    description: 'Накопленная сумма total_revenue_amt за окно 30, 60 и 90 дней',
    preLaunch: false,
    note: 'Используется для расчёта прокси-таргета и анализа траектории аналогов.',
  },
  {
    field: 'quantity_30 / quantity_60 / quantity_90',
    description: 'Сумма total_sales_qnt за окно в единицах учёта товара',
    preLaunch: false,
    note: 'Участвует в проверке реального прироста на 61–90-й день (quantity_90 − quantity_60 > 0).',
  },
  {
    field: 'sale_price_30 / 60 / 90',
    description: 'Фактическая цена продажи: выручка окна / количество окна',
    preLaunch: false,
    note: 'Отличается от плановой цены полки из-за скидок и промо.',
  },
  {
    field: 'shelf_price_30 / 60 / 90',
    description: 'Цена полки до скидок (online по price_online, офлайн по retail_price)',
    preLaunch: false,
    note: 'В продакшене для пре-лонч модели нужна зафиксированная до старта плановая цена.',
  },
  {
    field: 'margin_amt_30 / 60 / 90',
    description: 'Валовая маржа: выручка минус (количество × себестоимость с НДС)',
    preLaunch: false,
    note: 'Вспомогательная метрика оценки успешности новинки.',
  },
  {
    field: 'margin_rate_30 / 60 / 90',
    description: 'Относительная маржинальность: валовая маржа / выручка окна',
    preLaunch: false,
    note: 'Пусто при нулевой выручке.',
  },
  {
    field: 'rating_avg / rating_cnt / review_cnt (30/60/90)',
    description: 'Средний балл оценок, количество оценок и отзывов с непустым текстом по date_add',
    preLaunch: false,
    note: 'Пост-фактум сигнал качества продукта — не используется как вход пре-лонч прогноза.',
  },
  {
    field: 'store_cnt_30 / 60 / 90',
    description: 'Число различных торговых точек с ненулевыми продажами или выручкой в окне',
    preLaunch: false,
    note: 'Фактический охват ТТ; для прогноза до старта требуется плановый масштаб.',
  },
];
