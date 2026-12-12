import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  GitMerge,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatInt, formatRubles } from '../lib/analyticsEngine';
import { mergeExternalRecords } from '../lib/dataRepository';
import {
  EXTERNAL_SOURCE_PRESETS,
  GOOGLE_CUSTOM_SEARCH_ENDPOINT,
  fetchServerCapabilities,
  syncExternalSourceRecords,
  testExternalSourceConnection,
  type ServerCapabilities,
} from '../lib/externalSources';
import {
  SCHEMA_FIELD_META,
  computeSheetAudit,
  downloadSampleTemplate,
  extractGoogleSheetInfo,
  fetchGoogleSheetEntry,
  normalizeSheetToRecords,
  parseMultipleSpreadsheetFiles,
  type ColumnMapping,
  type ParsedWorkbookEntry,
} from '../lib/tableParser';
import { computeUnitPrices } from '../lib/units';
import type {
  DatabaseVersionRecord,
  DatasetFunnelStats,
  ExternalSourceConfig,
  ExternalSourceStatus,
  ExternalSourceType,
  GoogleSheetAccessStatus,
  GoogleSheetSourceConfig,
  InferredColumnType,
  SaveMode,
  SkuRecord,
} from '../types/launch';

interface DataImportViewProps {
  activeVersion: DatabaseVersionRecord | null;
  versions: DatabaseVersionRecord[];
  comparisonLabel: string | null;
  comparisonCount: number | null;
  externalSources: ExternalSourceConfig[];
  googleSheets: GoogleSheetSourceConfig[];
  openAddGoogleSheetSignal?: number;
  onCommitDataset: (params: {
    saveMode: SaveMode;
    label: string;
    fileNames: string[];
    incomingRows: SkuRecord[];
    incomingFunnel: DatasetFunnelStats;
  }) => string;
  onSwitchVersion: (versionId: string) => void;
  onClearAllInternalData: () => void;
  onUpsertExternalSource: (source: ExternalSourceConfig) => void;
  onRemoveExternalSource: (sourceId: string) => void;
  onUpsertGoogleSheet: (sheet: GoogleSheetSourceConfig) => void;
  onRemoveGoogleSheet: (sheetId: string) => void;
}

const TYPE_LABELS: Record<InferredColumnType, string> = {
  number: 'Число',
  date: 'Дата',
  boolean: 'Логический',
  string: 'Текст',
  empty: 'Пусто',
};

const EXT_TYPE_LABELS: Record<ExternalSourceType, string> = {
  openfoodfacts: 'Open Food Facts API',
  perekrestok: 'Перекрёсток (www.perekrestok.ru)',
  html_catalog: 'Страница магазина / производителя (HTML JSON-LD)',
  json_feed: 'Открытый JSON API / каталог',
  csv_feed: 'Внешний CSV / прайс-лист',
  search_api: 'Веб-поиск (Google Custom Search API)',
};

const EXT_STATUS_META: Record<ExternalSourceStatus, { label: string; cls: string; isError: boolean }> = {
  connected: { label: 'Подключён', cls: 'bg-[#ECFDF5] text-[#14533D]', isError: false },
  available: { label: 'Доступен', cls: 'bg-[#ECFDF5] text-[#14533D]', isError: false },
  no_results: { label: 'Нет результатов', cls: 'bg-amber-100 text-amber-900', isError: false },
  setup_required: { label: 'Требуется настройка', cls: 'bg-amber-100 text-amber-900', isError: true },
  rate_limited: { label: 'Ограничение запросов', cls: 'bg-amber-100 text-amber-900', isError: true },
  auth_error: { label: 'Ошибка авторизации', cls: 'bg-red-100 text-red-800', isError: true },
  connection_error: { label: 'Ошибка соединения', cls: 'bg-red-100 text-red-800', isError: true },
  format_error: { label: 'Ошибка формата', cls: 'bg-red-100 text-red-800', isError: true },
  idle: { label: 'Не проверен', cls: 'bg-gray-200 text-gray-700', isError: false },
};

const GSHEET_STATUS_META: Record<GoogleSheetAccessStatus, { label: string; cls: string; isError: boolean }> = {
  ready: { label: 'Готова к импорту', cls: 'bg-[#ECFDF5] text-[#14533D]', isError: false },
  imported: { label: 'Импортирована', cls: 'bg-[#14533D] text-white', isError: false },
  idle: { label: 'Не проверялась', cls: 'bg-gray-200 text-gray-700', isError: false },
  auth_error: { label: 'Ошибка доступа', cls: 'bg-red-100 text-red-800', isError: true },
  connection_error: { label: 'Ошибка соединения', cls: 'bg-red-100 text-red-800', isError: true },
  format_error: { label: 'Ошибка формата', cls: 'bg-red-100 text-red-800', isError: true },
};

export function DataImportView({
  activeVersion,
  versions,
  comparisonLabel,
  comparisonCount,
  externalSources,
  googleSheets,
  openAddGoogleSheetSignal,
  onCommitDataset,
  onSwitchVersion,
  onClearAllInternalData,
  onUpsertExternalSource,
  onRemoveExternalSource,
  onUpsertGoogleSheet,
  onRemoveGoogleSheet,
}: DataImportViewProps) {
  const [selectedGoogleSheetId, setSelectedGoogleSheetId] = useState<string>(
    () => googleSheets[0]?.id || ''
  );
  const [showAddGoogleSheetForm, setShowAddGoogleSheetForm] = useState(false);
  const [gsheetName, setGsheetName] = useState('');
  const [gsheetUrl, setGsheetUrl] = useState('');
  const [importingSheetId, setImportingSheetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [entries, setEntries] = useState<ParsedWorkbookEntry[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [confirmedLowConfidence, setConfirmedLowConfidence] = useState(false);

  // External source builder state
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [extName, setExtName] = useState('');
  const [extType, setExtType] = useState<ExternalSourceType>('openfoodfacts');
  const [extUrl, setExtUrl] = useState('https://ru.openfoodfacts.org');
  const [extQuery, setExtQuery] = useState('мармелад');
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [extNotice, setExtNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!googleSheets.some((g) => g.id === selectedGoogleSheetId) && googleSheets[0]) {
      setSelectedGoogleSheetId(googleSheets[0].id);
    }
  }, [googleSheets, selectedGoogleSheetId]);

  useEffect(() => {
    if (openAddGoogleSheetSignal && openAddGoogleSheetSignal > 0) {
      setShowAddGoogleSheetForm(true);
      const el = document.getElementById('google-sheets-panel');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [openAddGoogleSheetSignal]);

  useEffect(() => {
    void fetchServerCapabilities().then((caps) => {
      if (caps) setCapabilities(caps);
    });
  }, []);

  const activeEntry = useMemo(
    () => entries.find((e) => e.id === activeEntryId) || entries[0] || null,
    [entries, activeEntryId]
  );

  const activeSheet = useMemo(() => {
    if (!activeEntry) return null;
    return (
      activeEntry.sheets.find((s) => s.sheetName === activeEntry.selectedSheetName) ||
      activeEntry.sheets[0] ||
      null
    );
  }, [activeEntry]);

  const liveAudit = useMemo(() => {
    if (!activeSheet) return null;
    return computeSheetAudit(
      activeSheet.audit.headerRowIndex,
      activeSheet.headers,
      activeSheet.rows,
      activeSheet.schema,
      mapping,
      activeSheet.confidence
    );
  }, [activeSheet, mapping]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setConfirmedLowConfidence(false);
    try {
      const parsedEntries = await parseMultipleSpreadsheetFiles(Array.from(fileList));
      setEntries((prev) => [...prev, ...parsedEntries]);
      const first = parsedEntries[0];
      setActiveEntryId(first.id);
      setMapping(first.sheets[0].detectedMapping);
      setStatusMsg(
        `Считано файлов: ${parsedEntries.length}. Проверьте структуру, единицы измерения и сопоставление перед сохранением.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось прочитать выбранные файлы.');
    } finally {
      setLoading(false);
    }
  };

  const handleImportGoogleSheetSource = async (targetSheet: GoogleSheetSourceConfig) => {
    setLoading(true);
    setImportingSheetId(targetSheet.id);
    setError(null);
    setStatusMsg(null);
    setConfirmedLowConfidence(false);

    try {
      const entry = await fetchGoogleSheetEntry(targetSheet.url, targetSheet.name);
      setEntries((prev) => {
        const filtered = prev.filter((item) => item.fileName !== targetSheet.name);
        return [entry, ...filtered];
      });
      setActiveEntryId(entry.id);
      const firstSheet = entry.sheets[0];
      setMapping(firstSheet.detectedMapping);

      const sheetNames = entry.sheets.map((s) => s.sheetName);

      if (
        firstSheet.detectedMapping.name &&
        firstSheet.audit.lowConfidenceFields.length === 0
      ) {
        const { records, funnel } = normalizeSheetToRecords(
          firstSheet.rows,
          firstSheet.detectedMapping,
          targetSheet.name
        );

        if (records.length > 0) {
          onCommitDataset({
            saveMode: 'replace',
            label: targetSheet.name,
            fileNames: [targetSheet.name],
            incomingRows: records,
            incomingFunnel: funnel,
          });

          const nowIso = new Date().toISOString();
          onUpsertGoogleSheet({
            ...targetSheet,
            status: 'imported',
            lastImportedAt: nowIso,
            sheetNames,
            recordsCount: records.length,
            statusMessage: `Импортировано ${formatInt(records.length)} SKU (из ${formatInt(
              funnel.totalUploaded
            )} строк), листы: ${sheetNames.join(', ')}.`,
          });

          setStatusMsg(
            `Google Таблица «${targetSheet.name}» импортирована (листы: ${sheetNames.join(
              ', '
            )}): ${formatInt(records.length)} SKU из ${formatInt(
              funnel.totalUploaded
            )} строк. Данные уже активны в категориях, графиках, аналогах и анализе новинок.`
          );
          return;
        }
      }

      onUpsertGoogleSheet({
        ...targetSheet,
        status: 'ready',
        sheetNames,
        statusMessage: `Таблица прочитана (листы: ${sheetNames.join(
          ', '
        )}). Проверьте сопоставление столбцов ниже и сохраните базу.`,
      });
      setStatusMsg(
        `Google Таблица «${targetSheet.name}» прочитана (листы: ${sheetNames.join(
          ', '
        )}). Проверьте сопоставление столбцов ниже и выберите режим сохранения.`
      );
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Ошибка доступа к Google Таблице. Проверьте настройки доступа или авторизацию Google.';
      const lower = errMsg.toLowerCase();
      const status: GoogleSheetAccessStatus =
        lower.includes('доступ') || lower.includes('закрыт') || lower.includes('авторизац')
          ? 'auth_error'
          : lower.includes('формат') || lower.includes('ссылк')
          ? 'format_error'
          : 'connection_error';

      onUpsertGoogleSheet({
        ...targetSheet,
        status,
        statusMessage: errMsg,
      });
      setError(errMsg);
    } finally {
      setLoading(false);
      setImportingSheetId(null);
    }
  };

  const handleConnectGoogleSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const info = extractGoogleSheetInfo(gsheetUrl);
    if (!info) {
      setError('Некорректная ссылка. Нужна ссылка вида https://docs.google.com/spreadsheets/d/...');
      return;
    }

    const cleanName = gsheetName.trim() || `Google Таблица (${info.id.slice(0, 8)}…)`;
    const newSource: GoogleSheetSourceConfig = {
      id: `gsheet-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      url: info.cleanUrl,
      isPreset: false,
      status: 'idle',
      statusMessage: 'Подключена. Идёт чтение данных...',
      lastImportedAt: null,
    };

    onUpsertGoogleSheet(newSource);
    setSelectedGoogleSheetId(newSource.id);
    setGsheetName('');
    setGsheetUrl('');
    setShowAddGoogleSheetForm(false);

    await handleImportGoogleSheetSource(newSource);
  };

  const handleSheetChange = (entryId: string, sheetName: string) => {
    setEntries((prev) =>
      prev.map((ent) => (ent.id === entryId ? { ...ent, selectedSheetName: sheetName } : ent))
    );
    const targetEntry = entries.find((e) => e.id === entryId);
    const nextSheet = targetEntry?.sheets.find((s) => s.sheetName === sheetName);
    if (nextSheet) {
      setMapping(nextSheet.detectedMapping);
      setConfirmedLowConfidence(false);
    }
  };

  const handleRemoveEntry = (entryId: string) => {
    setEntries((prev) => {
      const next = prev.filter((e) => e.id !== entryId);
      if (activeEntryId === entryId) {
        const fallback = next[0] || null;
        setActiveEntryId(fallback?.id || null);
        if (fallback) {
          const sh = fallback.sheets.find((s) => s.sheetName === fallback.selectedSheetName) || fallback.sheets[0];
          if (sh) setMapping(sh.detectedMapping);
        }
      }
      return next;
    });
  };

  const handleCommit = (saveMode: SaveMode) => {
    if (entries.length === 0) return;

    if (liveAudit && liveAudit.lowConfidenceFields.length > 0 && !confirmedLowConfidence) {
      setError(
        'Обнаружены столбцы с низкой уверенностью сопоставления. Проверьте их вручную и отметьте подтверждение перед сохранением.'
      );
      return;
    }

    const allRows: SkuRecord[] = [];
    const combinedFunnel: DatasetFunnelStats = {
      totalUploaded: 0,
      startedSales: 0,
      matureClosed: 0,
      positiveGrowth: 0,
    };

    for (const entry of entries) {
      const sheet = entry.sheets.find((s) => s.sheetName === entry.selectedSheetName) || entry.sheets[0];
      if (!sheet) continue;
      const effectiveMap = entry.id === activeEntry?.id ? mapping : sheet.detectedMapping;
      const { records, funnel } = normalizeSheetToRecords(sheet.rows, effectiveMap, entry.fileName);
      allRows.push(...records);
      combinedFunnel.totalUploaded += funnel.totalUploaded;
      combinedFunnel.startedSales += funnel.startedSales;
    }

    if (allRows.length === 0) {
      setError('Не удалось извлечь ни одной товарной строки. Проверьте сопоставление поля «Название товара».');
      return;
    }

    const fileNames = entries.map((e) => e.fileName);
    const label = fileNames.length === 1 ? fileNames[0] : `Пакет (${fileNames.length} файлов)`;

    const msg = onCommitDataset({
      saveMode,
      label,
      fileNames,
      incomingRows: allRows,
      incomingFunnel: combinedFunnel,
    });

    setError(null);
    setStatusMsg(msg);
  };

  const handleExtTypeChange = (nextType: ExternalSourceType) => {
    setExtType(nextType);
    if (nextType === 'search_api') {
      setExtUrl(GOOGLE_CUSTOM_SEARCH_ENDPOINT);
    } else if (nextType === 'perekrestok') {
      setExtUrl('https://www.perekrestok.ru/');
    } else if (nextType === 'openfoodfacts') {
      setExtUrl('https://ru.openfoodfacts.org');
      if (!extQuery) setExtQuery('мармелад');
    } else if (
      extUrl === GOOGLE_CUSTOM_SEARCH_ENDPOINT ||
      extUrl === 'https://www.perekrestok.ru/' ||
      extUrl === 'https://ru.openfoodfacts.org'
    ) {
      setExtUrl('');
    }
  };

  const handleAddExternalSource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extName.trim()) return;
    const effectiveUrl =
      extType === 'search_api'
        ? GOOGLE_CUSTOM_SEARCH_ENDPOINT
        : extType === 'perekrestok' && !extUrl.trim()
        ? 'https://www.perekrestok.ru/'
        : extUrl.trim();

    if (extType !== 'search_api' && !effectiveUrl) {
      setExtNotice('Укажите URL или API-адрес внешнего источника.');
      return;
    }

    const newSource: ExternalSourceConfig = {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: extName.trim(),
      type: extType,
      url: effectiveUrl,
      query: extQuery.trim(),
      enabled: true,
      status: 'idle',
      statusMessage: 'Соединение ещё не проверялось. Нажмите «Проверить соединение» или «Обновить данные».',
      lastUpdatedAt: null,
      recordsCount: 0,
      processedCount: 0,
      errorCount: 0,
      lastError: null,
      records: [],
    };
    onUpsertExternalSource(newSource);
    setExtName('');
    setExtNotice(`Источник «${newSource.name}» добавлен. Запустите проверку соединения или загрузку данных.`);
  };

  const handleAddPresetAndConnect = async (preset: (typeof EXTERNAL_SOURCE_PRESETS)[number]) => {
    const newSource: ExternalSourceConfig = {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: preset.name,
      type: preset.type,
      url: preset.url,
      query: preset.query,
      enabled: true,
      status: 'idle',
      statusMessage: 'Добавлен. Выполняется подключение...',
      lastUpdatedAt: null,
      recordsCount: 0,
      processedCount: 0,
      errorCount: 0,
      lastError: null,
      records: [],
    };
    onUpsertExternalSource(newSource);
    setBusySourceId(newSource.id);
    try {
      const syncRes = await syncExternalSourceRecords(newSource);
      if (syncRes.ok) {
        onUpsertExternalSource({
          ...newSource,
          status: syncRes.statusCode,
          statusMessage: syncRes.message,
          lastUpdatedAt: syncRes.fetchedAt,
          recordsCount: syncRes.items.length,
          processedCount: syncRes.processedCount,
          errorCount: syncRes.errorCount,
          lastError: null,
          records: syncRes.items,
        });
      } else {
        onUpsertExternalSource({
          ...newSource,
          status: syncRes.statusCode,
          statusMessage: syncRes.message,
          processedCount: syncRes.processedCount,
          errorCount: Math.max(1, syncRes.errorCount),
          lastError: syncRes.message,
        });
      }
    } finally {
      setBusySourceId(null);
    }
  };

  const handleTestSource = async (src: ExternalSourceConfig) => {
    setBusySourceId(src.id);
    setExtNotice(null);
    try {
      const result = await testExternalSourceConnection(src);
      if (result.ok) {
        onUpsertExternalSource({
          ...src,
          status: src.records.length > 0 ? 'connected' : result.statusCode,
          statusMessage: result.message,
          lastError: null,
        });
      } else {
        // Non-destructive: preserve previously downloaded records and lastUpdatedAt
        onUpsertExternalSource({
          ...src,
          status: result.statusCode,
          statusMessage: result.message,
          errorCount: (src.errorCount ?? 0) + Math.max(1, result.errorCount),
          lastError: result.message,
        });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Ошибка проверки соединения';
      onUpsertExternalSource({
        ...src,
        status: 'connection_error',
        statusMessage: errMsg,
        errorCount: (src.errorCount ?? 0) + 1,
        lastError: errMsg,
      });
    } finally {
      setBusySourceId(null);
    }
  };

  const handleSyncSource = async (src: ExternalSourceConfig) => {
    setBusySourceId(src.id);
    setExtNotice(null);
    try {
      const result = await syncExternalSourceRecords(src);
      if (result.ok) {
        const mergedRecords = mergeExternalRecords(src.records || [], result.items);
        onUpsertExternalSource({
          ...src,
          status: result.items.length > 0 ? 'connected' : src.records.length > 0 ? 'no_results' : result.statusCode,
          statusMessage: result.message,
          lastUpdatedAt: result.fetchedAt,
          recordsCount: mergedRecords.length,
          processedCount: (src.processedCount ?? 0) + result.processedCount,
          errorCount: (src.errorCount ?? 0) + result.errorCount,
          lastError: null,
          records: mergedRecords,
        });
      } else {
        // Non-destructive: preserve previously saved records when sync fails!
        onUpsertExternalSource({
          ...src,
          status: result.statusCode,
          statusMessage: result.message,
          errorCount: (src.errorCount ?? 0) + Math.max(1, result.errorCount),
          lastError: result.message,
        });
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Ошибка получения данных из внешнего источника';
      onUpsertExternalSource({
        ...src,
        status: 'connection_error',
        statusMessage: errMsg,
        errorCount: (src.errorCount ?? 0) + 1,
        lastError: errMsg,
      });
    } finally {
      setBusySourceId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Active Internal Database Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 bg-white px-5 py-4">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#14533D]" />
          <div>
            <div className="text-xs font-medium text-gray-500">
              {activeVersion
                ? `Активная внутренняя база: v${activeVersion.versionNumber}`
                : 'Внутренняя база данных не подключена'}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
              <span>{activeVersion ? activeVersion.label : 'Нет загруженных таблиц (демо-данные удалены)'}</span>
              {activeVersion && (
                <span className="font-mono text-xs font-normal text-gray-500 tabular-nums">
                  · {formatInt(activeVersion.rows.length)} SKU · {activeVersion.categoriesCount} категорий ·{' '}
                  {new Date(activeVersion.createdAt).toLocaleString('ru-RU')}
                </span>
              )}
            </div>
            {comparisonLabel && comparisonCount !== null && (
              <div className="mt-1 font-mono text-[11px] text-[#14533D]">
                Набор для сравнения: {comparisonLabel} ({formatInt(comparisonCount)} SKU)
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadSampleTemplate('historical')}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-[#FAF8F3]"
          >
            <Download className="h-3.5 w-3.5" />
            Шаблон истории (.xlsx)
          </button>
          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearAllInternalData();
                setStatusMsg('Внутренняя база очищена.');
              }}
              className="inline-flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Очистить внутреннюю БД
            </button>
          )}
        </div>
      </div>

      {/* Upload Excel/CSV & Google Sheets */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <Upload className="h-4 w-4 text-[#14533D]" />
            Загрузка Excel (.xlsx, .xls) и CSV
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Автоопределение структуры, листов, типов, весов и единиц измерения (г, мл, шт, кг, л).
          </p>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              void handleFilesSelected(e.dataTransfer.files);
            }}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded border border-dashed px-4 py-8 text-center transition-colors ${
              isDragOver
                ? 'border-[#14533D] bg-emerald-50/50'
                : 'border-gray-300 bg-[#FAF8F3]/60 hover:border-[#14533D] hover:bg-emerald-50/30'
            }`}
          >
            <FileSpreadsheet className="h-7 w-7 text-[#14533D]" />
            <span className="mt-2 text-xs font-semibold text-gray-800">
              {loading ? 'Анализируем структуру таблиц...' : 'Перетащите файлы сюда или нажмите для выбора'}
            </span>
            <span className="mt-1 text-[11px] text-gray-500">
              Поддержка нескольких файлов и листов: .xlsx, .xls, .csv, .tsv
            </span>
            <input
              type="file"
              multiple
              accept=".xlsx,.xls,.csv,.tsv"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div id="google-sheets-panel" className="border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-base font-semibold text-gray-900">
                <Link2 className="h-4 w-4 text-[#14533D]" />
                Подключение Google Таблиц (Google Sheets)
              </div>
              <p className="mt-1 text-xs text-gray-500">
                Выберите таблицу из списка доступных источников или подключите новую по ссылке.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddGoogleSheetForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Подключить Google Таблицу
            </button>
          </div>

          {showAddGoogleSheetForm && (
            <form
              onSubmit={handleConnectGoogleSheet}
              className="mt-3 space-y-2.5 border border-gray-200 bg-[#FAF8F3]/70 p-3"
            >
              <div className="text-xs font-semibold text-gray-800">Новая Google Таблица</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={gsheetName}
                  onChange={(e) => setGsheetName(e.target.value)}
                  placeholder="Название (напр. Ассортимент ноябрь)"
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
                />
                <input
                  id="db-gsheet"
                  type="url"
                  required
                  value={gsheetUrl}
                  onChange={(e) => setGsheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={loading || !gsheetUrl.trim()}
                  className="inline-flex items-center gap-1.5 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#104231] disabled:opacity-50"
                >
                  {loading ? 'Загружаем...' : 'Добавить и импортировать'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddGoogleSheetForm(false)}
                  className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  Отмена
                </button>
              </div>
            </form>
          )}

          {/* Available Google Sheets list */}
          <div className="mt-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              Доступные источники Google Таблиц ({googleSheets.length})
            </div>
            <div className="space-y-2">
              {googleSheets.map((gs) => {
                const isSelected = gs.id === selectedGoogleSheetId;
                const isBusy = importingSheetId === gs.id;
                const meta = GSHEET_STATUS_META[gs.status] || GSHEET_STATUS_META.idle;
                return (
                  <div
                    key={gs.id}
                    onClick={() => setSelectedGoogleSheetId(gs.id)}
                    className={`cursor-pointer border p-3 text-xs transition-colors ${
                      isSelected
                        ? 'border-[#14533D] bg-[#ECFDF5]/60'
                        : 'border-gray-200 bg-[#FAF8F3]/50 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <input
                          type="radio"
                          name="selected-google-sheet"
                          checked={isSelected}
                          onChange={() => setSelectedGoogleSheetId(gs.id)}
                          className="mt-0.5 accent-[#14533D]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-gray-900">{gs.name}</span>
                            <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${meta.cls}`}>
                              {meta.label}
                            </span>
                            {gs.sheetNames && gs.sheetNames.length > 0 && (
                              <span className="font-mono text-[10px] text-gray-600">
                                Листы: {gs.sheetNames.join(', ')}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-gray-500">
                            {gs.url}
                          </div>
                          <div
                            className={`mt-1 text-[11px] ${
                              meta.isError ? 'font-medium text-red-700' : 'text-gray-600'
                            }`}
                          >
                            {isBusy ? 'Чтение листов и столбцов Google Таблицы...' : gs.statusMessage}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <a
                          href={gs.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded border border-gray-200 bg-white p-1 text-gray-500 hover:text-[#14533D]"
                          title="Открыть таблицу в Google Sheets"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        {!gs.isPreset && (
                          <button
                            type="button"
                            onClick={() => onRemoveGoogleSheet(gs.id)}
                            className="rounded border border-gray-200 bg-white p-1 text-gray-400 hover:text-red-700"
                            title="Удалить из списка"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
            <span className="text-[11px] text-gray-500">
              {selectedGoogleSheetId
                ? `Выбрано: «${googleSheets.find((g) => g.id === selectedGoogleSheetId)?.name || ''}»`
                : 'Выберите таблицу из списка'}
            </span>
            <button
              type="button"
              disabled={loading || !selectedGoogleSheetId}
              onClick={() => {
                const target = googleSheets.find((g) => g.id === selectedGoogleSheetId);
                if (target) void handleImportGoogleSheetSource(target);
              }}
              className="inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${importingSheetId ? 'animate-spin' : ''}`} />
              {importingSheetId ? 'Импортируем...' : 'Импортировать'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-start gap-2 border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14533D]" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Mapping & Audit Staging */}
      {entries.length > 0 && activeEntry && activeSheet && liveAudit && (
        <div className="space-y-5 border border-gray-200 bg-white p-5">
          <div className="border-b border-gray-200 pb-4">
            <h2 className="text-base font-semibold text-gray-900">
              Проверка качества таблицы, сопоставление и сохранение ({entries.length} файл.)
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Файл: <span className="font-semibold text-gray-800">{activeEntry.fileName}</span> · Листов:{' '}
              {activeEntry.sheets.length} · Заголовок найден в строке #{liveAudit.headerRowIndex + 1}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {entries.map((ent) => {
              const selected = ent.id === activeEntry.id;
              const curSheet = ent.sheets.find((s) => s.sheetName === ent.selectedSheetName) || ent.sheets[0];
              return (
                <div
                  key={ent.id}
                  onClick={() => {
                    setActiveEntryId(ent.id);
                    if (curSheet) setMapping(curSheet.detectedMapping);
                    setConfirmedLowConfidence(false);
                  }}
                  className={`cursor-pointer border p-3 ${
                    selected ? 'border-[#14533D] bg-emerald-50/40' : 'border-gray-200 bg-[#FAF8F3]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-gray-900">{ent.fileName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-gray-500 tabular-nums">
                        Листов: {ent.sheets.length} · Строк: {formatInt(curSheet?.rows.length || 0)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveEntry(ent.id);
                      }}
                      className="p-1 text-gray-400 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {ent.sheets.length > 1 && (
                    <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                      <label className="block text-[10px] font-medium text-gray-500">Лист Excel:</label>
                      <select
                        value={ent.selectedSheetName}
                        onChange={(e) => handleSheetChange(ent.id, e.target.value)}
                        className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                      >
                        {ent.sheets.map((sh) => (
                          <option key={sh.sheetName} value={sh.sheetName}>
                            {sh.sheetName} ({formatInt(sh.rows.length)} стр.)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Строк / столбцов</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-gray-900 tabular-nums">
                {formatInt(liveAudit.rowCount)} / {liveAudit.colCount}
              </div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Распознано полей</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[#14533D] tabular-nums">
                {liveAudit.recognizedFieldsCount}
              </div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Нераспознано</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-gray-900 tabular-nums">
                {liveAudit.unrecognizedFields.length}
              </div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Пустых ячеек</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-gray-900 tabular-nums">
                {formatInt(liveAudit.emptyCellsCount)}
              </div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Дубликаты ({liveAudit.duplicateRuleLabel})</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-amber-800 tabular-nums">
                {formatInt(liveAudit.duplicateCount)}
              </div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3]/70 p-3">
              <div className="text-[11px] text-gray-500">Ошибки форматов</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                {formatInt(liveAudit.formatErrorsCount)}
              </div>
            </div>
          </div>

          {liveAudit.lowConfidenceFields.length > 0 && (
            <div className="border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="font-semibold">
                Низкая уверенность сопоставления ({liveAudit.lowConfidenceFields.length}):
              </div>
              <ul className="mt-1 list-disc pl-5">
                {liveAudit.lowConfidenceFields.map((item) => (
                  <li key={item.key}>
                    Поле «{item.column}» → {item.key}: {item.reason}
                  </li>
                ))}
              </ul>
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={confirmedLowConfidence}
                  onChange={(e) => setConfirmedLowConfidence(e.target.checked)}
                  className="accent-[#14533D]"
                />
                Я проверил(а) сопоставление и подтверждаю импорт
              </label>
            </div>
          )}

          <div className="border-t border-gray-200 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600">
              Сопоставление столбцов
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {SCHEMA_FIELD_META.map((field) => (
                <div key={field.key} className="border border-gray-200 bg-[#FAF8F3]/40 p-2">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-gray-700">
                    <span className="truncate">{field.label}</span>
                  </div>
                  <select
                    value={mapping[field.key] || ''}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value || undefined,
                      }))
                    }
                    className="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    <option value="">— не сопоставлено —</option>
                    {activeSheet.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border-t border-gray-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-gray-700">
              Предварительный просмотр данных (первые 6 строк)
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                  {activeSheet.schema.slice(0, 10).map((col) => (
                    <th key={col.name} className="whitespace-nowrap py-2 pr-4">
                      <div className="font-semibold text-gray-800">{col.name}</div>
                      <div className="font-mono text-[10px] text-[#14533D]">
                        {TYPE_LABELS[col.type]} · пустых {col.emptyCount}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {activeSheet.rows.slice(0, 6).map((row, idx) => (
                  <tr key={idx}>
                    {activeSheet.schema.slice(0, 10).map((col) => (
                      <td key={col.name} className="max-w-[180px] truncate py-2 pr-4 text-gray-700">
                        {String(row[col.name] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-gray-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-gray-800">
              Выберите режим сохранения в единую базу данных ВкусЛаб:
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleCommit('replace')}
                className="rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231]"
              >
                1. Полностью заменить базу
              </button>
              <button
                type="button"
                onClick={() => handleCommit('append')}
                className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-white px-4 py-2 text-xs font-semibold text-[#14533D] hover:bg-emerald-50"
              >
                2. Добавить новые записи
              </button>
              <button
                type="button"
                onClick={() => handleCommit('update')}
                className="inline-flex items-center gap-1.5 rounded border border-gray-800 bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
              >
                <GitMerge className="h-3.5 w-3.5" />
                3. Обновить существующие записи
              </button>
              <button
                type="button"
                onClick={() => handleCommit('comparison')}
                className="rounded border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-800 hover:bg-[#FAF8F3]"
              >
                4. Загрузить отдельный набор для сравнения
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXTERNAL DATA SOURCES SECTION */}
      <div className="border border-emerald-900/20 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold text-gray-900">
              <Globe className="h-4 w-4 text-[#14533D]" />
              Внешние источники данных (реальные открытые базы, каталоги и API)
            </div>
            <p className="mt-1 text-xs text-gray-600">
              Подключение к открытым продуктовым базам, страницам производителей/магазинов (JSON-LD) и внешним API.
              Если источник недоступен, отображается реальная ошибка — выдуманные записи не подставляются.
            </p>
          </div>
          {capabilities && (
            <div className="font-mono text-[11px] text-gray-600">
              Веб-поиск Google API:{' '}
              <span className={capabilities.googleCustomSearchConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                {capabilities.googleCustomSearchConfigured ? 'настроен на сервере' : 'ключи не заданы'}
              </span>
            </div>
          )}
        </div>

        {/* Quick presets */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleAddPresetAndConnect(EXTERNAL_SOURCE_PRESETS[0])}
            className="inline-flex items-center gap-1.5 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#104231]"
          >
            <Plus className="h-3.5 w-3.5" />
            Подключить Open Food Facts (без ключа)
          </button>
          <button
            type="button"
            onClick={() => void handleAddPresetAndConnect(EXTERNAL_SOURCE_PRESETS[1])}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-[#FAF8F3]"
          >
            + Перекрёсток (perekrestok.ru)
          </button>
          <button
            type="button"
            onClick={() => void handleAddPresetAndConnect(EXTERNAL_SOURCE_PRESETS[2])}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-[#FAF8F3]"
          >
            + Google Custom Search API
          </button>
          <button
            type="button"
            onClick={() => {
              setExtName('Каталог магазина / производителя');
              setExtType('html_catalog');
              setExtUrl('');
              setExtQuery('');
            }}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-[#FAF8F3]"
          >
            + Сайт магазина / производителя
          </button>
          <button
            type="button"
            onClick={() => {
              setExtName('Внешний JSON/CSV прайс');
              setExtType('json_feed');
              setExtUrl('');
              setExtQuery('');
            }}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-[#FAF8F3]"
          >
            + JSON / CSV фид
          </button>
        </div>

        {/* Manual external source form */}
        <form
          onSubmit={handleAddExternalSource}
          className="mt-4 grid grid-cols-1 gap-2.5 border border-gray-200 bg-[#FAF8F3]/60 p-3.5 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.1fr_1.4fr_1fr_auto]"
        >
          <input
            type="text"
            required
            value={extName}
            onChange={(e) => setExtName(e.target.value)}
            placeholder="Название источника"
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          />
          <select
            value={extType}
            onChange={(e) => handleExtTypeChange(e.target.value as ExternalSourceType)}
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            {(Object.keys(EXT_TYPE_LABELS) as ExternalSourceType[]).map((t) => (
              <option key={t} value={t}>
                {EXT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <input
            type="url"
            required={extType !== 'search_api'}
            readOnly={extType === 'search_api'}
            value={extType === 'search_api' ? GOOGLE_CUSTOM_SEARCH_ENDPOINT : extUrl}
            onChange={(e) => setExtUrl(e.target.value)}
            placeholder="https://... (адрес каталога или API)"
            className={`rounded border border-gray-300 px-2.5 py-1.5 text-xs ${
              extType === 'search_api' ? 'bg-gray-100 text-gray-600' : 'bg-white text-gray-900'
            }`}
          />
          <input
            type="text"
            value={extQuery}
            onChange={(e) => setExtQuery(e.target.value)}
            placeholder="Поисковый запрос (напр. мармелад)"
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          />
          <button
            type="submit"
            className="rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100"
          >
            Добавить источник
          </button>
        </form>

        {extNotice && (
          <div className="mt-3 border border-emerald-200 bg-[#ECFDF5] px-3 py-2 text-xs text-[#14533D]">
            {extNotice}
          </div>
        )}

        {/* Connected external sources list */}
        <div className="mt-4 space-y-3">
          {externalSources.length === 0 ? (
            <div className="border border-dashed border-gray-300 bg-[#FAF8F3] p-6 text-center text-xs text-gray-500">
              Внешние источники пока не подключены. Нажмите «Подключить Open Food Facts» или добавьте адрес открытого
              каталога выше.
            </div>
          ) : (
            externalSources.map((src) => {
              const isBusy = busySourceId === src.id;
              const statusMeta = EXT_STATUS_META[src.status] || EXT_STATUS_META.idle;
              return (
                <div key={src.id} className="border border-gray-200 bg-[#FAF8F3]/40 p-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900">{src.name}</span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${statusMeta.cls}`}
                        >
                          {statusMeta.label}
                        </span>
                        <span className="text-[11px] text-gray-500">{EXT_TYPE_LABELS[src.type]}</span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-gray-600">
                        Адрес: {src.url || 'Серверный API'} {src.query ? `· Запрос: «${src.query}»` : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-gray-600 tabular-nums">
                        <span>
                          Обновлено:{' '}
                          {src.lastUpdatedAt ? new Date(src.lastUpdatedAt).toLocaleString('ru-RU') : 'ещё не загружалось'}
                        </span>
                        <span className="font-mono font-semibold text-gray-900">
                          Записей получено: {formatInt(src.recordsCount)}
                        </span>
                        <span className="font-mono text-gray-700">
                          Обработано: {formatInt(src.processedCount ?? 0)}
                        </span>
                        <span
                          className={`font-mono ${
                            (src.errorCount ?? 0) > 0 ? 'font-semibold text-red-700' : 'text-gray-600'
                          }`}
                        >
                          Ошибок: {formatInt(src.errorCount ?? 0)}
                        </span>
                      </div>
                      <div
                        className={`mt-1.5 text-[11px] ${
                          statusMeta.isError ? 'font-medium text-red-700' : 'text-gray-700'
                        }`}
                      >
                        {src.statusMessage}
                      </div>
                      {src.lastError && src.lastError !== src.statusMessage && (
                        <div className="mt-1 text-[11px] font-medium text-red-700">
                          Последняя причина ошибки: {src.lastError}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-gray-700">
                        <input
                          type="checkbox"
                          checked={src.enabled}
                          onChange={(e) =>
                            onUpsertExternalSource({ ...src, enabled: e.target.checked })
                          }
                          className="accent-[#14533D]"
                        />
                        В анализе
                      </label>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTestSource(src)}
                        className="rounded border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                      >
                        {isBusy ? '...' : 'Проверить соединение'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSyncSource(src)}
                        className="inline-flex items-center gap-1 rounded bg-[#14533D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#104231] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                        Обновить данные
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveExternalSource(src.id)}
                        className="rounded border border-gray-200 bg-white p-1 text-gray-400 hover:text-red-700"
                        aria-label="Удалить источник"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {src.records.length > 0 && (
                    <div className="mt-3 overflow-x-auto border-t border-gray-200 pt-2.5">
                      <div className="mb-1.5 text-[11px] font-semibold text-gray-600">
                        Примеры полученных товаров (первые 4 из {src.records.length}):
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {src.records.slice(0, 4).map((item) => {
                          const unit = computeUnitPrices(item.price, item.packageSize, item.packageUnit);
                          return (
                            <div key={item.id} className="flex gap-2.5 border border-gray-200 bg-white p-2 text-[11px]">
                              {item.imageUrl && /^https?:\/\//i.test(item.imageUrl) && (
                                <img
                                  src={item.imageUrl}
                                  alt={item.name}
                                  loading="lazy"
                                  className="h-10 w-10 shrink-0 rounded border border-gray-200 object-contain"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-semibold text-gray-900">{item.name}</span>
                                  {item.sourceUrl && (
                                    <a
                                      href={item.sourceUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="shrink-0 text-[#14533D] hover:underline"
                                      title="Открыть источник"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>
                                <div className="mt-0.5 text-gray-500">
                                  {item.brand ? `${item.brand} · ` : ''}
                                  {item.category} · Фасовка: {unit.packageDisplay}
                                  {item.price !== null ? ` · Цена: ${formatRubles(item.price)}` : ''}
                                  {item.barcode ? ` · Штрихкод: ${item.barcode}` : ''}
                                </div>
                                {item.nutrition && (
                                  <div className="mt-0.5 truncate text-[10px] text-[#14533D]">
                                    {item.nutrition}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Internal Database Version History */}
      <div className="border border-gray-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-gray-900">
          История версий внутренней базы данных ({versions.length})
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">
          Загруженные вами таблицы сохраняются в браузере (IndexedDB). Предыдущие версии не теряются при обновлении.
        </p>
        {versions.length === 0 ? (
          <div className="mt-3 border border-dashed border-gray-200 bg-[#FAF8F3] p-4 text-center text-xs text-gray-500">
            Сохранённых версий пока нет.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                  <th className="py-2 pr-3">Версия</th>
                  <th className="py-2 px-2">Источник / файлы</th>
                  <th className="py-2 px-2">Режим</th>
                  <th className="py-2 px-2 text-right">SKU / Кат.</th>
                  <th className="py-2 px-2 text-right">Дата загрузки</th>
                  <th className="py-2 pl-2 text-right">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {versions.map((v) => {
                  const isActive = v.id === activeVersion?.id;
                  return (
                    <tr key={v.id} className={isActive ? 'bg-emerald-50/50' : ''}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-gray-900">v{v.versionNumber}</td>
                      <td className="py-2.5 px-2">
                        <div className="font-medium text-gray-900">{v.label}</div>
                        <div className="text-[11px] text-gray-500">{v.fileNames.join(', ')}</div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px] text-gray-600">{v.saveMode}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                        {formatInt(v.processedRowsCount)} / {formatInt(v.categoriesCount)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[11px] text-gray-500 tabular-nums">
                        {new Date(v.createdAt).toLocaleString('ru-RU')}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        {isActive ? (
                          <span className="font-mono text-[11px] font-semibold text-[#14533D]">Активна</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSwitchVersion(v.id)}
                            className="rounded border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-[#FAF8F3]"
                          >
                            Активировать
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
