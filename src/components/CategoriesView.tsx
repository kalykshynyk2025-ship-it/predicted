import { useMemo, useState } from 'react';
import { ArrowRight, Layers, Search } from 'lucide-react';
import {
  aggregateByCategory,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getUniqueSeasons,
  median,
  mean,
  uniqueSorted,
} from '../lib/analyticsEngine';
import type { SkuRecord } from '../types/launch';

interface CategoriesViewProps {
  rows: SkuRecord[];
  sourceLabel: string;
  onAnalyzeCategory: (category: string, group?: string) => void;
}

export function CategoriesView({ rows, sourceLabel, onAnalyzeCategory }: CategoriesViewProps) {
  const [search, setSearch] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  const seasons = useMemo(() => getUniqueSeasons(rows), [rows]);

  const scopedRows = useMemo(
    () => (seasonFilter ? rows.filter((r) => r.season === seasonFilter) : rows),
    [rows, seasonFilter]
  );

  const categories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return aggregateByCategory(scopedRows).filter((c) =>
      q ? c.category.toLowerCase().includes(q) : true
    );
  }, [scopedRows, search]);

  const activeCategory =
    categories.find((c) => c.category === selectedCategory)?.category || categories[0]?.category || '';

  const groupsInActiveCategory = useMemo(() => {
    if (!activeCategory) return [];
    const catRows = scopedRows.filter((r) => r.category === activeCategory);
    return uniqueSorted(catRows.map((r) => r.group))
      .map((grp) => {
        const sub = catRows.filter((r) => r.group === grp);
        const successCount = sub.filter((r) => r.target === 1).length;
        return {
          group: grp,
          count: sub.length,
          medianRevenue: median(sub.map((r) => r.revenue)) ?? 0,
          meanQty: mean(sub.map((r) => r.quantity)) ?? 0,
          medianMarginRate: median(sub.map((r) => r.rate)) ?? 0,
          medianPrice: median(sub.map((r) => r.price)) ?? 0,
          successShare: sub.length > 0 ? successCount / sub.length : 0,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [scopedRows, activeCategory]);

  return (
    <div className="space-y-5">
      <div className="border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
          <div>
            <h2 className="text-base font-semibold text-gray-900">
              Категории и товарные группы ({categories.length})
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Сформированы автоматически из активной базы: {sourceLabel}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск категории..."
                className="w-48 rounded border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-[#14533D] focus:outline-none"
              />
            </div>
            <select
              value={seasonFilter}
              onChange={(e) => setSeasonFilter(e.target.value)}
              className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            >
              <option value="">Все сезоны</option>
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {categories.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-500">
            {rows.length === 0
              ? 'Недостаточно данных для достоверной оценки — загрузите таблицу в разделе «База данных».'
              : 'В загруженной базе нет категорий по выбранному фильтру.'}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1.15fr_1fr]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                    <th className="py-2 pr-3">Категория</th>
                    <th className="py-2 px-2 text-right">SKU</th>
                    <th className="py-2 px-2 text-right">Мед. выручка</th>
                    <th className="py-2 px-2 text-right">Маржа</th>
                    <th className="py-2 px-2 text-right">Мед. цена</th>
                    <th className="py-2 pl-2 text-right">Успех</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {categories.map((c) => {
                    const selected = c.category === activeCategory;
                    return (
                      <tr
                        key={c.category}
                        onClick={() => setSelectedCategory(c.category)}
                        className={`cursor-pointer transition-colors ${
                          selected ? 'bg-emerald-50/70 font-semibold' : 'hover:bg-[#FAF8F3]'
                        }`}
                      >
                        <td className="py-2.5 pr-3 text-gray-900">{c.category}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatInt(c.skuCount)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-gray-900 tabular-nums">
                          {formatMoney(c.medianRevenue)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                          {formatPercent(c.medianMarginRate)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                          {formatRubles(c.medianPrice)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono text-[#14533D] tabular-nums">
                          {formatPercent(c.successShare)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="border border-gray-200 bg-[#FAF8F3]/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <Layers className="h-4 w-4 text-[#14533D]" />
                  Группы в «{activeCategory}» ({groupsInActiveCategory.length})
                </div>
                <button
                  type="button"
                  onClick={() => onAnalyzeCategory(activeCategory)}
                  className="inline-flex items-center gap-1 rounded bg-[#14533D] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#114432]"
                >
                  Оценить новинку
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>

              {groupsInActiveCategory.length === 0 ? (
                <p className="py-6 text-center text-xs text-gray-500">Товарные группы не найдены.</p>
              ) : (
                <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {groupsInActiveCategory.map((g) => (
                    <div
                      key={g.group}
                      className="flex items-center justify-between gap-3 border border-gray-200 bg-white p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-gray-900">{g.group}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-gray-500 tabular-nums">
                          {formatInt(g.count)} SKU · цена {formatRubles(g.medianPrice)} · успех {formatPercent(g.successShare)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono font-semibold text-gray-900 tabular-nums">
                          {formatMoney(g.medianRevenue)}
                        </div>
                        <button
                          type="button"
                          onClick={() => onAnalyzeCategory(activeCategory, g.group)}
                          className="mt-0.5 text-[11px] font-semibold text-[#14533D] hover:underline"
                        >
                          В анализ ТЗ →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
