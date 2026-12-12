import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  GitMerge,
  Link2,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  evaluateLaunch,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getCategories,
} from '../lib/predictor';
import {
  autoDetectMapping,
  buildNewProductIdeasFromTable,
  downloadNewProductsTemplate,
  extractFunnelAndHistoricalRecords,
  fetchGoogleSheetEntry,
  mergeHistoricalRecords,
  parseMultipleSpreadsheetFiles,
  type CanonicalColumnKey,
  type ColumnMapping,
  type ParsedWorkbookEntry,
} from '../lib/tableParser';
import type {
  DatasetFunnelStats,
  DatasetSourceInfo,
  InferredColumnType,
  LaunchInput,
  ModelCoefficients,
  SkuRecord,
} from '../types/launch';

interface DataImportViewProps {
  activeRows: SkuRecord[];
  activeFunnel: DatasetFunnelStats;
  activeCoef: ModelCoefficients;
  sourceInfo: DatasetSourceInfo;
  onReplaceHistoricalDataset: (
    rows: SkuRecord[],
    funnel: DatasetFunnelStats,
    info: DatasetSourceInfo
  ) => void;
  onResetDataset: () => void;
  onOpenNewProductInEvaluator: (idea: LaunchInput) => void;
}

const TYPE_LABELS: Record<InferredColumnType, string> = {
  number: 'Число',
  date: 'Дата',
  boolean: 'Логический',
  string: 'Текст',
  empty: 'Пусто',
};

const MAPPING_LABELS: Array<{ key: CanonicalColumnKey; label: string }> = [
  { key: 'id', label: 'ID / Артикул SKU' },
  { key: 'name', label: 'Название товара' },
  { key: 'category', label: 'Товарная категория' },
  { key: 'group', label: 'Товарная группа' },
  { key: 'way', label: 'Направление / путь' },
  { key: 'firstSaleDate', label: 'Дата первой продажи (first_sale_dt)' },
  { key: 'window90Closed', label: 'Окно 90 дн. закрыто' },
  { key: 'r30', label: 'Выручка 30 дн.' },
  { key: 'r60', label: 'Выручка 60 дн.' },
  { key: 'revenue', label: 'Выручка 90 дн.' },
  { key: 'qty60', label: 'Количество 60 дн.' },
  { key: 'qty90', label: 'Количество 90 дн.' },
  { key: 'margin', label: 'Валовая маржа 90 дн.' },
  { key: 'rate', label: 'Доля маржи (%)' },
  { key: 'stores', label: 'Торговых точек' },
  { key: 'price', label: 'Цена продажи / полки, ₽' },
  { key: 'rating', label: 'Рейтинг' },
  { key: 'reviews', label: 'Отзывы' },
  { key: 'abc', label: 'ABC класс' },
  { key: 'target', label: 'Прирост 61–90 (0/1)' },
  { key: 'season', label: 'Сезон заведения' },
  { key: 'geo', label: 'География (для ТЗ)' },
];

export function DataImportView({
  activeRows,
  activeFunnel,
  activeCoef,
  sourceInfo,
  onReplaceHistoricalDataset,
  onResetDataset,
  onOpenNewProductInEvaluator,
}: DataImportViewProps) {
  const [gsheetUrl, setGsheetUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [entries, setEntries] = useState<ParsedWorkbookEntry[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [evaluatedIdeas, setEvaluatedIdeas] = useState<LaunchInput[] | null>(null);

  const existingCategories = useMemo(() => getCategories(activeRows), [activeRows]);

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

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setEvaluatedIdeas(null);
    try {
      const parsedEntries = await parseMultipleSpreadsheetFiles(Array.from(fileList));
      setEntries((prev) => [...prev, ...parsedEntries]);
      const first = parsedEntries[0];
      setActiveEntryId(first.id);
      setMapping(autoDetectMapping(first.sheets[0].headers));
      setStatusMsg(
        `Считано файлов: ${parsedEntries.length}. Проверьте листы, типы столбцов и сопоставление с моделью ВКУСЛАБ.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось прочитать выбранные файлы.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSheetLoad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gsheetUrl.trim()) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setEvaluatedIdeas(null);
    try {
      const entry = await fetchGoogleSheetEntry(gsheetUrl);
      setEntries((prev) => [...prev, entry]);
      setActiveEntryId(entry.id);
      setMapping(autoDetectMapping(entry.sheets[0].headers));
      setGsheetUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки Google Таблицы.');
    } finally {
      setLoading(false);
    }
  };

  const handleSheetChange = (entryId: string, sheetName: string) => {
    setEntries((prev) =>
      prev.map((ent) => (ent.id === entryId ? { ...ent, selectedSheetName: sheetName } : ent))
    );
    const targetEntry = entries.find((e) => e.id === entryId);
    const nextSheet = targetEntry?.sheets.find((s) => s.sheetName === sheetName);
    if (nextSheet) {
      setMapping(autoDetectMapping(nextSheet.headers));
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
          if (sh) setMapping(autoDetectMapping(sh.headers));
        }
      }
      return next;
    });
  };

  const collectQueuedRecords = () => {
    const allRecords: SkuRecord[] = [];
    const combinedFunnel: DatasetFunnelStats = {
      totalUploaded: 0,
      startedSales: 0,
      matureClosed: 0,
      positiveGrowth: 0,
    };

    for (const entry of entries) {
      const sheet =
        entry.sheets.find((s) => s.sheetName === entry.selectedSheetName) || entry.sheets[0];
      if (!sheet) continue;
      const localMap = entry.id === activeEntry?.id ? mapping : autoDetectMapping(sheet.headers);
      const { records, funnel } = extractFunnelAndHistoricalRecords(sheet.rows, localMap);
      allRecords.push(...records);
      combinedFunnel.totalUploaded += funnel.totalUploaded;
      combinedFunnel.startedSales += funnel.startedSales;
    }

    const deduped = mergeHistoricalRecords([], allRecords);
    combinedFunnel.matureClosed = deduped.merged.length;
    combinedFunnel.positiveGrowth = deduped.merged.filter((r) => r.target === 1).length;

    return { records: deduped.merged, funnel: combinedFunnel };
  };

  const handleReplaceBase = () => {
    if (entries.length === 0) return;
    const { records, funnel } = collectQueuedRecords();
    if (records.length === 0) {
      setError('После фильтрации не найдено зрелых SKU. Проверьте сопоставление колонок (Название, Выручка, Окно 90 дн.).');
      return;
    }
    const fileNames = entries.map((e) => e.fileName);
    onReplaceHistoricalDataset(records, funnel, {
      label: fileNames.length === 1 ? fileNames[0] : `Пакет из ${fileNames.length} файлов`,
      sourceType: entries.some((e) => e.sourceType === 'gsheet') ? 'gsheet' : 'file',
      fileNames,
      rowCount: records.length,
      loadedAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    });
    setEvaluatedIdeas(null);
    setError(null);
    setStatusMsg(
      `База данных ВКУСЛАБ обновлена: загружено ${formatInt(funnel.totalUploaded)} строк, зрелых SKU (90 дн.) — ${formatInt(
        records.length
      )}. Все дашборды и валидация пересчитаны.`
    );
  };

  const handleMergeIntoBase = () => {
    if (entries.length === 0) return;
    const { records, funnel } = collectQueuedRecords();
    if (records.length === 0) {
      setError('В загруженных таблицах нет строк для объединения. Проверьте сопоставление колонок.');
      return;
    }
    const { merged, addedCount, updatedCount } = mergeHistoricalRecords(activeRows, records);
    const nextFunnel: DatasetFunnelStats = {
      totalUploaded: activeFunnel.totalUploaded + funnel.totalUploaded,
      startedSales: activeFunnel.startedSales + funnel.startedSales,
      matureClosed: merged.length,
      positiveGrowth: merged.filter((r) => r.target === 1).length,
    };
    const fileNames = [...sourceInfo.fileNames, ...entries.map((e) => e.fileName)];

    onReplaceHistoricalDataset(merged, nextFunnel, {
      label: `Объединённая база (${formatInt(merged.length)} SKU)`,
      sourceType: 'merged',
      fileNames,
      rowCount: merged.length,
      loadedAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    });
    setEvaluatedIdeas(null);
    setError(null);
    setStatusMsg(
      `Объединение завершено: добавлено ${formatInt(addedCount)} новых SKU, обновлено ${formatInt(
        updatedCount
      )} существующих. Всего в базе: ${formatInt(merged.length)} SKU.`
    );
  };

  const handleEvaluateAsIdeas = () => {
    if (!activeSheet) return;
    const ideas = buildNewProductIdeasFromTable(activeSheet.rows, mapping, existingCategories);
    setEvaluatedIdeas(ideas);
    setError(null);
    setStatusMsg(
      `Оценено ${ideas.length} новых продуктов из «${activeEntry?.fileName}» относительно активной базы (${formatInt(
        activeRows.length
      )} SKU).`
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-neutral-200 bg-white px-5 py-4">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
          <div>
            <div className="text-xs font-medium text-neutral-500">Активная база данных ВКУСЛАБ</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-900">
              <span>{sourceInfo.label}</span>
              <span className="font-mono text-xs font-normal text-neutral-500 tabular-nums">
                · {formatInt(activeRows.length)} зрелых SKU · загружено {formatInt(activeFunnel.totalUploaded)} строк ·{' '}
                {sourceInfo.loadedAt}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadNewProductsTemplate}
            className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
          >
            <Download className="h-3.5 w-3.5" />
            Шаблон таблицы (.xlsx)
          </button>
          {sourceInfo.sourceType !== 'builtin' && (
            <button
              type="button"
              onClick={() => {
                onResetDataset();
                setStatusMsg('Восстановлена исходная база novelty_launch_2026 (2 064 зрелых SKU).');
              }}
              className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить к novelty_launch_2026
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Upload className="h-4 w-4 text-teal-700" />
            Загрузка Excel (.xlsx) и CSV (.csv) — мультизагрузка
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Загрузите один или несколько файлов сразу либо обновлённую версию существующей таблицы (например,
            novelty_launch_2026.xlsx). Система сама распознает листы, столбцы и типы данных.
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
              handleFilesSelected(e.dataTransfer.files);
            }}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded border border-dashed px-4 py-8 text-center transition-colors ${
              isDragOver
                ? 'border-teal-700 bg-teal-50/50'
                : 'border-neutral-300 bg-neutral-50/60 hover:border-teal-600 hover:bg-teal-50/30'
            }`}
          >
            <FileSpreadsheet className="h-7 w-7 text-teal-700" />
            <span className="mt-2 text-xs font-semibold text-neutral-800">
              {loading ? 'Читаем структуру таблиц...' : 'Перетащите файлы сюда или нажмите для выбора'}
            </span>
            <span className="mt-1 text-[11px] text-neutral-500">
              Поддержка нескольких файлов одновременно: .xlsx, .xls, .csv, .tsv
            </span>
            <input
              type="file"
              multiple
              accept=".xlsx,.xls,.csv,.tsv"
              className="hidden"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Link2 className="h-4 w-4 text-teal-700" />
            Подключение Google Таблицы (по ссылке)
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Вставьте ссылку на Google Таблицу с открытым доступом («Все, у кого есть ссылка — Читатель»). Можно
            комбинировать с загруженными Excel/CSV-файлами.
          </p>

          <form onSubmit={handleGoogleSheetLoad} className="mt-4 space-y-3">
            <div>
              <label htmlFor="gsheet-url" className="block text-xs font-semibold text-neutral-700">
                URL Google Таблицы
              </label>
              <input
                id="gsheet-url"
                type="url"
                value={gsheetUrl}
                onChange={(e) => setGsheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !gsheetUrl.trim()}
              className="inline-flex items-center gap-2 rounded border border-teal-700 bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {loading ? 'Загружаем...' : 'Добавить Google Таблицу'}
            </button>
          </form>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-start gap-2 border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{statusMsg}</span>
        </div>
      )}

      {entries.length > 0 && activeEntry && activeSheet && (
        <div className="space-y-5 border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">
                Загруженные таблицы ({entries.length}) — структура, листы и сопоставление
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                Выберите файл и лист Excel, проверьте автоматически определённые типы данных и сопоставление с моделью.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleReplaceBase}
                className="rounded border border-teal-700 bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Загрузить как новую базу
              </button>
              <button
                type="button"
                onClick={handleMergeIntoBase}
                className="inline-flex items-center gap-1.5 rounded border border-neutral-900 bg-neutral-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
              >
                <GitMerge className="h-3.5 w-3.5" />
                Объединить с текущей базой
              </button>
              <button
                type="button"
                onClick={handleEvaluateAsIdeas}
                className="rounded border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
              >
                Оценить как список новинок
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {entries.map((ent) => {
              const isSelected = ent.id === activeEntry.id;
              const curSheet = ent.sheets.find((s) => s.sheetName === ent.selectedSheetName) || ent.sheets[0];
              return (
                <div
                  key={ent.id}
                  onClick={() => {
                    setActiveEntryId(ent.id);
                    if (curSheet) setMapping(autoDetectMapping(curSheet.headers));
                  }}
                  className={`cursor-pointer border p-3 transition-colors ${
                    isSelected
                      ? 'border-teal-700 bg-teal-50/30'
                      : 'border-neutral-200 bg-neutral-50/50 hover:border-neutral-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-neutral-900">{ent.fileName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-neutral-500 tabular-nums">
                        Листов: {ent.sheets.length} · Строк: {formatInt(curSheet?.rows.length || 0)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveEntry(ent.id);
                      }}
                      className="p-1 text-neutral-400 hover:text-red-700"
                      aria-label={`Удалить файл ${ent.fileName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {ent.sheets.length > 1 && (
                    <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                      <label className="block text-[10px] font-medium text-neutral-500">Лист Excel:</label>
                      <select
                        value={ent.selectedSheetName}
                        onChange={(e) => handleSheetChange(ent.id, e.target.value)}
                        className="mt-0.5 w-full rounded border border-neutral-300 bg-white px-2 py-1 text-xs text-neutral-900"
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

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              Обнаруженные столбцы и типы данных — «{activeSheet.sheetName}» ({activeSheet.schema.length} кол.)
            </h3>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {activeSheet.schema.map((col) => (
                <div key={col.name} className="border border-neutral-200 bg-neutral-50/50 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] font-semibold text-neutral-900">{col.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-teal-800">{TYPE_LABELS[col.type]}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-neutral-500 tabular-nums">
                    Заполнено: {formatInt(col.nonEmptyCount)} / {formatInt(col.totalCount)}
                  </div>
                  {col.samples.length > 0 && (
                    <div className="mt-1 truncate text-[11px] text-neutral-600">
                      Примеры: {col.samples.join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              Сопоставление столбцов с внутренней моделью ВКУСЛАБ
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {MAPPING_LABELS.map((field) => (
                <div key={field.key}>
                  <label className="block text-[11px] font-semibold text-neutral-600">{field.label}</label>
                  <select
                    value={mapping[field.key] || ''}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: e.target.value || undefined }))}
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="">— не выбрано —</option>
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

          <div className="overflow-x-auto border-t border-neutral-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-neutral-700">
              Предварительный просмотр данных (первые 6 строк из {formatInt(activeSheet.rows.length)})
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                  {activeSheet.headers.slice(0, 10).map((h) => (
                    <th key={h} className="whitespace-nowrap py-2 pr-4">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {activeSheet.rows.slice(0, 6).map((row, idx) => (
                  <tr key={idx}>
                    {activeSheet.headers.slice(0, 10).map((h) => (
                      <td key={h} className="max-w-[200px] truncate py-2 pr-4 text-neutral-700">
                        {String(row[h] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {evaluatedIdeas && (
        <div className="border border-neutral-200 bg-white p-5">
          <h3 className="text-base font-semibold text-neutral-900">
            Оценка загруженных новинок ({evaluatedIdeas.length})
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            Для позиций без истории в активной базе ВКУСЛАБ модель честно отказывается от ML-скоринга и предлагает
            ограниченный тест.
          </p>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                  <th className="py-2 pr-3">Новый продукт</th>
                  <th className="py-2 px-2">Режим / категория</th>
                  <th className="py-2 px-2 text-right">План точек / цена</th>
                  <th className="py-2 px-2 text-right">ML-оценка прокси</th>
                  <th className="py-2 px-2 text-right">Медиана аналогов 90 дн.</th>
                  <th className="py-2 pl-2 text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {evaluatedIdeas.map((idea, idx) => {
                  const res = evaluateLaunch(idea, activeRows, activeCoef);
                  return (
                    <tr key={`${idea.name}-${idx}`}>
                      <td className="min-w-[200px] py-2.5 pr-3">
                        <div className="font-semibold text-neutral-900">{idea.name}</div>
                        {idea.conceptNote && (
                          <div className="truncate text-[11px] text-neutral-500">{idea.conceptNote}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-neutral-700">
                        {idea.mode === 'novel' ? (
                          <span className="font-medium text-amber-800">
                            Новый продукт без аналогов ({idea.customCategoryName})
                          </span>
                        ) : (
                          <span>
                            {idea.category} / {idea.group}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                        {formatInt(idea.stores)} тт · {formatRubles(idea.price)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-semibold tabular-nums">
                        {res.score == null ? (
                          <span className="text-amber-800">Отказ (тест)</span>
                        ) : (
                          <span className="text-teal-800">{formatPercent(res.score)}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-800 tabular-nums">
                        {formatMoney(res.revenueMedian)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenNewProductInEvaluator(idea)}
                          className="inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
                        >
                          Открыть в ТЗ
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
