import { useMemo, useState } from 'react';
import {
  AlertTriangle,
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
import { formatInt } from '../lib/analyticsEngine';
import {
  SCHEMA_FIELD_META,
  computeSheetAudit,
  downloadSampleTemplate,
  fetchGoogleSheetEntry,
  normalizeSheetToRecords,
  parseMultipleSpreadsheetFiles,
  type CanonicalColumnKey,
  type ColumnMapping,
  type ParsedWorkbookEntry,
} from '../lib/tableParser';
import type {
  DatabaseVersionRecord,
  DatasetFunnelStats,
  InferredColumnType,
  SaveMode,
  SkuRecord,
} from '../types/launch';

interface DataImportViewProps {
  activeVersion: DatabaseVersionRecord;
  versions: DatabaseVersionRecord[];
  comparisonLabel: string | null;
  comparisonCount: number | null;
  onCommitDataset: (params: {
    saveMode: SaveMode;
    label: string;
    fileNames: string[];
    incomingRows: SkuRecord[];
    incomingFunnel: DatasetFunnelStats;
  }) => string;
  onSwitchVersion: (versionId: string) => void;
  onResetToBuiltin: () => void;
}

const TYPE_LABELS: Record<InferredColumnType, string> = {
  number: 'Число',
  date: 'Дата',
  boolean: 'Логический',
  string: 'Текст',
  empty: 'Пусто',
};

export function DataImportView({
  activeVersion,
  versions,
  comparisonLabel,
  comparisonCount,
  onCommitDataset,
  onSwitchVersion,
  onResetToBuiltin,
}: DataImportViewProps) {
  const [gsheetUrl, setGsheetUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [entries, setEntries] = useState<ParsedWorkbookEntry[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [confirmedLowConfidence, setConfirmedLowConfidence] = useState(false);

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
        `Считано файлов: ${parsedEntries.length}. Проверьте структуру, типы столбцов и сопоставление перед сохранением.`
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
    setConfirmedLowConfidence(false);
    try {
      const entry = await fetchGoogleSheetEntry(gsheetUrl);
      setEntries((prev) => [...prev, entry]);
      setActiveEntryId(entry.id);
      setMapping(entry.sheets[0].detectedMapping);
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
      const { records, funnel } = normalizeSheetToRecords(sheet.rows, effectiveMap);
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 bg-white px-5 py-4">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#14533D]" />
          <div>
            <div className="text-xs font-medium text-gray-500">
              Активная версия базы: v{activeVersion.versionNumber}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
              <span>{activeVersion.label}</span>
              <span className="font-mono text-xs font-normal text-gray-500 tabular-nums">
                · {formatInt(activeVersion.rows.length)} SKU · {activeVersion.categoriesCount} категорий ·{' '}
                {new Date(activeVersion.createdAt).toLocaleString('ru-RU')}
              </span>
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
          {!activeVersion.isBuiltin && (
            <button
              type="button"
              onClick={() => {
                onResetToBuiltin();
                setStatusMsg('Активирована исходная база novelty_launch_2026.xlsx.');
              }}
              className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Вернуть novelty_launch_2026
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <Upload className="h-4 w-4 text-[#14533D]" />
            Загрузка Excel (.xlsx, .xls) и CSV
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Загружайте один или несколько файлов одновременно. Парсер автоматически определит листы, строку заголовка,
            типы данных и синонимы столбцов.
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
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <Link2 className="h-4 w-4 text-[#14533D]" />
            Ссылка на Google Таблицу (Google Sheets)
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Для таблиц с доступом по ссылке («Читатель»). Можно загружать вместе с Excel-файлами.
          </p>

          <form onSubmit={handleGoogleSheetLoad} className="mt-4 space-y-3">
            <div>
              <label htmlFor="db-gsheet" className="block text-xs font-semibold text-gray-700">
                URL Google Таблицы
              </label>
              <input
                id="db-gsheet"
                type="url"
                value={gsheetUrl}
                onChange={(e) => setGsheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !gsheetUrl.trim()}
              className="inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231] disabled:opacity-50"
            >
              {loading ? 'Загружаем...' : 'Считать Google Таблицу'}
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
        <div className="flex items-start gap-2 border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14533D]" />
          <span>{statusMsg}</span>
        </div>
      )}

      {entries.length > 0 && activeEntry && activeSheet && liveAudit && (
        <div className="space-y-5 border border-gray-200 bg-white p-5">
          <div className="border-b border-gray-200 pb-4">
            <h2 className="text-base font-semibold text-gray-900">
              Этап 4–5. Проверка качества таблицы, сопоставление и сохранение ({entries.length} файл.)
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Файл: <span className="font-semibold text-gray-800">{activeEntry.fileName}</span> · Листов:{' '}
              {activeEntry.sheets.length} · Заголовок найден в строке #{liveAudit.headerRowIndex + 1}
            </p>
          </div>

          {/* File & Sheet Selector */}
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

          {/* Pre-save Audit Metrics */}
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

          {liveAudit.unrecognizedFields.length > 0 && (
            <div className="text-xs text-gray-600">
              <span className="font-semibold text-gray-800">Нераспознанные столбцы:</span>{' '}
              {liveAudit.unrecognizedFields.join(', ')}
            </div>
          )}

          {liveAudit.lowConfidenceFields.length > 0 && (
            <div className="border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="font-semibold">
                Низкая уверенность автоматического сопоставления ({liveAudit.lowConfidenceFields.length}):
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

          {/* Mapping table */}
          <div className="border-t border-gray-200 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600">
              Таблица сопоставления исходных и внутренних полей
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {SCHEMA_FIELD_META.map((field) => (
                <div key={field.key} className="border border-gray-200 bg-[#FAF8F3]/40 p-2">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-gray-700">
                    <span className="truncate">{field.label}</span>
                    {activeSheet.confidence[field.key] && (
                      <span
                        className={`font-mono text-[10px] ${
                          activeSheet.confidence[field.key] === 'high'
                            ? 'text-emerald-700'
                            : activeSheet.confidence[field.key] === 'medium'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {activeSheet.confidence[field.key]}
                      </span>
                    )}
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

          {/* Schema types & data preview */}
          <div className="overflow-x-auto border-t border-gray-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-gray-700">
              Предварительный просмотр данных и типов столбцов (первые 6 строк)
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

          {/* 4 Save Modes */}
          <div className="border-t border-gray-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-gray-800">
              Этап 5. Выберите режим сохранения в единую базу данных ВКУСЛАБ:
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

      {/* Database Version History */}
      <div className="border border-gray-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-gray-900">
          История версий базы данных ({versions.length})
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">
          Все загрузки сохраняются локально в браузере (IndexedDB). Можно мгновенно переключиться между версиями.
        </p>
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
                const isActive = v.id === activeVersion.id;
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
      </div>
    </div>
  );
}
