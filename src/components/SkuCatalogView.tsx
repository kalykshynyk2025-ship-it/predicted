import { useMemo, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import {
  formatDec1,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getCategories,
} from '../lib/predictor';
import type { AbcTier, SkuRecord } from '../types/launch';

interface SkuCatalogViewProps {
  rows: SkuRecord[];
  onSelectSku: (sku: SkuRecord) => void;
}

type SortField = 'revenue' | 'rate' | 'stores' | 'rating';

const PAGE_SIZE = 25;

export function SkuCatalogView({ rows, onSelectSku }: SkuCatalogViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [abcFilter, setAbcFilter] = useState<'' | AbcTier>('');
  const [targetFilter, setTargetFilter] = useState<'all' | '1' | '0'>('all');
  const [sortBy, setSortBy] = useState<SortField>('revenue');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);

  const categories = useMemo(() => getCategories(rows), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (categoryFilter && r.category !== categoryFilter) return false;
      if (abcFilter && r.abc !== abcFilter) return false;
      if (targetFilter === '1' && r.target !== 1) return false;
      if (targetFilter === '0' && r.target !== 0) return false;
      if (q) {
        const hit =
          r.name.toLowerCase().includes(q) ||
          r.group.toLowerCase().includes(q) ||
          String(r.id).includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const mult = sortDir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => {
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      return (av - bv) * mult || a.id - b.id;
    });
  }, [rows, query, categoryFilter, abcFilter, targetFilter, sortBy, sortDir]);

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

  return (
    <div className="space-y-4">
      <div className="border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Каталог зрелых SKU (окно 90 дн. закрыто)</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              Активная база из {formatInt(rows.length)} позиций. Нажмите любую строку, чтобы открыть траекторию 30 → 60 → 90 дн.
            </p>
          </div>
          <div className="font-mono text-xs text-neutral-600 tabular-nums">
            Найдено: <span className="font-semibold text-neutral-900">{formatInt(filtered.length)}</span> из{' '}
            {formatInt(rows.length)}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px_130px_170px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск по названию, группе или ID SKU..."
              className="w-full rounded border border-neutral-300 bg-white py-2 pl-9 pr-3 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
          >
            <option value="">Все категории</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={abcFilter}
            onChange={(e) => {
              setAbcFilter(e.target.value as '' | AbcTier);
              setPage(1);
            }}
            className="rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
          >
            <option value="">Все классы ABC</option>
            <option value="A">Класс A</option>
            <option value="B">Класс B</option>
            <option value="C">Класс C</option>
          </select>

          <select
            value={targetFilter}
            onChange={(e) => {
              setTargetFilter(e.target.value as 'all' | '1' | '0');
              setPage(1);
            }}
            className="rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
          >
            <option value="all">Прирост 61–90: все</option>
            <option value="1">Есть прирост (1)</option>
            <option value="0">Нет прироста (0)</option>
          </select>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                <th className="py-2 pr-3">Товар / категория</th>
                <th className="py-2 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('revenue')}
                    className="inline-flex items-center gap-1 hover:text-neutral-900"
                  >
                    Выручка 90 дн.
                    <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('rate')}
                    className="inline-flex items-center gap-1 hover:text-neutral-900"
                  >
                    Маржа %
                    <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2 px-2 text-right">Цена прод.</th>
                <th className="py-2 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('stores')}
                    className="inline-flex items-center gap-1 hover:text-neutral-900"
                  >
                    Точек
                    <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('rating')}
                    className="inline-flex items-center gap-1 hover:text-neutral-900"
                  >
                    Рейтинг
                    <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2 px-2 text-center">ABC</th>
                <th className="py-2 pl-2 text-right">Прирост 61–90</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-neutral-500">
                    По выбранным фильтрам SKU не найдены.
                  </td>
                </tr>
              ) : (
                pageRows.map((sku) => (
                  <tr
                    key={sku.id}
                    onClick={() => onSelectSku(sku)}
                    className="cursor-pointer transition-colors hover:bg-teal-50/50"
                  >
                    <td className="min-w-[230px] py-2.5 pr-3">
                      <div className="font-medium text-neutral-900">{sku.name}</div>
                      <div className="font-mono text-[11px] text-neutral-500 tabular-nums">
                        SKU {sku.id} · {sku.category} · {sku.group}
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-medium text-neutral-900 tabular-nums">
                      {formatMoney(sku.revenue)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                      {formatPercent(sku.rate)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                      {formatRubles(sku.price)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                      {formatInt(sku.stores)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                      {sku.rating == null ? '—' : formatDec1(sku.rating)}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono font-semibold text-neutral-800">
                      {sku.abc}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-2 text-right font-semibold">
                      <span className={sku.target === 1 ? 'text-emerald-700' : 'text-amber-700'}>
                        {sku.target === 1 ? 'Есть' : 'Нет'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-neutral-200 pt-3 text-xs text-neutral-600">
          <div className="font-mono tabular-nums">
            Страница {safePage} из {totalPages}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 disabled:opacity-40 hover:bg-neutral-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Назад
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 disabled:opacity-40 hover:bg-neutral-50"
            >
              Вперёд <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
