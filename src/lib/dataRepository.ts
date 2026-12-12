import type {
  ComparisonDatasetRecord,
  DatabaseVersionRecord,
  DatasetFunnelStats,
  ExpertAssessmentRecord,
  ExternalProductRecord,
  ExternalSourceConfig,
  ExternalSourceStatus,
  GoogleSheetSourceConfig,
  RepositoryState,
  SaveMode,
  SavedAnalysisRecord,
  SkuRecord,
} from '../types/launch';
import { GOOGLE_CUSTOM_SEARCH_ENDPOINT } from './externalSources';

export const TEST_PRODUCTS_SHEET_ID = 'gsheet-test-products';
export const TEST_PRODUCTS_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1qEtNkDP3h6Gih6eIj5Ca8nloZ8gw4IMEXXiuyYz03Rs/edit?usp=drivesdk';

export function createDefaultGoogleSheets(): GoogleSheetSourceConfig[] {
  return [
    {
      id: TEST_PRODUCTS_SHEET_ID,
      name: 'Тестовая база продуктов',
      url: TEST_PRODUCTS_SHEET_URL,
      isPreset: true,
      status: 'ready',
      statusMessage: 'Доступна для импорта. Выберите источник и нажмите «Импортировать».',
      lastImportedAt: null,
    },
  ];
}

export function createInitialRepositoryState(): RepositoryState {
  return {
    activeVersionId: '',
    versions: [],
    comparisonDataset: null,
    externalSources: [],
    googleSheets: createDefaultGoogleSheets(),
    savedAnalyses: [],
  };
}

const DB_NAME = 'vkuslab_repository_db';
const DB_VERSION = 1;
const STORE_NAME = 'state_store';
const STATE_KEY = 'repository_state_v2';
const FALLBACK_LS_KEY = 'vkuslab_repository_fallback_v2';

const VALID_EXT_STATUSES = new Set<ExternalSourceStatus>([
  'idle',
  'available',
  'connected',
  'auth_error',
  'connection_error',
  'format_error',
  'no_results',
  'rate_limited',
  'setup_required',
]);

function normalizeExternalStatus(raw: unknown): ExternalSourceStatus {
  if (typeof raw === 'string' && VALID_EXT_STATUSES.has(raw as ExternalSourceStatus)) {
    return raw as ExternalSourceStatus;
  }
  if (raw === 'error') {
    return 'connection_error';
  }
  return 'idle';
}

function externalRecordDedupeKey(r: ExternalProductRecord): string {
  if (r.barcode && r.barcode.trim()) {
    return `bc:${r.barcode.trim()}`;
  }
  const cleanName = r.name.trim().toLowerCase();
  const cleanBrand = (r.brand || '').trim().toLowerCase();
  const cleanUrl = (r.sourceUrl || '').trim().toLowerCase();
  if (cleanUrl) {
    return `url:${cleanUrl}|${cleanName}`;
  }
  return `nb:${cleanName}|${cleanBrand}`;
}

/**
 * Non-destructive merge & deduplication for external product records.
 * Keeps previously collected records and enriches existing entries with newer fields.
 */
export function mergeExternalRecords(
  existing: ExternalProductRecord[],
  incoming: ExternalProductRecord[]
): ExternalProductRecord[] {
  const map = new Map<string, ExternalProductRecord>();

  for (const rec of existing || []) {
    if (!rec || !rec.name?.trim()) continue;
    map.set(externalRecordDedupeKey(rec), rec);
  }

  for (const rec of incoming || []) {
    if (!rec || !rec.name?.trim()) continue;
    const key = externalRecordDedupeKey(rec);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, rec);
    } else {
      map.set(key, {
        ...prev,
        ...rec,
        barcode: rec.barcode || prev.barcode,
        brand: rec.brand || prev.brand,
        category: rec.category || prev.category,
        ingredients: rec.ingredients || prev.ingredients,
        nutrition: rec.nutrition || prev.nutrition,
        imageUrl: rec.imageUrl || prev.imageUrl,
        price: rec.price !== null ? rec.price : prev.price,
        packageSize: rec.packageSize !== null ? rec.packageSize : prev.packageSize,
        packageUnit: rec.packageUnit || prev.packageUnit,
        stores: rec.stores || prev.stores,
        rating: rec.rating !== null ? rec.rating : prev.rating,
        nutritionGrade: rec.nutritionGrade || prev.nutritionGrade,
      });
    }
  }

  return Array.from(map.values());
}

function sanitizeExternalSource(raw: ExternalSourceConfig): ExternalSourceConfig {
  let type = raw.type;
  let url = (raw.url || '').trim();
  const status = normalizeExternalStatus(raw.status);
  let statusMessage = raw.statusMessage || '';

  // Fix legacy/misconfigured search_api endpoints (e.g. https://www.yandex.ru/) to official Google Custom Search API
  if (type === 'search_api' && url !== GOOGLE_CUSTOM_SEARCH_ENDPOINT) {
    url = GOOGLE_CUSTOM_SEARCH_ENDPOINT;
    if (statusMessage.toLowerCase().includes('yandex') || statusMessage.toLowerCase().includes('json')) {
      statusMessage =
        'Адрес поиска обновлён на официальный Google Custom Search API (googleapis.com/customsearch/v1). Проверьте соединение.';
    }
  }

  // Delegate Perekrestok URLs to dedicated perekrestok adapter
  if (type === 'html_catalog' && url.toLowerCase().includes('perekrestok.ru')) {
    type = 'perekrestok';
  }

  const records = Array.isArray(raw.records) ? raw.records : [];

  return {
    ...raw,
    type,
    url,
    status,
    statusMessage,
    recordsCount: raw.recordsCount ?? records.length,
    processedCount: raw.processedCount ?? records.length,
    errorCount: raw.errorCount ?? 0,
    lastError: raw.lastError ?? null,
    records,
  };
}

function sanitizeLoadedState(raw: Partial<RepositoryState>): RepositoryState {
  // Remove legacy builtin demo data (builtin-v1), preserve all real user uploads,
  // external connections, and real saved analyses/expert assessments.
  const rawVersions = Array.isArray(raw.versions) ? raw.versions : [];
  const realVersions = rawVersions
    .filter((v) => !v.isBuiltin && v.id !== 'builtin-v1')
    .map((v) => ({
      ...v,
      rows: Array.isArray(v.rows)
        ? v.rows.map((r) => ({
            ...r,
            packageSize: r.packageSize ?? null,
            packageUnit: r.packageUnit ?? null,
            dataOrigin: r.dataOrigin || ('internal' as const),
            sourceName: r.sourceName || v.label || 'Загруженная таблица',
          }))
        : [],
    }));

  const validActiveId = realVersions.some((v) => v.id === raw.activeVersionId)
    ? (raw.activeVersionId as string)
    : realVersions[0]?.id || '';

  const externalSources = Array.isArray(raw.externalSources)
    ? raw.externalSources.map(sanitizeExternalSource)
    : [];

  const storedSheets = Array.isArray(raw.googleSheets) ? raw.googleSheets : [];
  const hasPreset = storedSheets.some((g) => g.id === TEST_PRODUCTS_SHEET_ID);
  const normalizedSheets = storedSheets.map((g) =>
    g.id === TEST_PRODUCTS_SHEET_ID
      ? {
          ...g,
          name: 'Тестовая база продуктов',
          url: TEST_PRODUCTS_SHEET_URL,
          isPreset: true,
        }
      : g
  );
  const googleSheets = hasPreset
    ? normalizedSheets
    : [...createDefaultGoogleSheets(), ...normalizedSheets];

  return {
    activeVersionId: validActiveId,
    versions: realVersions,
    comparisonDataset: raw.comparisonDataset || null,
    externalSources,
    googleSheets,
    savedAnalyses: Array.isArray(raw.savedAnalyses) ? raw.savedAnalyses : [],
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

export async function loadRepositoryState(): Promise<RepositoryState> {
  try {
    const db = await openDatabase();
    const stored = await new Promise<RepositoryState | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => resolve(req.result as RepositoryState | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (stored && typeof stored === 'object') {
      return sanitizeLoadedState(stored);
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RepositoryState>;
      if (parsed && typeof parsed === 'object') {
        return sanitizeLoadedState(parsed);
      }
    }
  } catch {
    // Ignore parse error
  }

  return createInitialRepositoryState();
}

export async function saveRepositoryState(state: RepositoryState): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(state, STATE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
    return;
  } catch {
    // Fallback to localStorage for environments without IndexedDB
  }

  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(state));
  } catch {
    // Storage quota exceeded
  }
}

export function getActiveVersion(state: RepositoryState): DatabaseVersionRecord | null {
  if (state.versions.length === 0) return null;
  return state.versions.find((v) => v.id === state.activeVersionId) || state.versions[0] || null;
}

export function getAllExternalRecords(state: RepositoryState): ExternalProductRecord[] {
  const all: ExternalProductRecord[] = [];
  const seen = new Set<string>();
  for (const src of state.externalSources) {
    if (!src.enabled) continue;
    for (const r of src.records || []) {
      const key = `${src.id}|${externalRecordDedupeKey(r)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(r);
    }
  }
  return all;
}

export function mergeRecordsByKey(
  existing: SkuRecord[],
  incoming: SkuRecord[],
  mode: 'append' | 'update'
): { rows: SkuRecord[]; addedCount: number; updatedCount: number; skippedDuplicates: number } {
  const keyOf = (r: SkuRecord) => {
    if (r.id > 0 && r.id < 900000) return `id:${r.id}`;
    return `nd:${r.name.trim().toLowerCase()}|${r.date}`;
  };

  const map = new Map<string, SkuRecord>();
  for (const r of existing) {
    map.set(keyOf(r), r);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let skippedDuplicates = 0;

  for (const r of incoming) {
    const k = keyOf(r);
    const exists = map.has(k);
    if (!exists) {
      map.set(k, r);
      addedCount += 1;
    } else if (mode === 'update') {
      map.set(k, r);
      updatedCount += 1;
    } else {
      skippedDuplicates += 1;
    }
  }

  return {
    rows: Array.from(map.values()),
    addedCount,
    updatedCount,
    skippedDuplicates,
  };
}

export function commitDatasetToRepository(
  prevState: RepositoryState,
  params: {
    saveMode: SaveMode;
    label: string;
    fileNames: string[];
    incomingRows: SkuRecord[];
    incomingFunnel: DatasetFunnelStats;
  }
): { nextState: RepositoryState; summary: string } {
  const active = getActiveVersion(prevState);

  if (params.saveMode === 'comparison') {
    const comp: ComparisonDatasetRecord = {
      label: params.label,
      fileNames: params.fileNames,
      loadedAt: new Date().toISOString(),
      rows: params.incomingRows,
    };
    return {
      nextState: {
        ...prevState,
        comparisonDataset: comp,
      },
      summary: `Загружен отдельный набор для сравнения: «${params.label}» (${params.incomingRows.length} SKU). Основная база не изменена.`,
    };
  }

  let nextRows: SkuRecord[] = [];
  let nextFunnel: DatasetFunnelStats;
  let summary = '';

  if (params.saveMode === 'replace' || !active) {
    nextRows = params.incomingRows;
    nextFunnel = {
      totalUploaded: params.incomingFunnel.totalUploaded,
      startedSales: params.incomingFunnel.startedSales,
      matureClosed: nextRows.length,
      positiveGrowth: nextRows.filter((r) => r.target === 1).length,
    };
    summary = `Подключена база данных «${params.label}»: ${nextRows.length} SKU (из ${params.incomingFunnel.totalUploaded} строк).`;
  } else {
    const merged = mergeRecordsByKey(active.rows, params.incomingRows, params.saveMode);
    nextRows = merged.rows;
    nextFunnel = {
      totalUploaded: active.funnel.totalUploaded + params.incomingFunnel.totalUploaded,
      startedSales: active.funnel.startedSales + params.incomingFunnel.startedSales,
      matureClosed: nextRows.length,
      positiveGrowth: nextRows.filter((r) => r.target === 1).length,
    };
    summary =
      params.saveMode === 'append'
        ? `Добавлено ${merged.addedCount} новых записей (пропущено дублей: ${merged.skippedDuplicates}). Всего в базе: ${nextRows.length} SKU.`
        : `Обновлено ${merged.updatedCount} и добавлено ${merged.addedCount} записей. Всего в базе: ${nextRows.length} SKU.`;
  }

  const nextVersionNum =
    prevState.versions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;

  const newVersion: DatabaseVersionRecord = {
    id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    versionNumber: nextVersionNum,
    label: params.label,
    fileNames: params.fileNames,
    saveMode: params.saveMode,
    createdAt: new Date().toISOString(),
    totalUploadedRows: nextFunnel.totalUploaded,
    processedRowsCount: nextRows.length,
    categoriesCount: new Set(nextRows.map((r) => r.category).filter(Boolean)).size,
    groupsCount: new Set(nextRows.map((r) => r.group).filter(Boolean)).size,
    funnel: nextFunnel,
    rows: nextRows,
    isBuiltin: false,
  };

  return {
    nextState: {
      ...prevState,
      activeVersionId: newVersion.id,
      versions: [newVersion, ...prevState.versions].slice(0, 12),
    },
    summary,
  };
}

export function addSavedAnalysisToRepository(
  prevState: RepositoryState,
  analysis: SavedAnalysisRecord
): RepositoryState {
  return {
    ...prevState,
    savedAnalyses: [analysis, ...prevState.savedAnalyses].slice(0, 50),
  };
}

export function saveExpertAssessmentToRepository(
  prevState: RepositoryState,
  analysisId: string,
  assessment: ExpertAssessmentRecord
): RepositoryState {
  return {
    ...prevState,
    savedAnalyses: prevState.savedAnalyses.map((item) =>
      item.id === analysisId ? { ...item, expertAssessment: assessment } : item
    ),
  };
}

export function upsertExternalSourceInRepository(
  prevState: RepositoryState,
  source: ExternalSourceConfig
): RepositoryState {
  const sanitized = sanitizeExternalSource(source);
  const exists = prevState.externalSources.some((s) => s.id === sanitized.id);
  return {
    ...prevState,
    externalSources: exists
      ? prevState.externalSources.map((s) => (s.id === sanitized.id ? sanitized : s))
      : [sanitized, ...prevState.externalSources],
  };
}

export function mergeFindingsIntoExternalSources(
  prevState: RepositoryState,
  liveResults: ExternalProductRecord[]
): RepositoryState {
  if (!liveResults || liveResults.length === 0) return prevState;

  const bySource = new Map<string, ExternalProductRecord[]>();
  for (const r of liveResults) {
    if (!r.sourceId) continue;
    const list = bySource.get(r.sourceId) || [];
    list.push(r);
    bySource.set(r.sourceId, list);
  }

  if (bySource.size === 0) return prevState;

  const nowIso = new Date().toISOString();
  return {
    ...prevState,
    externalSources: prevState.externalSources.map((src) => {
      const additions = bySource.get(src.id);
      if (!additions || additions.length === 0) return src;
      const mergedRecords = mergeExternalRecords(src.records || [], additions);
      return {
        ...src,
        status: 'connected',
        lastUpdatedAt: nowIso,
        recordsCount: mergedRecords.length,
        processedCount: (src.processedCount ?? 0) + additions.length,
        lastError: null,
        records: mergedRecords,
      };
    }),
  };
}

export function removeExternalSourceFromRepository(
  prevState: RepositoryState,
  sourceId: string
): RepositoryState {
  return {
    ...prevState,
    externalSources: prevState.externalSources.filter((s) => s.id !== sourceId),
  };
}

export function upsertGoogleSheetSourceInRepository(
  prevState: RepositoryState,
  sheet: GoogleSheetSourceConfig
): RepositoryState {
  const existingList = prevState.googleSheets || createDefaultGoogleSheets();
  const exists = existingList.some((g) => g.id === sheet.id);
  return {
    ...prevState,
    googleSheets: exists
      ? existingList.map((g) => (g.id === sheet.id ? sheet : g))
      : [...existingList, sheet],
  };
}

export function removeGoogleSheetSourceFromRepository(
  prevState: RepositoryState,
  sheetId: string
): RepositoryState {
  if (sheetId === TEST_PRODUCTS_SHEET_ID) return prevState;
  return {
    ...prevState,
    googleSheets: (prevState.googleSheets || []).filter((g) => g.id !== sheetId),
  };
}
