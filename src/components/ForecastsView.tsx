import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  analyzeNewProduct,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getUniqueCategories,
} from '../lib/analyticsEngine';
import {
  downloadSampleTemplate,
  exportRowsToXlsx,
  parseMultipleSpreadsheetFiles,
} from '../lib/tableParser';
import { parseQuantityAndUnit } from '../lib/units';
import type {
  ExpertAssessmentRecord,
  ExternalProductRecord,
  LaunchAnalysisResult,
  LaunchInput,
  SavedAnalysisRecord,
  Season,
  SkuRecord,
  ValidationSummary,
} from '../types/launch';

interface ForecastsViewProps {
  activeRows: SkuRecord[];
  sourceLabel: string;
  validation: ValidationSummary;
  externalRecords: ExternalProductRecord[];
  savedAnalyses: SavedAnalysisRecord[];
  currentAnalysis: LaunchAnalysisResult | null;
  onOpenInputInEvaluator: (input: LaunchInput, result?: LaunchAnalysisResult, analysisId?: string) => void;
  onSaveBatchResults: (records: Array<{ input: LaunchInput; result: LaunchAnalysisResult }>) => void;
}

function normalizeSeasonValue(raw: unknown): Season {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('зим') || s === 'winter') return 'зима';
  if (s.includes('вес') || s === 'spring') return 'весна';
  if (s.includes('осен') || s === 'autumn' || s === 'fall') return 'осень';
  return 'лето';
}

export function ForecastsView({
  activeRows,
  sourceLabel,
  validation,
  externalRecords,
  savedAnalyses,
  currentAnalysis,
  onOpenInputInEvaluator,
  onSaveBatchResults,
}: ForecastsViewProps) {
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [loadingBatch, setLoadingBatch] = useState(false);

  const items: Array<{
    id: string;
    createdAt: string;
    datasetLabel: string;
    input: LaunchInput;
    result: LaunchAnalysisResult;
    expertAssessment?: ExpertAssessmentRecord;
    isCurrent?: boolean;
  }> = [
    ...(currentAnalysis
      ? [
          {
            id: 'current',
            createdAt: currentAnalysis.analyzedAt,
            datasetLabel: currentAnalysis.sourceLabel,
            input: currentAnalysis.inputSnapshot,
            result: currentAnalysis,
            isCurrent: true,
          },
        ]
      : []),
    ...savedAnalyses.map((a) => ({
      id: a.id,
      createdAt: a.createdAt,
      datasetLabel: a.datasetLabel,
      input: a.input,
      result: a.result,
      expertAssessment: a.expertAssessment,
    })),
  ];

  const handleBatchUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setLoadingBatch(true);
    setBatchError(null);
    setBatchStatus(null);
    try {
      const entries = await parseMultipleSpreadsheetFiles(Array.from(files));
      const sheet = entries[0]?.sheets[0];
      if (!sheet || sheet.rows.length === 0) {
        setBatchError('Таблица кандидатов пуста или не содержит строк.');
        setLoadingBatch(false);
        return;
      }

      const dbCategories = new Set(getUniqueCategories(activeRows).map((c) => c.toLowerCase()));
      const m = sheet.detectedMapping;

      const computed: Array<{ input: LaunchInput; result: LaunchAnalysisResult }> = [];
      for (const row of sheet.rows.slice(0, 40)) {
        const name = String(m.name ? row[m.name] : Object.values(row)[0] ?? '').trim();
        if (!name) continue;
        const category = String(m.category ? row[m.category] : '').trim();
        const group = String(m.group ? row[m.group] : '').trim();
        const price = Number(String(m.price ? row[m.price] : 0).replace(',', '.').replace(/\s+/g, '')) || 0;
        const costPrice =
          Number(String(m.costPrice ? row[m.costPrice] : 0).replace(',', '.').replace(/\s+/g, '')) || 0;
        const stores =
          Math.round(Number(String(m.stores ? row[m.stores] : 0).replace(/\s+/g, '')) || 0);
        const season = normalizeSeasonValue(m.season ? row[m.season] : 'лето');
        const description = String(m.description ? row[m.description] : '').trim();
        const ingredients = String(m.ingredients ? row[m.ingredients] : '').trim();
        const parsedUnit = parseQuantityAndUnit(
          m.packageSize ? row[m.packageSize] : name,
          m.packageUnit ? row[m.packageUnit] : undefined
        );
        const exists = Boolean(category && dbCategories.has(category.toLowerCase()));

        const input: LaunchInput = {
          name,
          description,
          ingredients,
          category: exists ? category : '',
          customCategory: exists ? '' : category || 'Без категории',
          useCustomCategory: !exists,
          group: exists ? group : '',
          customGroup: exists ? '' : group,
          way: '',
          packageSize: parsedUnit.size ?? 0,
          packageUnit: parsedUnit.unit ?? 'г',
          price,
          costPrice,
          season,
          plannedLaunchDate: new Date().toISOString().slice(0, 10),
          stores,
          geo: 'Москва и МО',
          targetAudience: '',
          competitiveAdvantages: '',
        };

        const result = analyzeNewProduct(
          input,
          activeRows,
          sourceLabel || 'Внутренняя база не загружена',
          validation,
          { syncedRecords: externalRecords }
        );
        computed.push({ input, result });
      }

      if (computed.length === 0) {
        setBatchError('Не удалось прочитать названия новинок в загруженной таблице.');
      } else {
        onSaveBatchResults(computed);
        setBatchStatus(
          `Рассчитано ${computed.length} прогнозов по текущей базе «${sourceLabel || 'без внутренней БД'}» и добавлено в таблицу ниже.`
        );
      }
    } catch (e) {
      setBatchError(e instanceof Error ? e.message : 'Ошибка разбора файла кандидатов.');
    } finally {
      setLoadingBatch(false);
    }
  };

  const handleExportForecasts = () => {
    exportRowsToXlsx(
      'vkuslab_prognozy_novinok.xlsx',
      items.map((item) => ({
        Новинка: item.input.name,
        Категория: item.result.categoryAnalysis.categoryName,
        Фасовка: item.result.inputUnitBreakdown.packageDisplay,
        Цена: item.input.price,
        Себестоимость: item.input.costPrice,
        Магазины: item.input.stores,
        Достаточность: item.result.sufficiency,
        Прогноз_шт_медиана: Math.round(item.result.forecast.expectedQuantity.median ?? 0),
        Выручка_30д_медиана: Math.round(item.result.forecast.expectedRevenue30.median ?? 0),
        Выручка_60д_медиана: Math.round(item.result.forecast.expectedRevenue60.median ?? 0),
        Выручка_90д_медиана: Math.round(item.result.forecast.expectedRevenue90.median ?? 0),
        Валовая_прибыль_90д: Math.round(item.result.forecast.expectedGrossProfit.median ?? 0),
        Маржинальность_проц:
          item.result.forecast.expectedMarginRate !== null
            ? Number((item.result.forecast.expectedMarginRate * 100).toFixed(1))
            : null,
        Системное_решение: item.result.decision.code,
        Решение_менеджера: item.expertAssessment?.managerDecision || '',
        База_данных: item.datasetLabel,
      })),
      'Прогнозы_новинок'
    );
  };

  return (
    <div className="space-y-5">
      <div className="border border-emerald-900/15 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-gray-900">Прогнозы по новинкам и пакетная оценка ТЗ</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Сравнение сценариев на 30 / 60 / 90 дней по базе «{sourceLabel || 'не загружена'}» и подключённым внешним источникам.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadSampleTemplate('new_products')}
              className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#14533D]" />
              Шаблон ТЗ (XLSX)
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F2E]">
              <Upload className="h-3.5 w-3.5" />
              {loadingBatch ? 'Расчёт...' : 'Пакетный прогноз из Excel/CSV'}
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.tsv"
                className="hidden"
                onChange={(e) => {
                  void handleBatchUpload(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={handleExportForecasts}
              className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт XLSX
            </button>
          </div>
        </div>

        {batchError && (
          <div className="mt-4 flex items-center gap-2 border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {batchError}
          </div>
        )}
        {batchStatus && (
          <div className="mt-4 border border-emerald-300 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#14533D]">
            {batchStatus}
          </div>
        )}

        {items.length === 0 ? (
          <div className="mt-6 border border-dashed border-gray-300 bg-[#FAF8F3] px-6 py-10 text-center">
            <TrendingUp className="mx-auto h-8 w-8 text-[#14533D]/70" />
            <div className="mt-2 text-sm font-semibold text-gray-900">Пока нет рассчитанных прогнозов</div>
            <p className="mx-auto mt-1 max-w-md text-xs text-gray-600">
              Заполните параметры нового продукта во вкладке «Анализ новинки» или загрузите Excel-список кандидатов
              кнопкой выше.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                  <th className="py-2 pr-3">Новинка / Категория</th>
                  <th className="py-2 px-2 text-right">Цена / ТТ</th>
                  <th className="py-2 px-2 text-right">Выручка 30 дн.</th>
                  <th className="py-2 px-2 text-right">Выручка 60 дн.</th>
                  <th className="py-2 px-2 text-right">Выручка 90 дн. (P25–P75)</th>
                  <th className="py-2 px-2 text-right">Маржа %</th>
                  <th className="py-2 px-2">Решение (Система / Эксперт)</th>
                  <th className="py-2 pl-2 text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {items.map((item) => {
                  const f = item.result.forecast;
                  return (
                    <tr key={item.id} className={item.isCurrent ? 'bg-[#ECFDF5]/60' : 'hover:bg-[#FAF8F3]'}>
                      <td className="min-w-[220px] py-2.5 pr-3">
                        <div className="font-semibold text-gray-900">
                          {item.input.name}
                          {item.isCurrent && (
                            <span className="ml-2 rounded bg-[#14533D] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Текущий
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {item.result.categoryAnalysis.categoryName} · {item.result.inputUnitBreakdown.packageDisplay} ·{' '}
                          {item.result.sufficiency}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                        {formatRubles(item.input.price)} / {formatInt(item.input.stores)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                        {formatMoney(f.expectedRevenue30.median)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                        {formatMoney(f.expectedRevenue60.median)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-semibold text-gray-900 tabular-nums">
                        {formatMoney(f.expectedRevenue90.median)}
                        <div className="text-[10px] font-normal text-gray-500">
                          {formatMoney(f.expectedRevenue90.low)} – {formatMoney(f.expectedRevenue90.high)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                        {formatPercent(f.expectedMarginRate)}
                      </td>
                      <td className="py-2.5 px-2 text-[11px]">
                        <div className="font-semibold text-gray-900">{item.result.decision.code}</div>
                        {item.expertAssessment && (
                          <div className="mt-0.5 font-semibold text-[#14533D]">
                            Эксперт: {item.expertAssessment.managerDecision}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenInputInEvaluator(
                              item.input,
                              item.result,
                              item.isCurrent ? undefined : item.id
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-800 hover:bg-gray-50"
                        >
                          Открыть
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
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
