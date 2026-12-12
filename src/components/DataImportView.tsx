import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Link2,
  RotateCcw,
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
  buildHistoricalRecordsFromTable,
  buildNewProductIdeasFromTable,
  downloadNewProductsTemplate,
  fetchGoogleSheetTable,
  parseSpreadsheetFile,
  type CanonicalColumnKey,
  type ColumnMapping,
  type ParsedSheetTable,
} from '../lib/tableParser';
import type { DatasetSourceInfo, LaunchInput, ModelCoefficients, SkuRecord } from '../types/launch';

interface DataImportViewProps {
  activeRows: SkuRecord[];
  activeCoef: ModelCoefficients;
  sourceInfo: DatasetSourceInfo;
  onReplaceHistoricalDataset: (rows: SkuRecord[], info: DatasetSourceInfo) => void;
  onResetDataset: () => void;
  onOpenNewProductInEvaluator: (idea: LaunchInput) => void;
}

const MAPPING_LABELS: Array<{ key: CanonicalColumnKey; label: string }> = [
  { key: 'name', label: 'Название новинки' },
  { key: 'category', label: 'Категория' },
  { key: 'group', label: 'Товарная группа' },
  { key: 'way', label: 'Направление / путь' },
  { key: 'stores', label: 'Точек (план / факт)' },
  { key: 'price', label: 'Цена, ₽' },
  { key: 'season', label: 'Сезон' },
  { key: 'geo', label: 'География' },
  { key: 'revenue', label: 'Выручка 90 дн. (для базы)' },
  { key: 'margin', label: 'Маржа 90 дн. (для базы)' },
  { key: 'target', label: 'Прирост 61–90 (0/1)' },
];

export function DataImportView({
  activeRows,
  activeCoef,
  sourceInfo,
  onReplaceHistoricalDataset,
  onResetDataset,
  onOpenNewProductInEvaluator,
}: DataImportViewProps) {
  const [gsheetUrl, setGsheetUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [parsedTable, setParsedTable] = useState<ParsedSheetTable | null>(null);
  const [pendingSourceLabel, setPendingSourceLabel] = useState('');
  const [pendingSourceType, setPendingSourceType] = useState<'file' | 'gsheet'>('file');
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [evaluatedIdeas, setEvaluatedIdeas] = useState<LaunchInput[] | null>(null);

  const existingCategories = useMemo(() => getCategories(activeRows), [activeRows]);

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setEvaluatedIdeas(null);
    try {
      const table = await parseSpreadsheetFile(file);
      setParsedTable(table);
      setPendingSourceLabel(file.name);
      setPendingSourceType('file');
      setMapping(autoDetectMapping(table.headers));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось прочитать файл таблицы.');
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
      const table = await fetchGoogleSheetTable(gsheetUrl);
      setParsedTable(table);
      setPendingSourceLabel('Google Таблица (ссылка)');
      setPendingSourceType('gsheet');
      setMapping(autoDetectMapping(table.headers));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки Google Таблицы.');
    } finally {
      setLoading(false);
    }
  };

  const handleEvaluateAsIdeas = () => {
    if (!parsedTable) return;
    const ideas = buildNewProductIdeasFromTable(parsedTable.rows, mapping, existingCategories);
    setEvaluatedIdeas(ideas);
    setStatusMsg(`Оценено ${ideas.length} придуманных новинок из таблицы относительно активной базы (${activeRows.length} SKU).`);
  };

  const handleApplyAsHistory = () => {
    if (!parsedTable) return;
    const records = buildHistoricalRecordsFromTable(parsedTable.rows, mapping);
    if (records.length === 0) {
      setError('Не удалось извлечь строки с данными. Проверьте сопоставление колонок.');
      return;
    }
    onReplaceHistoricalDataset(records, {
      label: pendingSourceLabel || 'Загруженная таблица',
      sourceType: pendingSourceType,
      rowCount: records.length,
      loadedAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    });
    setEvaluatedIdeas(null);
    setStatusMsg(`Историческая база обновлена: загружено ${formatInt(records.length)} SKU. Все расчёты и аналитика пересчитаны.`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-neutral-200 bg-white px-5 py-4">
        <div>
          <div className="text-xs font-medium text-neutral-500">Активная историческая база модели</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-900">
            <span>{sourceInfo.label}</span>
            <span className="font-mono text-xs font-normal text-neutral-500 tabular-nums">
              · {formatInt(activeRows.length)} SKU · обновлено в {sourceInfo.loadedAt}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadNewProductsTemplate}
            className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать шаблон (.xlsx)
          </button>
          {sourceInfo.sourceType !== 'builtin' && (
            <button
              type="button"
              onClick={() => {
                onResetDataset();
                setStatusMsg('Восстановлена исходная база ВкусВилл (2 064 зрелых SKU).');
              }}
              className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить к 2 064 SKU
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Upload className="h-4 w-4 text-teal-700" />
            Загрузка файла таблицы (.xlsx, .xls, .csv)
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Загрузите файл со списком новых придуманных продуктов для оценки ТЗ или новую историческую выгрузку SKU.
            Обработка идёт локально в браузере.
          </p>

          <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded border border-dashed border-neutral-300 bg-neutral-50/60 px-4 py-8 text-center transition-colors hover:border-teal-600 hover:bg-teal-50/30">
            <FileSpreadsheet className="h-7 w-7 text-teal-700" />
            <span className="mt-2 text-xs font-semibold text-neutral-800">
              {loading ? 'Читаем таблицу...' : 'Нажмите для выбора файла Excel или CSV'}
            </span>
            <span className="mt-1 text-[11px] text-neutral-500">Поддерживаются .xlsx, .xls, .csv, .tsv</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.tsv"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Link2 className="h-4 w-4 text-teal-700" />
            Ссылка на Google Таблицу (Google Sheets)
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Вставьте ссылку на Google Таблицу с открытым доступом («Все, у кого есть ссылка — Читатель»). Первый лист
            загрузится автоматически.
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
              {loading ? 'Загружаем...' : 'Загрузить по ссылке Google Sheets'}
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

      {parsedTable && (
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">
                Предпросмотр и сопоставление колонок ({pendingSourceLabel})
              </h2>
              <p className="mt-0.5 font-mono text-xs text-neutral-500 tabular-nums">
                Лист: {parsedTable.sheetName} · Строк: {formatInt(parsedTable.rows.length)} · Колонок:{' '}
                {parsedTable.headers.length}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleEvaluateAsIdeas}
                className="rounded border border-teal-700 bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Оценить как список новых продуктов
              </button>
              <button
                type="button"
                onClick={handleApplyAsHistory}
                className="rounded border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
              >
                Заменить историческую базу
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {MAPPING_LABELS.map((field) => (
              <div key={field.key}>
                <label className="block text-[11px] font-semibold text-neutral-600">{field.label}</label>
                <select
                  value={mapping[field.key] || ''}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: e.target.value || undefined }))}
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="">— не выбрано —</option>
                  {parsedTable.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="mt-4 overflow-x-auto border-t border-neutral-200 pt-4">
            <div className="mb-2 text-xs font-semibold text-neutral-700">Первые 5 строк таблицы</div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                  {parsedTable.headers.slice(0, 8).map((h) => (
                    <th key={h} className="whitespace-nowrap py-2 pr-4">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {parsedTable.rows.slice(0, 5).map((row, idx) => (
                  <tr key={idx}>
                    {parsedTable.headers.slice(0, 8).map((h) => (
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
            Пакетная оценка загруженных новинок ({evaluatedIdeas.length})
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            Для позиций без истории в базе модель честно отказывается от ML-скоринга и предлагает ограниченный тест.
          </p>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                  <th className="py-2 pr-3">Придуманный продукт</th>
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
