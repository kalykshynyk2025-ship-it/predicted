import { useMemo, useState } from 'react';
import { ArrowRight, Check, Info, Lock } from 'lucide-react';
import {
  DATA_DICTIONARY,
  formatDec1,
  formatInt,
  formatMoney,
  formatPercent,
  getCategorySummaries,
  median,
} from '../lib/predictor';
import type { AbcTier, DatasetFunnelStats, SkuRecord } from '../types/launch';

interface HistoricalAnalyticsViewProps {
  rows: SkuRecord[];
  funnel: DatasetFunnelStats;
  isCustomDataset: boolean;
  onSelectCategoryForEstimate: (category: string) => void;
}

type CategoryMetric = 'medianRevenue' | 'medianMarginRate' | 'targetShare';
type DictFilter = 'all' | 'pre' | 'post';

export function HistoricalAnalyticsView({
  rows,
  funnel,
  isCustomDataset,
  onSelectCategoryForEstimate,
}: HistoricalAnalyticsViewProps) {
  const [catMetric, setCatMetric] = useState<CategoryMetric>('medianRevenue');
  const [showAllCats, setShowAllCats] = useState(false);
  const [dictFilter, setDictFilter] = useState<DictFilter>('all');

  const categorySummaries = useMemo(() => getCategorySummaries(rows), [rows]);
  const visibleCats = useMemo(
    () => (showAllCats ? categorySummaries : categorySummaries.slice(0, 10)),
    [categorySummaries, showAllCats]
  );

  const maxCatVal = useMemo(() => {
    if (visibleCats.length === 0) return 1;
    return Math.max(...visibleCats.map((c) => c[catMetric]), 0.01);
  }, [visibleCats, catMetric]);

  const totals = useMemo(() => {
    const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
    const totalMargin = rows.reduce((s, r) => s + r.margin, 0);
    const medRate = median(rows.map((r) => r.rate));
    const negMarginCount = rows.filter((r) => r.margin < 0).length;
    const targetCount = rows.filter((r) => r.target === 1).length;

    const abc = (['A', 'B', 'C'] as AbcTier[]).map((tier) => {
      const subset = rows.filter((r) => r.abc === tier);
      const rev = subset.reduce((s, r) => s + r.revenue, 0);
      return {
        tier,
        count: subset.length,
        share: totalRev > 0 ? rev / totalRev : 0,
        rev,
      };
    });

    const seasons = (['зима', 'весна', 'лето', 'осень'] as const).map((season) => {
      const subset = rows.filter((r) => r.season === season);
      return {
        season,
        count: subset.length,
        medRevenue: median(subset.map((r) => r.revenue)) || 0,
      };
    });

    const scaleBuckets = [
      { label: '1–50 тт', min: 1, max: 50 },
      { label: '51–250 тт', min: 51, max: 250 },
      { label: '251–1000 тт', min: 251, max: 1000 },
      { label: '1001+ тт', min: 1001, max: Infinity },
    ].map((b) => {
      const subset = rows.filter((r) => r.stores >= b.min && r.stores <= b.max);
      return {
        label: b.label,
        count: subset.length,
        medRevPerStore: median(subset.map((r) => r.revenue / Math.max(1, r.stores))) || 0,
      };
    });

    return { totalRev, totalMargin, medRate, negMarginCount, targetCount, abc, seasons, scaleBuckets };
  }, [rows]);

  const maxSeasonRev = Math.max(...totals.seasons.map((s) => s.medRevenue), 1);
  const maxScaleRev = Math.max(...totals.scaleBuckets.map((s) => s.medRevPerStore), 1);

  const filteredDictionary = useMemo(() => {
    if (dictFilter === 'pre') return DATA_DICTIONARY.filter((d) => d.preLaunch);
    if (dictFilter === 'post') return DATA_DICTIONARY.filter((d) => !d.preLaunch);
    return DATA_DICTIONARY;
  }, [dictFilter]);

  const startedRatio = funnel.totalUploaded > 0 ? funnel.startedSales / funnel.totalUploaded : 0;
  const growthRatio = rows.length > 0 ? totals.targetCount / rows.length : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-neutral-200 bg-white p-4">
          <div className="text-xs font-medium text-neutral-500">Заведённые SKU</div>
          <div className="mt-1 font-mono text-2xl font-bold text-neutral-900 tabular-nums">
            {formatInt(funnel.totalUploaded)}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            {isCustomDataset ? 'Загружено из файлов пользователя' : 'Полная выгрузка novelty_launch_2026'}
          </div>
        </div>
        <div className="border border-neutral-200 bg-white p-4">
          <div className="text-xs font-medium text-neutral-500">Начались продажи</div>
          <div className="mt-1 font-mono text-2xl font-bold text-neutral-900 tabular-nums">
            {formatInt(funnel.startedSales)}
          </div>
          <div className="mt-1 font-mono text-xs text-neutral-500 tabular-nums">
            {formatPercent(startedRatio)} от заведённых SKU
          </div>
        </div>
        <div className="border border-neutral-200 bg-white p-4">
          <div className="text-xs font-medium text-neutral-500">Окно 90 дней закрыто</div>
          <div className="mt-1 font-mono text-2xl font-bold text-teal-800 tabular-nums">
            {formatInt(rows.length)}
          </div>
          <div className="mt-1 text-xs text-neutral-500">Зрелая база анализа и обучения</div>
        </div>
        <div className="border border-neutral-200 bg-white p-4">
          <div className="text-xs font-medium text-neutral-500">Прирост на 61–90-й день</div>
          <div className="mt-1 font-mono text-2xl font-bold text-teal-800 tabular-nums">
            {formatPercent(growthRatio)}
          </div>
          <div className="mt-1 font-mono text-xs text-neutral-500 tabular-nums">
            {formatInt(totals.targetCount)} / {formatInt(rows.length)} (прокси, не NSM)
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">Сравнение категорий</h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                Клик по категории перенесёт её в рабочее окно оценки ТЗ.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllCats((v) => !v)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              {showAllCats ? 'Показать топ-10' : `Все (${categorySummaries.length})`}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5 border-b border-neutral-200 pb-3">
            {[
              { id: 'medianRevenue' as const, label: 'Медиана выручки' },
              { id: 'medianMarginRate' as const, label: 'Маржинальность' },
              { id: 'targetShare' as const, label: 'Доля с приростом' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setCatMetric(m.id)}
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  catMetric === m.id
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-2.5">
            {visibleCats.map((c) => {
              const val = c[catMetric];
              const pct = Math.max(0, Math.min(100, (val / maxCatVal) * 100));
              const formatted =
                catMetric === 'medianRevenue' ? formatMoney(val) : formatPercent(val);
              return (
                <button
                  key={c.category}
                  type="button"
                  onClick={() => onSelectCategoryForEstimate(c.category)}
                  className="group grid w-full grid-cols-[minmax(120px,185px)_1fr_84px] items-center gap-3 text-left text-xs hover:text-teal-800"
                >
                  <span className="truncate font-medium text-neutral-800 group-hover:text-teal-800">
                    {c.category}{' '}
                    <span className="font-mono text-[11px] text-neutral-400 tabular-nums">({c.count})</span>
                  </span>
                  <div className="h-3 overflow-hidden bg-neutral-100">
                    <div className="h-full bg-teal-700 transition-all group-hover:bg-teal-600" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="inline-flex items-center justify-end gap-1 font-mono font-medium text-neutral-900 tabular-nums">
                    {formatted}
                    <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-5">
          <div className="border border-neutral-200 bg-white p-5">
            <h2 className="text-base font-semibold text-neutral-900">Структура ABC (90 дней)</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              Границы накопленной выручки 80% / 95% по всей зрелой выборке (n=2 064).
            </p>
            <div className="mt-4 space-y-3">
              {totals.abc.map((item) => (
                <div key={item.tier} className="grid grid-cols-[120px_1fr_70px] items-center gap-3 text-xs">
                  <span className="font-medium text-neutral-800">
                    Класс {item.tier}{' '}
                    <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                      · {formatInt(item.count)} SKU
                    </span>
                  </span>
                  <div className="h-3 overflow-hidden bg-neutral-100">
                    <div className="h-full bg-teal-700" style={{ width: `${item.share * 100}%` }} />
                  </div>
                  <span className="text-right font-mono font-semibold text-neutral-900 tabular-nums">
                    {formatPercent(item.share)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-neutral-200 pt-4">
              <div>
                <div className="text-[11px] text-neutral-500">Совокупная выручка (90 дн.)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-neutral-900 tabular-nums">
                  {formatDec1(totals.totalRev / 1_000_000_000)} млрд ₽
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500">Валовая маржа (margin_amt_90)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-neutral-900 tabular-nums">
                  {formatDec1(totals.totalMargin / 1_000_000_000)} млрд ₽
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500">Медианная маржинальность</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-teal-800 tabular-nums">
                  {formatPercent(totals.medRate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500">SKU с отрицательной маржой</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-amber-800 tabular-nums">
                  {formatInt(totals.negMarginCount)} SKU
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="border border-neutral-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-neutral-900">Сезон заведения (1С)</h3>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                По полю establishment_season. Осень n=1 — вывод невозможен.
              </p>
              <div className="mt-3 space-y-2.5">
                {totals.seasons.map((s) => (
                  <div key={s.season} className="grid grid-cols-[84px_1fr_76px] items-center gap-2 text-xs">
                    <span className="font-medium text-neutral-800">
                      {s.season}{' '}
                      <span className="font-mono text-[10px] text-neutral-400 tabular-nums">({s.count})</span>
                    </span>
                    <div className="h-2.5 bg-neutral-100">
                      <div
                        className="h-full bg-teal-700"
                        style={{ width: `${(s.medRevenue / maxSeasonRev) * 100}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] font-medium text-neutral-900 tabular-nums">
                      {formatMoney(s.medRevenue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-neutral-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-neutral-900">Фактический охват ТТ</h3>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                Медианная выручка на 1 точку (не причинная зависимость).
              </p>
              <div className="mt-3 space-y-2.5">
                {totals.scaleBuckets.map((b) => (
                  <div key={b.label} className="grid grid-cols-[100px_1fr_68px] items-center gap-2 text-xs">
                    <span className="font-medium text-neutral-800">
                      {b.label}{' '}
                      <span className="font-mono text-[10px] text-neutral-400 tabular-nums">({b.count})</span>
                    </span>
                    <div className="h-2.5 bg-neutral-100">
                      <div
                        className="h-full bg-teal-700"
                        style={{ width: `${(b.medRevPerStore / maxScaleRev) * 100}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] font-medium text-neutral-900 tabular-nums">
                      {formatMoney(b.medRevPerStore)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Словарь данных и контроль утечки (Data Leakage)</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              Разграничение полей из выгрузки: какие доступны до запуска на этапе ТЗ, а какие формируются только после
              старта продаж.
            </p>
          </div>
          <div className="flex gap-1.5">
            {[
              { id: 'all' as const, label: 'Все поля' },
              { id: 'pre' as const, label: 'До запуска (ТЗ)' },
              { id: 'post' as const, label: 'Пост-фактум (запрещены в ML)' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDictFilter(f.id)}
                className={`rounded border px-2.5 py-1 text-xs font-medium ${
                  dictFilter === f.id
                    ? 'border-neutral-900 bg-neutral-900 text-white'
                    : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                <th className="py-2 pr-4">Поле в выгрузке</th>
                <th className="py-2 px-3">Как считается</th>
                <th className="py-2 px-3">Доступность для пре-лонч ML</th>
                <th className="py-2 pl-3">Методическое пояснение</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {filteredDictionary.map((row) => (
                <tr key={row.field}>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] font-medium text-neutral-900">
                    {row.field}
                  </td>
                  <td className="min-w-[240px] py-2.5 px-3 text-neutral-700">{row.description}</td>
                  <td className="whitespace-nowrap py-2.5 px-3">
                    {row.preLaunch ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <Check className="h-3.5 w-3.5" /> До запуска (ТЗ)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                        <Lock className="h-3.5 w-3.5" /> Только пост-фактум
                      </span>
                    )}
                  </td>
                  <td className="min-w-[220px] py-2.5 pl-3 text-neutral-500">
                    <span className="inline-flex items-start gap-1">
                      <Info className="mt-0.5 h-3 w-3 shrink-0 text-neutral-400" />
                      {row.note}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
