import { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import {
  aggregateByCategory,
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
  median,
} from '../lib/analyticsEngine';
import { exportRowsToXlsx } from '../lib/tableParser';
import type { DatasetFunnelStats, SkuRecord } from '../types/launch';

interface AnalyticsDashboardViewProps {
  rows: SkuRecord[];
  funnel: DatasetFunnelStats;
  sourceLabel: string;
  onSelectSku: (sku: SkuRecord) => void;
}

type PeriodWindow = '90' | '60' | '30';
type DynamicsMode = 'cumulative' | 'incremental';
type LeaderMetric = 'revenue' | 'margin' | 'quantity' | 'rate';
type TopN = 10 | 20;

export function AnalyticsDashboardView({
  rows,
  funnel,
  sourceLabel,
  onSelectSku,
}: AnalyticsDashboardViewProps) {
  const [category, setCategory] = useState('');
  const [group, setGroup] = useState('');
  const [season, setSeason] = useState('');
  const [periodMonth, setPeriodMonth] = useState('');
  const [periodWindow, setPeriodWindow] = useState<PeriodWindow>('90');
  const [dynamicsMode, setDynamicsMode] = useState<DynamicsMode>('cumulative');
  const [leaderMetric, setLeaderMetric] = useState<LeaderMetric>('revenue');
  const [topN, setTopN] = useState<TopN>(10);
  const [hoveredText, setHoveredText] = useState<string | null>(null);

  const categories = useMemo(() => getUniqueCategories(rows), [rows]);
  const groups = useMemo(() => getUniqueGroups(rows, category), [rows, category]);
  const seasons = useMemo(() => getUniqueSeasons(rows), [rows]);
  const periods = useMemo(() => getUniquePeriods(rows), [rows]);

  const filtered = useMemo(
    () => filterRows(rows, { category, group, season, periodMonth }),
    [rows, category, group, season, periodMonth]
  );

  const getWindowRevenue = (r: SkuRecord) =>
    periodWindow === '30' ? r.r30 : periodWindow === '60' ? r.r60 : r.revenue;

  const getWindowQuantity = (r: SkuRecord) =>
    periodWindow === '30' ? r.q30 : periodWindow === '60' ? r.q60 : r.quantity;

  // Chart 1 & 2: Categories
  const categoryStats = useMemo(() => {
    const base = aggregateByCategory(filtered);
    return base.slice(0, 12);
  }, [filtered]);

  // Chart 3: Sales dynamics 30 / 60 / 90
  const dynamicsData = useMemo(() => {
    const med30 = median(filtered.map((r) => r.r30)) ?? 0;
    const med60 = median(filtered.map((r) => r.r60)) ?? 0;
    const med90 = median(filtered.map((r) => r.revenue)) ?? 0;
    const sum30 = filtered.reduce((s, r) => s + r.r30, 0);
    const sum60 = filtered.reduce((s, r) => s + r.r60, 0);
    const sum90 = filtered.reduce((s, r) => s + r.revenue, 0);

    if (dynamicsMode === 'cumulative') {
      return [
        { label: '0–30 дн.', med: med30, sum: sum30 },
        { label: '0–60 дн.', med: med60, sum: sum60 },
        { label: '0–90 дн.', med: med90, sum: sum90 },
      ];
    }
    return [
      { label: '1–30 дн.', med: med30, sum: sum30 },
      { label: '31–60 дн.', med: Math.max(0, med60 - med30), sum: Math.max(0, sum60 - sum30) },
      { label: '61–90 дн.', med: Math.max(0, med90 - med60), sum: Math.max(0, sum90 - sum60) },
    ];
  }, [filtered, dynamicsMode]);

  // Chart 4: Price vs Revenue scatter sample (up to 160 points stratified)
  const priceScatter = useMemo(() => {
    const valid = filtered.filter((r) => r.price > 0 && getWindowRevenue(r) > 0);
    const step = Math.max(1, Math.floor(valid.length / 160));
    return valid.filter((_, i) => i % step === 0).slice(0, 160);
  }, [filtered, periodWindow]);

  // Chart 5: Rating vs Demand
  const ratingPoints = useMemo(() => {
    const rated = filtered.filter((r) => r.rating !== null && r.rating > 0);
    const step = Math.max(1, Math.floor(rated.length / 160));
    return rated.filter((_, i) => i % step === 0).slice(0, 160);
  }, [filtered]);

  // Chart 6: Seasonality
  const seasonStats = useMemo(() => {
    const order = ['зима', 'весна', 'лето', 'осень'];
    const present = getUniqueSeasons(filtered);
    const ordered = [...order.filter((s) => present.includes(s)), ...present.filter((s) => !order.includes(s))];
    return ordered.map((s) => {
      const sub = filtered.filter((r) => r.season === s);
      return {
        season: s,
        count: sub.length,
        medRevenue: median(sub.map(getWindowRevenue)) ?? 0,
        medMargin: median(sub.map((r) => r.rate)) ?? 0,
      };
    });
  }, [filtered, periodWindow]);

  // Chart 7: Leaders
  const leaders = useMemo(() => {
    return [...filtered]
      .sort((a, b) => {
        const av =
          leaderMetric === 'revenue'
            ? getWindowRevenue(a)
            : leaderMetric === 'quantity'
            ? getWindowQuantity(a)
            : leaderMetric === 'margin'
            ? a.margin
            : a.rate;
        const bv =
          leaderMetric === 'revenue'
            ? getWindowRevenue(b)
            : leaderMetric === 'quantity'
            ? getWindowQuantity(b)
            : leaderMetric === 'margin'
            ? b.margin
            : b.rate;
        return bv - av;
      })
      .slice(0, topN);
  }, [filtered, leaderMetric, topN, periodWindow]);

  // Chart 8: Revenue vs Margin %
  const marginScatter = useMemo(() => {
    const valid = filtered.filter((r) => getWindowRevenue(r) > 0 && Number.isFinite(r.rate));
    const step = Math.max(1, Math.floor(valid.length / 160));
    return valid.filter((_, i) => i % step === 0).slice(0, 160);
  }, [filtered, periodWindow]);

  const handleExportFiltered = () => {
    exportRowsToXlsx(
      'vkuslab_analytics_export.xlsx',
      filtered.map((r) => ({
        ID: r.id,
        Название: r.name,
        Категория: r.category,
        Группа: r.group,
        Сезон: r.season,
        Цена: Math.round(r.price),
        Выручка_30: Math.round(r.r30),
        Выручка_60: Math.round(r.r60),
        Выручка_90: Math.round(r.revenue),
        Количество: r.quantity,
        Маржа_руб: Math.round(r.margin),
        Маржинальность_проц: Number((r.rate * 100).toFixed(1)),
        Магазины: r.stores,
        Рейтинг: r.rating ?? '',
        ABC: r.abc,
      })),
      'Аналитика'
    );
  };

  const maxCatRev = Math.max(...categoryStats.map((c) => c.totalRevenue), 1);
  const maxCatMedMargin = Math.max(...categoryStats.map((c) => Math.abs(c.medianMarginRate)), 0.05);
  const maxDynMed = Math.max(...dynamicsData.map((d) => d.med), 1);
  const maxSeasonRev = Math.max(...seasonStats.map((s) => s.medRevenue), 1);

  if (rows.length === 0) {
    return (
      <div className="border border-dashed border-gray-300 bg-white p-10 text-center">
        <div className="text-base font-semibold text-gray-900">
          Недостаточно данных для достоверной оценки
        </div>
        <p className="mx-auto mt-1.5 max-w-md text-xs text-gray-600">
          Во внутренней базе данных отсутствуют загруженные продажи. Загрузите Excel или CSV таблицу в разделе «База
          данных», чтобы графики построились на реальных показателях.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">
              Историческая аналитика и графики (8 визуализаций)
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">
              База: {sourceLabel} · Отобрано SKU:{' '}
              <span className="font-mono font-semibold text-gray-900 tabular-nums">{formatInt(filtered.length)}</span>{' '}
              из {formatInt(rows.length)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded border border-gray-200 bg-[#FAF8F3] p-0.5 text-xs">
              {(['30', '60', '90'] as PeriodWindow[]).map((pw) => (
                <button
                  key={pw}
                  type="button"
                  onClick={() => setPeriodWindow(pw)}
                  className={`rounded px-2.5 py-1 font-mono font-semibold ${
                    periodWindow === pw ? 'bg-[#14533D] text-white' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {pw} дн.
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportFiltered}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#FAF8F3] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт (.xlsx)
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setGroup('');
            }}
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            <option value="">Все категории ({categories.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            <option value="">Все товарные группы ({groups.length})</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={season}
            onChange={(e) => setSeason(e.target.value)}
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            <option value="">Все сезоны</option>
            {seasons.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value)}
            className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            <option value="">Все периоды (месяцы)</option>
            {periods.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setCategory('');
              setGroup('');
              setSeason('');
              setPeriodMonth('');
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-[#FAF8F3]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Сбросить фильтры
          </button>
        </div>

        {hoveredText && (
          <div className="mt-2.5 border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 font-mono text-xs text-emerald-950">
            {hoveredText}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border border-gray-200 bg-white p-3.5">
          <div className="text-[11px] text-gray-500">Всего строк в загрузке</div>
          <div className="mt-1 font-mono text-xl font-bold text-gray-900 tabular-nums">
            {formatInt(funnel.totalUploaded)}
          </div>
        </div>
        <div className="border border-gray-200 bg-white p-3.5">
          <div className="text-[11px] text-gray-500">Начали продажи</div>
          <div className="mt-1 font-mono text-xl font-bold text-gray-900 tabular-nums">
            {formatInt(funnel.startedSales)}
          </div>
        </div>
        <div className="border border-gray-200 bg-white p-3.5">
          <div className="text-[11px] text-gray-500">Отфильтровано SKU</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#14533D] tabular-nums">
            {formatInt(filtered.length)}
          </div>
        </div>
        <div className="border border-gray-200 bg-white p-3.5">
          <div className="text-[11px] text-gray-500">Выручка выборки ({periodWindow} дн.)</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#14533D] tabular-nums">
            {formatMoney(filtered.reduce((s, r) => s + getWindowRevenue(r), 0))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-600">
          По выбранным фильтрам в текущей базе нет данных для построения графиков. Сбросьте фильтры или выберите другую
          категорию.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* График 1. Выручка по категориям */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">1. Выручка по категориям (топ-12)</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Суммарная выручка, число SKU и медианная выручка в категории. Наведите на столбец для деталей.
            </p>
            <div className="mt-3 space-y-2">
              {categoryStats.map((c) => (
                <div
                  key={c.category}
                  onMouseEnter={() =>
                    setHoveredText(
                      `Категория «${c.category}»: выручка ${formatMoney(c.totalRevenue)} · ${c.skuCount} SKU · медиана ${formatMoney(c.medianRevenue)}`
                    )
                  }
                  onMouseLeave={() => setHoveredText(null)}
                  className="grid grid-cols-[minmax(110px,170px)_1fr_90px] items-center gap-2.5 text-xs"
                >
                  <span className="truncate font-medium text-gray-800">
                    {c.category} <span className="font-mono text-[10px] text-gray-400">({c.skuCount})</span>
                  </span>
                  <div className="h-3 overflow-hidden bg-gray-100">
                    <div
                      className="h-full bg-[#14533D]"
                      style={{ width: `${Math.max(2, (c.totalRevenue / maxCatRev) * 100)}%` }}
                    />
                  </div>
                  <span className="text-right font-mono font-semibold text-gray-900 tabular-nums">
                    {formatMoney(c.totalRevenue)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* График 2. Маржинальность по категориям */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">2. Маржинальность по категориям (медиана)</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Сравнение категорий по медианной валовой маржинальности (%).
            </p>
            <div className="mt-3 space-y-2">
              {[...categoryStats]
                .sort((a, b) => b.medianMarginRate - a.medianMarginRate)
                .map((c) => (
                  <div
                    key={c.category}
                    onMouseEnter={() =>
                      setHoveredText(
                        `Категория «${c.category}»: медианная маржа ${formatPercent(c.medianMarginRate)} · ср. цена ${formatRubles(c.medianPrice)}`
                      )
                    }
                    onMouseLeave={() => setHoveredText(null)}
                    className="grid grid-cols-[minmax(110px,170px)_1fr_64px] items-center gap-2.5 text-xs"
                  >
                    <span className="truncate font-medium text-gray-800">{c.category}</span>
                    <div className="h-3 overflow-hidden bg-gray-100">
                      <div
                        className={`h-full ${c.medianMarginRate >= 0 ? 'bg-emerald-600' : 'bg-red-600'}`}
                        style={{
                          width: `${Math.max(2, (Math.abs(c.medianMarginRate) / maxCatMedMargin) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="text-right font-mono font-semibold text-gray-900 tabular-nums">
                      {formatPercent(c.medianMarginRate)}
                    </span>
                  </div>
                ))}
            </div>
          </div>

          {/* График 3. Динамика продаж 30 / 60 / 90 дней */}
          <div className="border border-gray-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">3. Динамика продаж: 30 / 60 / 90 дней</h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  Раздельное отображение накопительного итога и интервального прироста.
                </p>
              </div>
              <div className="flex rounded border border-gray-200 bg-[#FAF8F3] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setDynamicsMode('cumulative')}
                  className={`rounded px-2 py-1 font-semibold ${
                    dynamicsMode === 'cumulative' ? 'bg-[#14533D] text-white' : 'text-gray-600'
                  }`}
                >
                  Накопительно
                </button>
                <button
                  type="button"
                  onClick={() => setDynamicsMode('incremental')}
                  className={`rounded px-2 py-1 font-semibold ${
                    dynamicsMode === 'incremental' ? 'bg-[#14533D] text-white' : 'text-gray-600'
                  }`}
                >
                  Прирост по интервалам
                </button>
              </div>
            </div>

            <svg viewBox="0 0 420 170" className="mt-4 h-44 w-full">
              {[0.25, 0.5, 0.75, 1].map((g) => (
                <line key={g} x1="45" x2="400" y1={140 - g * 110} y2={140 - g * 110} stroke="#E5E7EB" />
              ))}
              <polyline
                fill="none"
                stroke="#14533D"
                strokeWidth="2.5"
                points={dynamicsData
                  .map((d, i) => {
                    const x = 85 + i * 135;
                    const y = 140 - (d.med / maxDynMed) * 110;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
              {dynamicsData.map((d, i) => {
                const x = 85 + i * 135;
                const y = 140 - (d.med / maxDynMed) * 110;
                return (
                  <g
                    key={d.label}
                    onMouseEnter={() =>
                      setHoveredText(
                        `${d.label} (${dynamicsMode === 'cumulative' ? 'накопительно' : 'прирост'}): медиана ${formatMoney(d.med)} · сумма ${formatMoney(d.sum)}`
                      )
                    }
                    onMouseLeave={() => setHoveredText(null)}
                  >
                    <circle cx={x} cy={y} r="5" fill="#14533D" stroke="#FFFFFF" strokeWidth="2" />
                    <text x={x} y={Math.max(16, y - 10)} textAnchor="middle" fontSize="11" fill="#1F2937" fontWeight="600">
                      {formatMoney(d.med)}
                    </text>
                    <text x={x} y="160" textAnchor="middle" fontSize="11" fill="#4B5563">
                      {d.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* График 4. Цена и выручка */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">4. Цена и выручка ({periodWindow} дн.)</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Точечная диаграмма зависимости выручки от розничной цены ({priceScatter.length} точек).
            </p>
            {priceScatter.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-500">Нет положительных данных по цене и выручке.</div>
            ) : (
              (() => {
                const maxP = Math.max(...priceScatter.map((r) => r.price), 1);
                const maxR = Math.max(...priceScatter.map(getWindowRevenue), 1);
                return (
                  <svg viewBox="0 0 420 175" className="mt-3 h-44 w-full">
                    <line x1="40" y1="145" x2="405" y2="145" stroke="#9CA3AF" />
                    <line x1="40" y1="15" x2="40" y2="145" stroke="#9CA3AF" />
                    {priceScatter.map((r) => {
                      const cx = 44 + (r.price / maxP) * 355;
                      const cy = 142 - (getWindowRevenue(r) / maxR) * 120;
                      return (
                        <circle
                          key={r.id}
                          cx={cx}
                          cy={cy}
                          r="3.2"
                          fill="#14533D"
                          fillOpacity="0.65"
                          onClick={() => onSelectSku(r)}
                          onMouseEnter={() =>
                            setHoveredText(`${r.name}: цена ${formatRubles(r.price)} · выручка ${formatMoney(getWindowRevenue(r))}`)
                          }
                          onMouseLeave={() => setHoveredText(null)}
                          className="cursor-pointer"
                        />
                      );
                    })}
                    <text x="220" y="165" textAnchor="middle" fontSize="10" fill="#6B7280">
                      Цена, ₽ (до {formatRubles(maxP)})
                    </text>
                    <text x="45" y="12" fontSize="10" fill="#6B7280">
                      Выручка (до {formatMoney(maxR)})
                    </text>
                  </svg>
                );
              })()
            )}
          </div>

          {/* График 5. Рейтинг и спрос */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">5. Рейтинг покупателей и спрос</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Связь средней оценки товара с объёмом продаж в штуках ({periodWindow} дн.).
            </p>
            {ratingPoints.length === 0 ? (
              <div className="mt-4 border border-dashed border-gray-300 bg-[#FAF8F3] p-8 text-center text-xs text-gray-500">
                В загруженной выборке отсутствуют данные по покупательским рейтингам.
              </div>
            ) : (
              (() => {
                const minRat = Math.min(...ratingPoints.map((r) => r.rating || 5), 3);
                const maxRat = 5;
                const maxQ = Math.max(...ratingPoints.map(getWindowQuantity), 1);
                return (
                  <svg viewBox="0 0 420 175" className="mt-3 h-44 w-full">
                    <line x1="40" y1="145" x2="405" y2="145" stroke="#9CA3AF" />
                    <line x1="40" y1="15" x2="40" y2="145" stroke="#9CA3AF" />
                    {ratingPoints.map((r) => {
                      const normX = ((r.rating || minRat) - minRat) / Math.max(0.2, maxRat - minRat);
                      const cx = 44 + Math.max(0, Math.min(1, normX)) * 355;
                      const cy = 142 - (getWindowQuantity(r) / maxQ) * 120;
                      return (
                        <circle
                          key={r.id}
                          cx={cx}
                          cy={cy}
                          r="3.2"
                          fill="#047857"
                          fillOpacity="0.65"
                          onClick={() => onSelectSku(r)}
                          onMouseEnter={() =>
                            setHoveredText(
                              `${r.name}: рейтинг ${formatDec1(r.rating)} · продажи ${formatInt(getWindowQuantity(r))} шт.`
                            )
                          }
                          onMouseLeave={() => setHoveredText(null)}
                          className="cursor-pointer"
                        />
                      );
                    })}
                    <text x="220" y="165" textAnchor="middle" fontSize="10" fill="#6B7280">
                      Рейтинг ({formatDec1(minRat)} — 5,0)
                    </text>
                    <text x="45" y="12" fontSize="10" fill="#6B7280">
                      Продажи, шт. (до {formatInt(maxQ)})
                    </text>
                  </svg>
                );
              })()
            )}
          </div>

          {/* График 6. Сезонность */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">6. Сезонность запусков</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Сравнение медианной выручки ({periodWindow} дн.), числа SKU и маржинальности по сезонам.
            </p>
            <div className="mt-4 space-y-3">
              {seasonStats.map((s) => (
                <div
                  key={s.season}
                  onMouseEnter={() =>
                    setHoveredText(
                      `Сезон «${s.season}» (n=${s.count}): медианная выручка ${formatMoney(s.medRevenue)} · маржа ${formatPercent(s.medMargin)}`
                    )
                  }
                  onMouseLeave={() => setHoveredText(null)}
                  className="grid grid-cols-[110px_1fr_130px] items-center gap-2.5 text-xs"
                >
                  <span className="font-semibold capitalize text-gray-800">
                    {s.season} <span className="font-mono text-[11px] font-normal text-gray-500">({s.count})</span>
                  </span>
                  <div className="h-3 overflow-hidden bg-gray-100">
                    <div
                      className="h-full bg-[#14533D]"
                      style={{ width: `${Math.max(2, (s.medRevenue / maxSeasonRev) * 100)}%` }}
                    />
                  </div>
                  <span className="text-right font-mono font-medium text-gray-900 tabular-nums">
                    {formatMoney(s.medRevenue)} · {formatPercent(s.medMargin)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* График 7. Товары-лидеры */}
          <div className="border border-gray-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">7. Товары-лидеры (Топ-{topN})</h3>
                <p className="mt-0.5 text-xs text-gray-500">Нажмите на товар для детальной карточки 30/60/90.</p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <select
                  value={leaderMetric}
                  onChange={(e) => setLeaderMetric(e.target.value as LeaderMetric)}
                  className="rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="revenue">По выручке</option>
                  <option value="margin">По валовой прибыли</option>
                  <option value="quantity">По продажам (шт.)</option>
                  <option value="rate">По маржинальности %</option>
                </select>
                <button
                  type="button"
                  onClick={() => setTopN(topN === 10 ? 20 : 10)}
                  className="rounded border border-gray-300 bg-white px-2 py-1 font-mono font-semibold text-gray-700"
                >
                  Топ-{topN === 10 ? 20 : 10}
                </button>
              </div>
            </div>

            <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {leaders.map((sku, idx) => {
                const metricStr =
                  leaderMetric === 'revenue'
                    ? formatMoney(getWindowRevenue(sku))
                    : leaderMetric === 'margin'
                    ? formatMoney(sku.margin)
                    : leaderMetric === 'quantity'
                    ? `${formatInt(getWindowQuantity(sku))} шт.`
                    : formatPercent(sku.rate);
                return (
                  <button
                    key={sku.id}
                    type="button"
                    onClick={() => onSelectSku(sku)}
                    className="flex w-full items-center justify-between gap-2 border-b border-gray-100 py-1.5 text-left text-xs hover:bg-emerald-50/40"
                  >
                    <span className="truncate font-medium text-gray-900">
                      <span className="mr-1.5 font-mono text-[11px] text-gray-400">{idx + 1}.</span>
                      {sku.name}
                    </span>
                    <span className="shrink-0 font-mono font-semibold text-[#14533D] tabular-nums">{metricStr}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* График 8. Выручка и маржинальность */}
          <div className="border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-gray-900">8. Выручка и маржинальность (эффективность)</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Совместное распределение: выручка ({periodWindow} дн.) по X и маржинальность (%) по Y.
            </p>
            {marginScatter.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-500">Нет данных по маржинальности.</div>
            ) : (
              (() => {
                const maxR = Math.max(...marginScatter.map(getWindowRevenue), 1);
                const minRate = Math.min(...marginScatter.map((r) => r.rate), 0);
                const maxRate = Math.max(...marginScatter.map((r) => r.rate), 0.6);
                const span = Math.max(0.1, maxRate - minRate);
                return (
                  <svg viewBox="0 0 420 175" className="mt-3 h-44 w-full">
                    <line x1="40" y1="145" x2="405" y2="145" stroke="#9CA3AF" />
                    <line x1="40" y1="15" x2="40" y2="145" stroke="#9CA3AF" />
                    {marginScatter.map((r) => {
                      const cx = 44 + (getWindowRevenue(r) / maxR) * 355;
                      const cy = 142 - ((r.rate - minRate) / span) * 120;
                      return (
                        <circle
                          key={r.id}
                          cx={cx}
                          cy={cy}
                          r="3.2"
                          fill={r.rate >= 0.4 ? '#14533D' : r.rate >= 0.2 ? '#D97706' : '#DC2626'}
                          fillOpacity="0.7"
                          onClick={() => onSelectSku(r)}
                          onMouseEnter={() =>
                            setHoveredText(
                              `${r.name}: выручка ${formatMoney(getWindowRevenue(r))} · маржа ${formatPercent(r.rate)}`
                            )
                          }
                          onMouseLeave={() => setHoveredText(null)}
                          className="cursor-pointer"
                        />
                      );
                    })}
                    <text x="220" y="165" textAnchor="middle" fontSize="10" fill="#6B7280">
                      Выручка (до {formatMoney(maxR)})
                    </text>
                    <text x="45" y="12" fontSize="10" fill="#6B7280">
                      Маржинальность ({formatPercent(minRate)} — {formatPercent(maxRate)})
                    </text>
                  </svg>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}
