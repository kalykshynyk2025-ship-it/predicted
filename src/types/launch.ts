export type Season = 'зима' | 'весна' | 'лето' | 'осень';
export type AbcTier = 'A' | 'B' | 'C';
export type InferredColumnType = 'number' | 'date' | 'boolean' | 'string' | 'empty';
export type SaveMode = 'replace' | 'append' | 'update' | 'comparison';
export type DataSufficiencyStatus = 'Достаточно данных' | 'Ограниченная выборка' | 'Недостаточно данных';

export type MeasureUnit = 'г' | 'мл' | 'шт' | 'кг' | 'л';
export type UnitDimension = 'mass' | 'volume' | 'piece' | 'unknown';
export type DataOrigin = 'internal' | 'external';
export type AnalogClassification = 'direct' | 'indirect' | 'trend';

export type ExternalSourceType =
  | 'openfoodfacts'
  | 'perekrestok'
  | 'json_feed'
  | 'csv_feed'
  | 'html_catalog'
  | 'search_api';

export type ExternalSourceStatus =
  | 'idle'
  | 'available'
  | 'connected'
  | 'auth_error'
  | 'connection_error'
  | 'format_error'
  | 'no_results'
  | 'rate_limited'
  | 'setup_required';

export type LaunchDecisionCode =
  | 'РЕКОМЕНДУЕТСЯ ЗАПУСК'
  | 'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК'
  | 'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ'
  | 'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК'
  | 'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ';

export interface UnitPriceBreakdown {
  dimension: UnitDimension;
  originalSize: number | null;
  originalUnit: MeasureUnit | null;
  packageDisplay: string;
  per100Label: string | null;
  per100Price: number | null;
  perBaseLabel: string | null;
  perBasePrice: number | null;
}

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
  packageSize: number | null;
  packageUnit: MeasureUnit | null;
  ingredients?: string;
  rating: number | null;
  ratings: number;
  reviews: number;
  target: 0 | 1;
  abc: AbcTier;
  description?: string;
  dataOrigin: DataOrigin;
  sourceName?: string;
  sourceUrl?: string;
}

export interface ExternalProductRecord {
  id: string;
  barcode?: string;
  sourceId: string;
  sourceName: string;
  sourceType: ExternalSourceType;
  sourceUrl: string;
  imageUrl?: string;
  name: string;
  brand: string;
  category: string;
  ingredients: string;
  nutrition?: string;
  price: number | null;
  packageSize: number | null;
  packageUnit: MeasureUnit | null;
  stores: string;
  rating: number | null;
  nutritionGrade?: string;
  fetchedAt: string;
  dataOrigin: 'external';
}

export interface ExternalSourceConfig {
  id: string;
  name: string;
  type: ExternalSourceType;
  url: string;
  query: string;
  enabled: boolean;
  status: ExternalSourceStatus;
  statusMessage: string;
  lastUpdatedAt: string | null;
  recordsCount: number;
  processedCount?: number;
  errorCount?: number;
  lastError?: string | null;
  records: ExternalProductRecord[];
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

export interface LaunchInput {
  name: string;
  description: string;
  ingredients: string;
  category: string;
  customCategory: string;
  useCustomCategory: boolean;
  group: string;
  customGroup: string;
  way: string;
  packageSize: number;
  packageUnit: MeasureUnit;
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
  classification: AnalogClassification;
  unitCompatible: boolean;
  unitBreakdown: UnitPriceBreakdown;
}

export interface ExternalAnalogResult extends ExternalProductRecord {
  similarityScore: number;
  matchReasons: string[];
  classification: AnalogClassification;
  unitCompatible: boolean;
  unitBreakdown: UnitPriceBreakdown;
}

export interface ExternalSourceCheckLog {
  sourceId: string;
  sourceName: string;
  url: string;
  status: 'ok' | 'error';
  statusCode?: ExternalSourceStatus;
  message: string;
  foundCount: number;
}

export interface RangeEstimate {
  low: number | null;
  median: number | null;
  high: number | null;
}

export interface LaunchForecast {
  isPreliminaryEstimate: boolean;
  methodLabel: string;
  mlProxyScore: number | null;
  expectedQuantity: RangeEstimate;
  expectedRevenue30: RangeEstimate;
  expectedRevenue60: RangeEstimate;
  expectedRevenue90: RangeEstimate;
  expectedGrossProfit: RangeEstimate;
  expectedMarginRate: number | null;
  plannedUnitMarginRate: number | null;
  estimatedPriceBand: {
    packageLow: number | null;
    packageHigh: number | null;
    unitLow: number | null;
    unitHigh: number | null;
    unitLabel: string | null;
  };
  demandLevel: 'Высокий (прогноз)' | 'Умеренный (прогноз)' | 'Неопределённый / низкий';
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
  originNote?: string;
}

export interface CustomManagerAnalog {
  id: string;
  name: string;
  price: number | null;
  packageSize: number | null;
  packageUnit: MeasureUnit;
  source: string;
  note: string;
}

export interface ExpertAssessmentRecord {
  id: string;
  analysisId: string;
  createdAt: string;
  updatedAt: string;
  productName: string;
  categoryName: string;
  systemDecision: LaunchDecisionCode;
  action: 'confirmed' | 'overridden';
  managerDecision: LaunchDecisionCode;
  comment: string;
  disagreementReasons: string;
  tastingResult: string;
  testSalesNotes: string;
  customAnalogs: CustomManagerAnalog[];
}

export interface StructuredConclusion {
  productTitle: string;
  marketAnalogsSummary: string;
  internalDbSummary: string;
  externalMarketSummary: string;
  pricePosition: 'Ниже аналогов' | 'В пределах аналогов' | 'Выше аналогов' | 'Недостаточно данных для сравнения';
  advantages: string[];
  risks: string[];
  whatToCheck: string[];
  preliminaryRecommendation: string;
}

export interface ExplainabilityReport {
  dataBasis: string[];
  internalAnalogsUsedCount: number;
  externalAnalogsUsedCount: number;
  externalSourcesChecked: ExternalSourceCheckLog[];
  missingData: string[];
  reliabilityLabel: 'Высокая (историческая БД)' | 'Умеренная (смешанные данные)' | 'Низкая (предварительная экспертная оценка)';
  contradictions: string[];
  expertContextNote: string | null;
  provenanceBreakdown: {
    factualInternal: string[];
    externalMarket: string[];
    calculated: string[];
    forecastedOrAssumed: string[];
  };
}

export interface LaunchAnalysisResult {
  analyzedAt: string;
  sourceLabel: string;
  inputSnapshot: LaunchInput;
  inputUnitBreakdown: UnitPriceBreakdown;
  sufficiency: DataSufficiencyStatus;
  sufficiencyDetail: string;
  categoryAnalysis: CategoryAnalysis;
  analogs: AnalogSku[];
  externalAnalogs: ExternalAnalogResult[];
  forecast: LaunchForecast;
  risks: RiskItem[];
  comparisonRows: ComparisonMetricRow[];
  structuredConclusion: StructuredConclusion;
  explainability: ExplainabilityReport;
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
  expertAssessment?: ExpertAssessmentRecord;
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
  saveMode: SaveMode | 'legacy_archive';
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

export type GoogleSheetAccessStatus =
  | 'idle'
  | 'ready'
  | 'imported'
  | 'auth_error'
  | 'connection_error'
  | 'format_error';

export interface GoogleSheetSourceConfig {
  id: string;
  name: string;
  url: string;
  isPreset?: boolean;
  status: GoogleSheetAccessStatus;
  statusMessage: string;
  lastImportedAt: string | null;
  sheetNames?: string[];
  recordsCount?: number;
}

export interface RepositoryState {
  activeVersionId: string;
  versions: DatabaseVersionRecord[];
  comparisonDataset: ComparisonDatasetRecord | null;
  externalSources: ExternalSourceConfig[];
  googleSheets: GoogleSheetSourceConfig[];
  savedAnalyses: SavedAnalysisRecord[];
}
