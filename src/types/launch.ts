export type Season = 'зима' | 'весна' | 'лето' | 'осень';
export type AbcTier = 'A' | 'B' | 'C';
export type ProductMode = 'existing' | 'novel';
export type InferredColumnType = 'number' | 'date' | 'boolean' | 'string' | 'empty';

export interface SkuRecord {
  id: number;
  name: string;
  category: string;
  group: string;
  way: string;
  season: Season | string;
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
  rows: SkuRecord[];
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
  mode: ProductMode;
  name: string;
  conceptNote: string;
  category: string;
  group: string;
  way: string;
  customCategoryName: string;
  referenceCategory: string;
  season: Season;
  geo: string;
  stores: number;
  price: number;
  targetMarginRate: number;
}

export interface SavedScenario extends LaunchInput {
  id: string;
  savedAt: string;
  score: number | null;
  adequate: boolean;
}

export interface FactorContribution {
  label: string;
  valueName: string;
  logit: number;
}

export interface RiskItem {
  severity: 'warn' | 'info';
  title: string;
  detail: string;
}

export interface AnalogSku extends SkuRecord {
  sim: number;
}

export interface TrajectoryStats {
  count: number;
  r30: number | null;
  r60: number | null;
  r90: number | null;
}

export interface EvaluationResult {
  adequate: boolean;
  groupValid: boolean;
  hasHistory: boolean;
  isNovelMode: boolean;
  scopeLabel: string;
  poolSize: number;
  categorySize: number;
  groupSize: number;
  score: number | null;
  logitZ: number;
  intercept: number;
  observedTargetShare: number | null;
  revenueMedian: number | null;
  revenueQ1: number | null;
  revenueQ3: number | null;
  marginMedian: number | null;
  marginRateMedian: number | null;
  storesQ1: number | null;
  storesQ3: number | null;
  priceQ1: number | null;
  priceQ3: number | null;
  abcCounts: Record<AbcTier, number>;
  trajectoryAll: TrajectoryStats;
  trajectoryPositive: TrajectoryStats;
  trajectoryNegative: TrajectoryStats;
  factors: FactorContribution[];
  risks: RiskItem[];
  analogs: AnalogSku[];
  recommendation: {
    tier: 'high' | 'medium' | 'low' | 'abstain';
    headline: string;
    action: string;
  };
}

export interface DictionaryField {
  field: string;
  description: string;
  preLaunch: boolean;
  note: string;
}

export interface DatasetSourceInfo {
  label: string;
  sourceType: 'builtin' | 'file' | 'gsheet' | 'merged';
  fileNames: string[];
  rowCount: number;
  loadedAt: string;
}

export interface ColumnSchemaInfo {
  name: string;
  type: InferredColumnType;
  nonEmptyCount: number;
  totalCount: number;
  samples: string[];
}
