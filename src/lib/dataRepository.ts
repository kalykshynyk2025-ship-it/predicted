import type {
  ComparisonDatasetRecord,
  DatabaseVersionRecord,
  DatasetFunnelStats,
  ExpertAssessmentRecord,
  ExternalProductRecord,
  ExternalSourceConfig,
  RepositoryState,
  SaveMode,
  SavedAnalysisRecord,
  SkuRecord,
} from '../types/launch';

export function createInitialRepositoryState(): RepositoryState {
  return {
    activeVersionId: '',
    versions: [],
    comparisonDataset: null,
    externalSources: [],
    savedAnalyses: [],
  };
}

const DB_NAME = 'vkuslab_repository_db';
const DB_VERSION = 1;
const STORE_NAME = 'state_store';
const STATE_KEY = 'repository_state_v2';
const FALLBACK_LS_KEY = 'vkuslab_repository_fallback_v2';

function sanitizeLoadedState(raw: Partial<RepositoryState>): RepositoryState {
  // Audit rule: remove legacy builtin demo data (builtin-v1), preserve all real user uploads,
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

  return {
    activeVersionId: validActiveId,
    versions: realVersions,
    comparisonDataset: raw.comparisonDataset || null,
    externalSources: Array.isArray(raw.externalSources) ? raw.externalSources : [],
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
      const key = `${src.id}|${r.name.toLowerCase()}|${r.sourceUrl}`;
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
  const exists = prevState.externalSources.some((s) => s.id === source.id);
  return {
    ...prevState,
    externalSources: exists
      ? prevState.externalSources.map((s) => (s.id === source.id ? source : s))
      : [source, ...prevState.externalSources],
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
