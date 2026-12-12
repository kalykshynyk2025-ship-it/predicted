export type Season = 'зима' | 'весна' | 'лето' | 'осень';
export type AbcTier = 'A' | 'B' | 'C';
export type InferredColumnType = 'number' | 'date' | 'boolean' | 'string' | 'empty';
export type SaveMode = 'replace' | 'append' | 'update' | 'comparison';
export type DataSufficiencyStatus = 'Достаточно данных' | 'Ограниченная выборка' | 'Недостаточно данных';

export type LaunchDecisionCode =
  | 'РЕКОМЕНДУЕТСЯ ЗАПУСК'
  | 'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК'
  | 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ'
  | 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК'
  | 'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ';

export interface SkuRecord {
  id: number;
  name: string;
  category: string;
  group: string;
  way: string;
  season: Season | string;
  month: number;
  date: string;
  firstSaleDate: string;
  window90Closed: boolean;
  revenue: number;
  r30: number;
  r60: number;
  quantity: number;
  q30: number;
  q60: number;
  margin: number;
  rate: number;
  costPrice: number | null;
  stores: number;
  price: number;
  rating: number | null;
  ratings: number;
  reviews: number;
  target: 0 | 1;
  abc: AbcTier;
  description?: string;
}

export interface ModelCoefficients {
  cat: Record<string, number>;
  group: Record<string, number>;
  way: Record<string, number>;
  intercept: number;
}

export interface ValidationMetric {
  auc: number;
  ap: number;
  brier: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  confusion: number[][];
}

export interface ValidationSummary {
  sufficientForTesting: boolean;
  insufficientReason?: string;
  trainCount: number;
  testCount: number;
  testPos: number;
  testNeg: number;
  splitLabel: string;
  global: ValidationMetric;
  category: ValidationMetric;
  model: ValidationMetric;
  isBuiltinBaseline: boolean;
}

export interface DatasetFunnelStats {
  totalUploaded: number;
  startedSales: number;
  matureClosed: number;
  positiveGrowth: number;
}

export interface LaunchDataset {
  rows: Array<{
    id: number;
    name: string;
    category: string;
    group: string;
    way: string;
    season: string;
    month: number;
    date: string;
    revenue: number;
    margin: number;
    rate: number;
    stores: number;
    price: number;
    rating: number | null;
    ratings: number;
    reviews: number;
    target: 0 | 1;
    abc: AbcTier;
    r30: number;
    r60: number;
  }>;
  coef: ModelCoefficients;
  metrics: {
    global: ValidationMetric;
    category: ValidationMetric;
    model: ValidationMetric;
  };
  train: number;
  test: number;
  test_pos: number;
  test_neg: number;
}

export interface LaunchInput {
  name: string;
  description: string;
  category: string;
  customCategory: string;
  useCustomCategory: boolean;
  group: string;
  customGroup: string;
  way: string;
  price: number;
  costPrice: number;
  season: Season;
  plannedLaunchDate: string;
  stores: number;
  geo: string;
  targetAudience: string;
  competitiveAdvantages: string;
}

export interface CategoryAnalysis {
  existsInDb: boolean;
  categoryName: string;
  historicalCount: number;
  groupCount: number;
  successfulCount: number;
  weakCount: number;
  medianRevenue: number | null;
  meanQuantity: number | null;
  medianMarginRate: number | null;
  medianPrice: number | null;
  competitionLevel: 'Низкая' | 'Умеренная' | 'Высокая' | 'Нет данных';
}

export interface AnalogSku extends SkuRecord {
  similarityScore: number;
  matchReasons: string[];
}

export interface RangeEstimate {
  low: number | null;
  median: number | null;
  high: number | null;
}

export interface LaunchForecast {
  methodLabel: string;
  mlProxyScore: number | null;
  expectedQuantity: RangeEstimate;
  expectedRevenue30: RangeEstimate;
  expectedRevenue60: RangeEstimate;
  expectedRevenue90: RangeEstimate;
  expectedGrossProfit: RangeEstimate;
  expectedMarginRate: number | null;
  plannedUnitMarginRate: number | null;
}

export interface RiskItem {
  code: string;
  severity: 'high' | 'warn' | 'info';
  title: string;
  detail: string;
}

export interface ComparisonMetricRow {
  metric: string;
  newProductValue: string;
  analogMedianValue: string;
  newNumeric: number | null;
  analogNumeric: number | null;
  unit: string;
}

export interface LaunchAnalysisResult {
  analyzedAt: string;
  sourceLabel: string;
  inputSnapshot: LaunchInput;
  sufficiency: DataSufficiencyStatus;
  sufficiencyDetail: string;
  categoryAnalysis: CategoryAnalysis;
  analogs: AnalogSku[];
  forecast: LaunchForecast;
  risks: RiskItem[];
  comparisonRows: ComparisonMetricRow[];
  decision: {
    code: LaunchDecisionCode;
    why: string[];
    risks: string[];
    recommendations: string[];
    contradictions: string[];
  };
}

export interface SavedAnalysisRecord {
  id: string;
  createdAt: string;
  datasetVersionId: string;
  datasetLabel: string;
  input: LaunchInput;
  result: LaunchAnalysisResult;
}

export interface DictionaryField {
  field: string;
  description: string;
  preLaunch: boolean;
  note: string;
}

export interface ColumnSchemaInfo {
  name: string;
  type: InferredColumnType;
  nonEmptyCount: number;
  emptyCount: number;
  totalCount: number;
  samples: string[];
}

export interface DatabaseVersionRecord {
  id: string;
  versionNumber: number;
  label: string;
  fileNames: string[];
  saveMode: SaveMode | 'builtin';
  createdAt: string;
  totalUploadedRows: number;
  processedRowsCount: number;
  categoriesCount: number;
  groupsCount: number;
  funnel: DatasetFunnelStats;
  rows: SkuRecord[];
  isBuiltin: boolean;
}

export interface ComparisonDatasetRecord {
  label: string;
  fileNames: string[];
  loadedAt: string;
  rows: SkuRecord[];
}

export interface RepositoryState {
  activeVersionId: string;
  versions: DatabaseVersionRecord[];
  comparisonDataset: ComparisonDatasetRecord | null;
  savedAnalyses: SavedAnalysisRecord[];
}
