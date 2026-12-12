import rawDataset from '../data/launchDataset.json';
import type {
  ComparisonDatasetRecord,
  DatabaseVersionRecord,
  DatasetFunnelStats,
  LaunchDataset,
  RepositoryState,
  SaveMode,
  SavedAnalysisRecord,
  SkuRecord,
} from '../types/launch';

const RAW_BUILTIN = rawDataset as unknown as LaunchDataset;

function normalizeBuiltinRows(): SkuRecord[] {
  return RAW_BUILTIN.rows.map((r) => {
    const estPrice = r.price > 0 ? r.price : 100;
    const quantity = estPrice > 0 ? Math.max(0, Math.round(r.revenue / estPrice)) : 0;
    const q30 = estPrice > 0 ? Math.max(0, Math.round(r.r30 / estPrice)) : 0;
    const q60 = estPrice > 0 ? Math.max(0, Math.round(r.r60 / estPrice)) : 0;
    const costPrice = r.price > 0 ? Math.max(0, r.price * (1 - r.rate)) : null;

    return {
      ...r,
      firstSaleDate: r.date,
      window90Closed: true,
      quantity,
      q30,
      q60,
      costPrice,
    };
  });
}

export function createBuiltinVersion(): DatabaseVersionRecord {
  const rows = normalizeBuiltinRows();
  const categoriesCount = new Set(rows.map((r) => r.category).filter(Boolean)).size;
  const groupsCount = new Set(rows.map((r) => r.group).filter(Boolean)).size;

  const funnel: DatasetFunnelStats = {
    totalUploaded: 10909,
    startedSales: 4032,
    matureClosed: rows.length,
    positiveGrowth: rows.filter((r) => r.target === 1).length,
  };

  return {
    id: 'builtin-v1',
    versionNumber: 1,
    label: 'novelty_launch_2026.xlsx (стартовая база)',
    fileNames: ['novelty_launch_2026.xlsx'],
    saveMode: 'builtin',
    createdAt: '2026-09-01T00:00:00.000Z',
    totalUploadedRows: 10909,
    processedRowsCount: rows.length,
    categoriesCount,
    groupsCount,
    funnel,
    rows,
    isBuiltin: true,
  };
}

export function createInitialRepositoryState(): RepositoryState {
  const builtin = createBuiltinVersion();
  return {
    activeVersionId: builtin.id,
    versions: [builtin],
    comparisonDataset: null,
    savedAnalyses: [],
  };
}

const DB_NAME = 'vkuslab_repository_db';
const DB_VERSION = 1;
const STORE_NAME = 'state_store';
const STATE_KEY = 'repository_state_v2';
const FALLBACK_LS_KEY = 'vkuslab_repository_fallback_v2';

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
    if (stored && Array.isArray(stored.versions) && stored.versions.length > 0) {
      return stored;
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RepositoryState;
      if (parsed && Array.isArray(parsed.versions) && parsed.versions.length > 0) {
        return parsed;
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
    // Fallback to localStorage for tiny datasets
  }

  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(state));
  } catch {
    // Storage full
  }
}

export function getActiveVersion(state: RepositoryState): DatabaseVersionRecord {
  return (
    state.versions.find((v) => v.id === state.activeVersionId) ||
    state.versions[state.versions.length - 1] ||
    createBuiltinVersion()
  );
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

  if (params.saveMode === 'replace') {
    nextRows = params.incomingRows;
    nextFunnel = {
      totalUploaded: params.incomingFunnel.totalUploaded,
      startedSales: params.incomingFunnel.startedSales,
      matureClosed: nextRows.length,
      positiveGrowth: nextRows.filter((r) => r.target === 1).length,
    };
    summary = `База полностью заменена: ${nextRows.length} активных SKU (из ${params.incomingFunnel.totalUploaded} строк).`;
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
      versions: [newVersion, ...prevState.versions].slice(0, 10),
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
