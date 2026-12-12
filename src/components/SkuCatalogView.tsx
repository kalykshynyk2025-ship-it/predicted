import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  filterRows,
  formatDec1,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getUniqueCategories,
  getUniqueGroups,
  getUniquePeriods,
  getUniqueSeasons,
} from '../lib/analyticsEngine';
import { exportRowsToXlsx } from '../lib/tableParser';
import { computeUnitPrices } from '../lib/units';
import type {
  AbcTier,
  ComparisonDatasetRecord,
  ExternalProductRecord,
  SkuRecord,
} from '../types/launch';

interface SkuCatalogViewProps {
  rows: SkuRecord[];
  sourceLabel: string;
  comparisonDataset: ComparisonDatasetRecord | null;
  externalRecords: ExternalProductRecord[];
  onSelectSku: (sku: SkuRecord) => void;
}

type SortField = 'revenue' | 'quantity' | 'rate' | 'price' | 'stores' | 'rating';
type DatasetScope = 'active' | 'comparison' | 'external';

const PAGE_SIZE = 25;

export function SkuCatalogView({
  rows,
  sourceLabel,
  comparisonDataset,
  externalRecords,
  onSelectSku,
}: SkuCatalogViewProps) {
  const [datasetScope, setDatasetScope] = useState<DatasetScope>('active');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [abcFilter, setAbcFilter] = useState<'' | AbcTier>('');
  const [targetFilter, setTargetFilter] = useState<'all' | '1' | '0'>('all');
  const [sortBy, setSortBy] = useState<SortField>('revenue');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);

  const effectiveScope: DatasetScope =
    datasetScope === 'comparison' && comparisonDataset
      ? 'comparison'
      : datasetScope === 'external'
      ? 'external'
      : 'active';

  const activeDatasetRows =
    effectiveScope === 'comparison' && comparisonDataset ? comparisonDataset.rows : rows;
  const activeDatasetName =
    effectiveScope === 'comparison' && comparisonDataset
      ? `${comparisonDataset.label} (набор для сравнения)`
      : effectiveScope === 'external'
      ? `Внешние подключённые источники (${externalRecords.length} записей)`
      : sourceLabel;

  const categories = useMemo(() => getUniqueCategories(activeDatasetRows), [activeDatasetRows]);
  const groups = useMemo(
    () => getUniqueGroups(activeDatasetRows, categoryFilter),
    [activeDatasetRows, categoryFilter]
  );
  const seasons = useMemo(() => getUniqueSeasons(activeDatasetRows), [activeDatasetRows]);
  const periods = useMemo(() => getUniquePeriods(activeDatasetRows), [activeDatasetRows]);

  const filteredInternal = useMemo(() => {
    const base = filterRows(activeDatasetRows, {
      category: categoryFilter,
      group: groupFilter,
      season: seasonFilter,
      periodMonth: periodFilter,
      search: query,
    }).filter((r) => {
      if (abcFilter && r.abc !== abcFilter) return false;
      if (targetFilter === '1' && r.target !== 1) return false;
      if (targetFilter === '0' && r.target !== 0) return false;
      return true;
    });

    const mult = sortDir === 'desc' ? -1 : 1;
    return [...base].sort((a, b) => {
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      return (av - bv) * mult || a.id - b.id;
    });
  }, [
    activeDatasetRows,
    categoryFilter,
    groupFilter,
    seasonFilter,
    periodFilter,
    query,
    abcFilter,
    targetFilter,
    sortBy,
    sortDir,
  ]);

  const filteredExternal = useMemo(() => {
    const q = query.trim().toLowerCase();
    return externalRecords.filter((r) => {
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.ingredients.toLowerCase().includes(q) ||
        r.brand.toLowerCase().includes(q)
      );
    });
  }, [externalRecords, query]);

  const currentLength = effectiveScope === 'external' ? filteredExternal.length : filteredInternal.length;
  const totalPages = Math.max(1, Math.ceil(currentLength / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRowsInternal = useMemo(
    () => filteredInternal.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredInternal, safePage]
  );
  const pageRowsExternal = useMemo(
    () => filteredExternal.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredExternal, safePage]
  );

  const toggleSort = (field: SortField) => {
    setPage(1);
    if (sortBy === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  };

  const resetFilters = () => {
    setQuery('');
    setCategoryFilter('');
    setGroupFilter('');
    setSeasonFilter('');
    setPeriodFilter('');
    setAbcFilter('');
    setTargetFilter('all');
    setPage(1);
  };

  const handleExport = () => {
    if (effectiveScope === 'external') {
      exportRowsToXlsx(
        'vkuslab_vneshnie_analogi.xlsx',
        filteredExternal.map((r) => {
          const u = computeUnitPrices(r.price, r.packageSize, r.packageUnit);
          return {
            Источник: r.sourceName,
            Название: r.name,
            Бренд: r.brand,
            Категория: r.category,
            Фасовка: u.packageDisplay,
            Цена: r.price ?? '',
            Цена_за_100: u.per100Price !== null ? Math.round(u.per100Price) : '',
            Цена_базовая: u.perBasePrice !== null ? Math.round(u.perBasePrice) : '',
            Состав: r.ingredients,
            Ссылка: r.sourceUrl,
          };
        }),
        'Внешние_источники'
      );
      return;
    }

    exportRowsToXlsx(
      'vkuslab_tovary_analogi.xlsx',
      filteredInternal.map((r) => {
        const u = computeUnitPrices(r.price, r.packageSize, r.packageUnit);
        return {
          SKU_ID: r.id,
          Название: r.name,
          Категория: r.category,
          Группа: r.group,
          Фасовка: u.packageDisplay,
          Цена: Math.round(r.price),
          Цена_базовая: u.perBasePrice !== null ? Math.round(u.perBasePrice) : '',
          Выручка_90д: Math.round(r.revenue),
          Продажи_шт: r.quantity,
          Маржинальность_проц: Number((r.rate * 100).toFixed(1)),
          Магазинов: r.stores,
          Рейтинг: r.rating,
          ABC: r.abc,
          Источник: r.sourceName || sourceLabel,
        };
      }),
      'Товары_аналоги'
    );
  };

  return (
    <div className="space-y-4">
      <div className="border border-emerald-900/15 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-gray-900">Товары-аналоги и каталог базы</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Разделение фактических внутренних данных и внешних каталогов · Активный источник:{' '}
              <span className="font-medium text-gray-800">{activeDatasetName}</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded border border-gray-300 bg-[#FAF8F3] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setDatasetScope('active');
                  setPage(1);
                }}
                className={`rounded px-2.5 py-1 font-medium ${
                  effectiveScope === 'active'
                    ? 'bg-[#14533D] text-white'
                    : 'text-gray-700 hover:bg-white'
                }`}
              >
                Внутренняя БД ({formatInt(rows.length)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDatasetScope('external');
                  setPage(1);
                }}
                className={`rounded px-2.5 py-1 font-medium ${
                  effectiveScope === 'external'
                    ? 'bg-[#14533D] text-white'
                    : 'text-gray-700 hover:bg-white'
                }`}
              >
                Внешние ({formatInt(externalRecords.length)})
              </button>
              {comparisonDataset && (
                <button
                  type="button"
                  onClick={() => {
                    setDatasetScope('comparison');
                    setPage(1);
                  }}
                  className={`rounded px-2.5 py-1 font-medium ${
                    effectiveScope === 'comparison'
                      ? 'bg-[#14533D] text-white'
                      : 'text-gray-700 hover:bg-white'
                  }`}
                >
                  Сравнение ({formatInt(comparisonDataset.rows.length)})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={currentLength === 0}
              className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт XLSX
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск по названию, составу, категории..."
              className="w-full rounded border border-gray-300 bg-white py-2 pl-9 pr-3 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          {effectiveScope !== 'external' && (
            <>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setGroupFilter('');
                  setPage(1);
                }}
                className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900"
              >
                <option value="">Все категории ({categories.length})</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={groupFilter}
                onChange={(e) => {
                  setGroupFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900"
              >
                <option value="">Все группы ({groups.length})</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <select
                value={seasonFilter}
                onChange={(e) => {
                  setSeasonFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900"
              >
                <option value="">Все сезоны</option>
                {seasons.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={periodFilter}
                  onChange={(e) => {
                    setPeriodFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded border border-gray-300 bg-white px-2 py-2 text-xs text-gray-900"
                >
                  <option value="">Период</option>
                  {periods.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <select
                  value={abcFilter}
                  onChange={(e) => {
                    setAbcFilter(e.target.value as '' | AbcTier);
                    setPage(1);
                  }}
                  className="rounded border border-gray-300 bg-white px-2 py-2 text-xs text-gray-900"
                >
                  <option value="">ABC</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
              </div>
            </>
          )}
        </div>

        {effectiveScope === 'external' ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                  <th className="py-2 pr-3">Товар / Бренд</th>
                  <th className="py-2 px-2">Категория / Состав</th>
                  <th className="py-2 px-2 text-right">Фасовка</th>
                  <th className="py-2 px-2 text-right">Цена / Удельная цена</th>
                  <th className="py-2 pl-2 text-right">Источник</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {pageRowsExternal.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-gray-500">
                      Внешние записи не загружены. Перейдите в раздел «База данных» и обновите внешние источники.
                    </td>
                  </tr>
                ) : (
                  pageRowsExternal.map((ext) => {
                    const unit = computeUnitPrices(ext.price, ext.packageSize, ext.packageUnit);
                    return (
                      <tr key={ext.id} className="hover:bg-[#FAF8F3]">
                        <td className="min-w-[210px] py-2.5 pr-3">
                          <div className="flex items-start gap-2">
                            {ext.imageUrl && /^https?:\/\//i.test(ext.imageUrl) && (
                              <img
                                src={ext.imageUrl}
                                alt={ext.name}
                                loading="lazy"
                                className="h-9 w-9 shrink-0 rounded border border-gray-200 object-contain"
                              />
                            )}
                            <div>
                              <div className="font-semibold text-gray-900">{ext.name}</div>
                              <div className="text-[11px] text-gray-500">
                                {ext.brand || 'Бренд не указан'}
                                {ext.barcode ? ` · Штрихкод: ${ext.barcode}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="max-w-[300px] py-2.5 px-2 text-[11px] text-gray-600">
                          <div className="font-medium text-gray-800">{ext.category}</div>
                          <div className="truncate">{ext.ingredients || 'Состав не указан'}</div>
                          {ext.nutrition && (
                            <div className="truncate text-[10px] text-[#14533D]">{ext.nutrition}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700">
                          {unit.packageDisplay}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                          {ext.price !== null ? formatRubles(ext.price) : 'Цена не указана'}
                          {unit.perBasePrice !== null && (
                            <div className="text-[10px] text-[#14533D]">
                              {formatRubles(unit.perBasePrice)} {unit.perBaseLabel}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                          {ext.sourceUrl ? (
                            <a
                              href={ext.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[#14533D] hover:underline"
                            >
                              {ext.sourceName}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-gray-600">{ext.sourceName}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                  <th className="py-2 pr-3">Товар / категория / фасовка</th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('revenue')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Выручка 90 дн.
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('quantity')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Шт.
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('rate')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Маржа %
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Цена / за ед.
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('stores')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Точек
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('rating')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Рейтинг
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2 pl-2 text-center">ABC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {pageRowsInternal.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-xs text-gray-500">
                      {rows.length === 0
                        ? 'Недостаточно данных для достоверной оценки — загрузите таблицу в разделе «База данных».'
                        : 'По выбранным фильтрам в текущей базе товары не найдены.'}
                    </td>
                  </tr>
                ) : (
                  pageRowsInternal.map((sku) => {
                    const unit = computeUnitPrices(sku.price, sku.packageSize, sku.packageUnit);
                    return (
                      <tr
                        key={`${sku.id}-${sku.name}`}
                        onClick={() => onSelectSku(sku)}
                        className="cursor-pointer transition-colors hover:bg-[#ECFDF5]"
                      >
                        <td className="min-w-[230px] py-2.5 pr-3">
                          <div className="font-semibold text-gray-900">{sku.name}</div>
                          <div className="font-mono text-[11px] text-gray-500 tabular-nums">
                            {sku.category} · {sku.group} · Фасовка: {unit.packageDisplay}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-semibold text-gray-900 tabular-nums">
                          {formatMoney(sku.revenue)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatInt(sku.quantity)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatPercent(sku.rate)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatRubles(sku.price)}
                          {unit.per100Price !== null && (
                            <div className="text-[10px] text-[#14533D]">
                              {formatRubles(unit.per100Price)} {unit.per100Label}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatInt(sku.stores)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {sku.rating == null ? '—' : formatDec1(sku.rating)}
                        </td>
                        <td className="py-2.5 pl-2 text-center font-mono font-semibold text-gray-800">
                          {sku.abc}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 text-xs text-gray-600">
          <div className="font-mono tabular-nums">
            Страница {safePage} из {totalPages} · Всего: {formatInt(currentLength)}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 disabled:opacity-40 hover:bg-gray-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Назад
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 disabled:opacity-40 hover:bg-gray-50"
            >
              Вперёд <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
