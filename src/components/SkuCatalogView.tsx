import { useMemo, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, RotateCcw, Search } from 'lucide-react';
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
import type { AbcTier, ComparisonDatasetRecord, SkuRecord } from '../types/launch';

interface SkuCatalogViewProps {
  rows: SkuRecord[];
  sourceLabel: string;
  comparisonDataset: ComparisonDatasetRecord | null;
  onSelectSku: (sku: SkuRecord) => void;
}

type SortField = 'revenue' | 'quantity' | 'rate' | 'price' | 'stores' | 'rating';

const PAGE_SIZE = 25;

export function SkuCatalogView({
  rows,
  sourceLabel,
  comparisonDataset,
  onSelectSku,
}: SkuCatalogViewProps) {
  const [datasetScope, setDatasetScope] = useState<'active' | 'comparison'>('active');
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

  const effectiveScope =
    datasetScope === 'comparison' && comparisonDataset ? 'comparison' : 'active';
  const activeDatasetRows =
    effectiveScope === 'comparison' && comparisonDataset ? comparisonDataset.rows : rows;
  const activeDatasetName =
    effectiveScope === 'comparison' && comparisonDataset
      ? `${comparisonDataset.label} (набор для сравнения)`
      : sourceLabel;

  const categories = useMemo(() => getUniqueCategories(activeDatasetRows), [activeDatasetRows]);
  const groups = useMemo(
    () => getUniqueGroups(activeDatasetRows, categoryFilter),
    [activeDatasetRows, categoryFilter]
  );
  const seasons = useMemo(() => getUniqueSeasons(activeDatasetRows), [activeDatasetRows]);
  const periods = useMemo(() => getUniquePeriods(activeDatasetRows), [activeDatasetRows]);

  const filtered = useMemo(() => {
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

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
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
    exportRowsToXlsx(
      'vkuslab_tovary_analogi.xlsx',
      filtered.map((r) => ({
        SKU_ID: r.id,
        Название: r.name,
        Категория: r.category,
        Группа: r.group,
        Направление: r.way,
        Сезон: r.season,
        Дата: r.date,
        Цена: Math.round(r.price),
        Себестоимость: r.costPrice !== null ? Math.round(r.costPrice) : null,
        Выручка_90д: Math.round(r.revenue),
        Продажи_шт: r.quantity,
        Маржа_руб: Math.round(r.margin),
        Маржинальность_проц: Number((r.rate * 100).toFixed(1)),
        Магазинов: r.stores,
        Рейтинг: r.rating,
        Отзывы: r.reviews,
        ABC: r.abc,
        Успех_61_90: r.target,
      })),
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
              Активный набор: <span className="font-medium text-gray-800">{activeDatasetName}</span> ·{' '}
              {formatInt(activeDatasetRows.length)} SKU. Нажмите любую строку для просмотра траектории 30 → 60 → 90 дн.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {comparisonDataset && (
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
                  Основная ({formatInt(rows.length)})
                </button>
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
              </div>
            )}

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
              disabled={filtered.length === 0}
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
              placeholder="Поиск по названию, категории, группе, ID..."
              className="w-full rounded border border-gray-300 bg-white py-2 pl-9 pr-3 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setGroupFilter('');
              setPage(1);
            }}
            className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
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
            className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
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
            className="rounded border border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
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
              className="rounded border border-gray-300 bg-white px-2 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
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
              className="rounded border border-gray-300 bg-white px-2 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            >
              <option value="">ABC</option>
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </select>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <div className="flex items-center gap-2">
            <span>Успешность (61–90 дн.):</span>
            {(['all', '1', '0'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setTargetFilter(val);
                  setPage(1);
                }}
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                  targetFilter === val
                    ? 'bg-[#14533D] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {val === 'all' ? 'Все' : val === '1' ? 'Есть прирост' : 'Слабые / нет прироста'}
              </button>
            ))}
          </div>
          <div className="font-mono tabular-nums">
            Найдено: <span className="font-semibold text-gray-900">{formatInt(filtered.length)}</span> из{' '}
            {formatInt(activeDatasetRows.length)}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                <th className="py-2 pr-3">Товар / категория</th>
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
                    Цена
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
                <th className="py-2 px-2 text-center">ABC</th>
                <th className="py-2 pl-2 text-right">Прирост</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-gray-500">
                    По выбранным фильтрам в текущей базе товары не найдены.
                  </td>
                </tr>
              ) : (
                pageRows.map((sku) => (
                  <tr
                    key={`${sku.id}-${sku.name}`}
                    onClick={() => onSelectSku(sku)}
                    className="cursor-pointer transition-colors hover:bg-[#ECFDF5]"
                  >
                    <td className="min-w-[230px] py-2.5 pr-3">
                      <div className="font-semibold text-gray-900">{sku.name}</div>
                      <div className="font-mono text-[11px] text-gray-500 tabular-nums">
                        SKU {sku.id} · {sku.category} · {sku.group} · {sku.season}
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
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                      {formatInt(sku.stores)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                      {sku.rating == null ? '—' : formatDec1(sku.rating)}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono font-semibold text-gray-800">
                      {sku.abc}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-2 text-right font-semibold">
                      <span className={sku.target === 1 ? 'text-emerald-800' : 'text-amber-700'}>
                        {sku.target === 1 ? 'Есть' : 'Нет'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 text-xs text-gray-600">
          <div className="font-mono tabular-nums">
            Страница {safePage} из {totalPages}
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
