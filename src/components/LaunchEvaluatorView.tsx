import { useMemo } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FlaskConical,
  Info,
  Link2,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  formatDec1,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getUniqueCategories,
  getUniqueGroups,
  getUniqueWays,
} from '../lib/analyticsEngine';
import { exportRowsToXlsx } from '../lib/tableParser';
import type {
  LaunchAnalysisResult,
  LaunchDecisionCode,
  LaunchInput,
  Season,
  SkuRecord,
} from '../types/launch';

interface LaunchEvaluatorViewProps {
  input: LaunchInput;
  activeRows: SkuRecord[];
  sourceLabel: string;
  analysisResult: LaunchAnalysisResult | null;
  onChangeInput: (next: LaunchInput) => void;
  onRunAnalysis: () => void;
  onSelectSku: (sku: SkuRecord) => void;
  onCopyTestLink: () => void;
  copiedLink: boolean;
}

const SEASONS: Season[] = ['зима', 'весна', 'лето', 'осень'];

const DECISION_STYLES: Record<LaunchDecisionCode, { border: string; bg: string; badge: string }> = {
  'РЕКОМЕНДУЕТСЯ ЗАПУСК': {
    border: 'border-emerald-300',
    bg: 'bg-emerald-50/80',
    badge: 'bg-[#14533D] text-white',
  },
  'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК': {
    border: 'border-emerald-200',
    bg: 'bg-[#FAF8F3]',
    badge: 'bg-emerald-700 text-white',
  },
  'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ': {
    border: 'border-amber-300',
    bg: 'bg-amber-50/70',
    badge: 'bg-amber-700 text-white',
  },
  'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК': {
    border: 'border-red-300',
    bg: 'bg-red-50/70',
    badge: 'bg-red-700 text-white',
  },
  'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ': {
    border: 'border-gray-300',
    bg: 'bg-gray-50',
    badge: 'bg-gray-700 text-white',
  },
};

export function LaunchEvaluatorView({
  input,
  activeRows,
  sourceLabel,
  analysisResult,
  onChangeInput,
  onRunAnalysis,
  onSelectSku,
  onCopyTestLink,
  copiedLink,
}: LaunchEvaluatorViewProps) {
  const categories = useMemo(() => getUniqueCategories(activeRows), [activeRows]);
  const groups = useMemo(() => getUniqueGroups(activeRows, input.category), [activeRows, input.category]);
  const ways = useMemo(
    () => getUniqueWays(activeRows, input.category, input.group),
    [activeRows, input.category, input.group]
  );

  const handleCategoryChange = (category: string) => {
    const nextGroups = getUniqueGroups(activeRows, category);
    const nextGroup = nextGroups[0] || '';
    const nextWays = getUniqueWays(activeRows, category, nextGroup);
    onChangeInput({
      ...input,
      category,
      group: nextGroup,
      way: nextWays[0] || '',
    });
  };

  const handleGroupChange = (group: string) => {
    const nextWays = getUniqueWays(activeRows, input.category, group);
    onChangeInput({
      ...input,
      group,
      way: nextWays.includes(input.way) ? input.way : nextWays[0] || '',
    });
  };

  const handleExportReport = () => {
    if (!analysisResult) return;
    exportRowsToXlsx(
      `vkuslab_analiz_${(analysisResult.inputSnapshot.name || 'novinka').slice(0, 24)}.xlsx`,
      analysisResult.comparisonRows.map((row) => ({
        Показатель: row.metric,
        Новинка: row.newProductValue,
        Медиана_аналогов: row.analogMedianValue,
        Решение: analysisResult.decision.code,
        База_данных: analysisResult.sourceLabel,
      })),
      'Отчёт_новинка'
    );
  };

  const plannedMarginPct =
    input.price > 0 && input.costPrice >= 0
      ? ((input.price - input.costPrice) / input.price) * 100
      : null;

  return (
    <div className="print-full grid grid-cols-1 gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
      <aside className="no-print border border-gray-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2 border-b border-gray-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Карточка новой новинки</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Справочники загружены из активной базы ({categories.length} кат.)
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeInput({
                ...input,
                name: '',
                description: '',
                targetAudience: '',
                competitiveAdvantages: '',
              })
            }
            className="text-xs font-medium text-[#14533D] hover:underline"
          >
            Очистить
          </button>
        </div>

        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onRunAnalysis();
          }}
        >
          <div>
            <label htmlFor="nl-name" className="block text-xs font-semibold text-gray-700">
              Название продукта *
            </label>
            <input
              id="nl-name"
              type="text"
              required
              value={input.name}
              onChange={(e) => onChangeInput({ ...input, name: e.target.value })}
              placeholder="Например: Комбуча облепиха-имбирь, 330 мл"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="nl-desc" className="block text-xs font-semibold text-gray-700">
              Описание и состав
            </label>
            <textarea
              id="nl-desc"
              rows={2}
              value={input.description}
              onChange={(e) => onChangeInput({ ...input, description: e.target.value })}
              placeholder="Ключевые ингредиенты, формат, вес/объём"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-800">Категория и группа</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#14533D]">
                <input
                  type="checkbox"
                  checked={input.useCustomCategory}
                  onChange={(e) => onChangeInput({ ...input, useCustomCategory: e.target.checked })}
                  className="accent-[#14533D]"
                />
                Новая категория вручную
              </label>
            </div>

            {input.useCustomCategory ? (
              <div className="mt-2.5 space-y-2">
                <input
                  type="text"
                  value={input.customCategory}
                  onChange={(e) => onChangeInput({ ...input, customCategory: e.target.value })}
                  placeholder="Введите новую категорию"
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                />
                <input
                  type="text"
                  value={input.customGroup}
                  onChange={(e) => onChangeInput({ ...input, customGroup: e.target.value })}
                  placeholder="Введите новую товарную группу"
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                />
              </div>
            ) : (
              <div className="mt-2.5 space-y-2">
                <div>
                  <label htmlFor="nl-cat" className="block text-[11px] font-medium text-gray-600">
                    Категория из базы
                  </label>
                  <select
                    id="nl-cat"
                    value={input.category}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                  >
                    {categories.length === 0 && <option value="">Нет категорий в базе</option>}
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="nl-grp" className="block text-[11px] font-medium text-gray-600">
                    Товарная группа
                  </label>
                  <select
                    id="nl-grp"
                    value={input.group}
                    onChange={(e) => handleGroupChange(e.target.value)}
                    className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                  >
                    <option value="">Любая группа в категории</option>
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                {ways.length > 0 && (
                  <div>
                    <label htmlFor="nl-way" className="block text-[11px] font-medium text-gray-600">
                      Направление / путь
                    </label>
                    <select
                      id="nl-way"
                      value={input.way}
                      onChange={(e) => onChangeInput({ ...input, way: e.target.value })}
                      className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                    >
                      <option value="">Любое</option>
                      {ways.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="nl-price" className="block text-xs font-semibold text-gray-700">
                Планируемая цена, ₽
              </label>
              <input
                id="nl-price"
                type="number"
                min={0}
                step="0.01"
                value={input.price || ''}
                onChange={(e) => onChangeInput({ ...input, price: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="nl-cost" className="block text-xs font-semibold text-gray-700">
                Себестоимость, ₽
              </label>
              <input
                id="nl-cost"
                type="number"
                min={0}
                step="0.01"
                value={input.costPrice || ''}
                onChange={(e) => onChangeInput({ ...input, costPrice: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900 tabular-nums"
              />
            </div>
          </div>

          {plannedMarginPct !== null && (
            <div className="font-mono text-[11px] text-gray-600 tabular-nums">
              Расчётная маржинальность единицы:{' '}
              <span className={`font-semibold ${plannedMarginPct >= 28 ? 'text-[#14533D]' : 'text-amber-700'}`}>
                {formatDec1(plannedMarginPct)}%
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="nl-season" className="block text-xs font-semibold text-gray-700">
                Сезон запуска
              </label>
              <select
                id="nl-season"
                value={input.season}
                onChange={(e) => onChangeInput({ ...input, season: e.target.value as Season })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
              >
                {SEASONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="nl-date" className="block text-xs font-semibold text-gray-700">
                План. дата запуска
              </label>
              <input
                id="nl-date"
                type="date"
                value={input.plannedLaunchDate}
                onChange={(e) => onChangeInput({ ...input, plannedLaunchDate: e.target.value })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="nl-stores" className="block text-xs font-semibold text-gray-700">
                План. магазинов
              </label>
              <input
                id="nl-stores"
                type="number"
                min={1}
                step={1}
                value={input.stores || ''}
                onChange={(e) => onChangeInput({ ...input, stores: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="nl-geo" className="block text-xs font-semibold text-gray-700">
                Регион
              </label>
              <input
                id="nl-geo"
                type="text"
                value={input.geo}
                onChange={(e) => onChangeInput({ ...input, geo: e.target.value })}
                placeholder="Москва и МО"
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="nl-aud" className="block text-xs font-semibold text-gray-700">
              Целевая аудитория
            </label>
            <input
              id="nl-aud"
              type="text"
              value={input.targetAudience}
              onChange={(e) => onChangeInput({ ...input, targetAudience: e.target.value })}
              placeholder="Например: сторонники ЗОЖ, семьи с детьми"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="nl-adv" className="block text-xs font-semibold text-gray-700">
              Конкурентные преимущества
            </label>
            <input
              id="nl-adv"
              type="text"
              value={input.competitiveAdvantages}
              onChange={(e) => onChangeInput({ ...input, competitiveAdvantages: e.target.value })}
              placeholder="Например: без сахара, чистый состав, локальный фермер"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>

          <button
            type="submit"
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded bg-[#14533D] px-4 py-2.5 text-xs font-bold tracking-wide text-white hover:bg-[#104231]"
          >
            <FlaskConical className="h-4 w-4" />
            ПРОАНАЛИЗИРОВАТЬ НОВИНКУ
          </button>
        </form>
      </aside>

      <section className="min-w-0 space-y-4">
        {!analysisResult ? (
          <div className="border border-dashed border-gray-300 bg-white p-10 text-center">
            <FlaskConical className="mx-auto h-8 w-8 text-[#14533D]" />
            <h3 className="mt-3 text-base font-semibold text-gray-900">Готово к анализу новинки</h3>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-gray-600">
              Заполните параметры слева и нажмите «ПРОАНАЛИЗИРОВАТЬ НОВИНКУ». Все расчёты будут выполнены строго по
              текущей загруженной базе ({sourceLabel}).
            </p>
            <button
              type="button"
              onClick={onRunAnalysis}
              className="mt-4 inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231]"
            >
              Запустить анализ по текущим параметрам
            </button>
          </div>
        ) : (
          <>
            {/* Top summary & sufficiency indicator */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
                <div>
                  <div className="text-[11px] font-medium text-gray-500">
                    Источник данных: {analysisResult.sourceLabel} · Проанализировано{' '}
                    {new Date(analysisResult.analyzedAt).toLocaleString('ru-RU')}
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-gray-900">
                    {analysisResult.inputSnapshot.name || 'Новая позиция'}
                  </h2>
                  <p className="mt-1 text-xs text-gray-600 tabular-nums">
                    {analysisResult.categoryAnalysis.categoryName} · {analysisResult.inputSnapshot.season} ·{' '}
                    {formatInt(analysisResult.inputSnapshot.stores)} тт ·{' '}
                    {formatRubles(analysisResult.inputSnapshot.price)} (себест.{' '}
                    {formatRubles(analysisResult.inputSnapshot.costPrice)})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className={`border px-2.5 py-1 text-xs font-semibold ${
                      analysisResult.sufficiency === 'Достаточно данных'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : analysisResult.sufficiency === 'Ограниченная выборка'
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-red-300 bg-red-50 text-red-900'
                    }`}
                  >
                    Достаточность: {analysisResult.sufficiency}
                  </div>
                  <button
                    type="button"
                    onClick={onCopyTestLink}
                    className="no-print inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-[#FAF8F3]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Link2 className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Скопировано' : 'Ссылка'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportReport}
                    className="no-print inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-[#FAF8F3]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Экспорт
                  </button>
                </div>
              </div>

              {/* 7.5 Final Decision Banner */}
              {(() => {
                const st = DECISION_STYLES[analysisResult.decision.code];
                return (
                  <div className={`mt-4 border p-4 ${st.border} ${st.bg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`px-2.5 py-1 text-xs font-bold tracking-wide ${st.badge}`}>
                        РЕШЕНИЕ: {analysisResult.decision.code}
                      </span>
                      <span className="text-[11px] text-gray-600">{analysisResult.sufficiencyDetail}</span>
                    </div>

                    {analysisResult.decision.contradictions.length > 0 && (
                      <div className="mt-3 border border-amber-300 bg-white/80 p-2.5 text-xs text-amber-950">
                        {analysisResult.decision.contradictions.map((c) => (
                          <div key={c} className="font-medium">
                            {c}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
                      <div>
                        <div className="text-xs font-bold text-gray-900">Почему:</div>
                        <ul className="mt-1.5 space-y-1 text-xs text-gray-700">
                          {analysisResult.decision.why.map((w) => (
                            <li key={w} className="flex items-start gap-1.5">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14533D]" />
                              <span>{w}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div>
                        <div className="text-xs font-bold text-gray-900">Риски:</div>
                        {analysisResult.decision.risks.length === 0 ? (
                          <p className="mt-1.5 text-xs text-gray-600">Критических рисков по базе не выявлено.</p>
                        ) : (
                          <ul className="mt-1.5 space-y-1 text-xs text-gray-700">
                            {analysisResult.decision.risks.slice(0, 4).map((r) => (
                              <li key={r} className="flex items-start gap-1.5">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                                <span>{r}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <div className="text-xs font-bold text-gray-900">Рекомендации:</div>
                        <ul className="mt-1.5 space-y-1 text-xs text-gray-700">
                          {analysisResult.decision.recommendations.map((rec) => (
                            <li key={rec} className="flex items-start gap-1.5">
                              <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14533D]" />
                              <span>{rec}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 7.1 Category Analysis + 7.3 Forecast with Ranges */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="border border-gray-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-gray-900">
                  Анализ категории «{analysisResult.categoryAnalysis.categoryName}»
                </h3>
                {!analysisResult.categoryAnalysis.existsInDb ? (
                  <div className="mt-3 border border-dashed border-gray-300 bg-[#FAF8F3] p-4 text-xs text-gray-600">
                    Категория отсутствует в загруженной базе данных. Выдуманные показатели не подставляются.
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Медианная выручка</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-gray-900 tabular-nums">
                        {formatMoney(analysisResult.categoryAnalysis.medianRevenue)}
                      </div>
                    </div>
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Средние продажи</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-gray-900 tabular-nums">
                        {formatInt(analysisResult.categoryAnalysis.meanQuantity)} шт.
                      </div>
                    </div>
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Медианная маржинальность</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-[#14533D] tabular-nums">
                        {formatPercent(analysisResult.categoryAnalysis.medianMarginRate)}
                      </div>
                    </div>
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Медианная цена</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-gray-900 tabular-nums">
                        {formatRubles(analysisResult.categoryAnalysis.medianPrice)}
                      </div>
                    </div>
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Успешные / слабые запуски</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-gray-900 tabular-nums">
                        {analysisResult.categoryAnalysis.successfulCount} / {analysisResult.categoryAnalysis.weakCount}{' '}
                        <span className="font-normal text-gray-500">
                          (из {analysisResult.categoryAnalysis.historicalCount})
                        </span>
                      </div>
                    </div>
                    <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                      <div className="text-[11px] text-gray-500">Уровень конкуренции</div>
                      <div className="mt-0.5 text-sm font-semibold text-gray-900">
                        {analysisResult.categoryAnalysis.competitionLevel} ({analysisResult.categoryAnalysis.groupCount}{' '}
                        гр.)
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="border border-gray-200 bg-white p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">Прогнозные диапазоны (P25 — P75)</h3>
                    <p className="mt-0.5 text-[11px] text-gray-500">{analysisResult.forecast.methodLabel}</p>
                  </div>
                  {analysisResult.forecast.mlProxyScore !== null && (
                    <div className="border border-emerald-200 bg-emerald-50 px-2 py-1 text-right">
                      <div className="text-[10px] text-emerald-800">ML-ориентир роста</div>
                      <div className="font-mono text-sm font-bold text-[#14533D] tabular-nums">
                        {formatPercent(analysisResult.forecast.mlProxyScore)}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  {[
                    {
                      label: 'Выручка 30 дней',
                      est: analysisResult.forecast.expectedRevenue30,
                      fmt: formatMoney,
                    },
                    {
                      label: 'Выручка 60 дней',
                      est: analysisResult.forecast.expectedRevenue60,
                      fmt: formatMoney,
                    },
                    {
                      label: 'Выручка 90 дней',
                      est: analysisResult.forecast.expectedRevenue90,
                      fmt: formatMoney,
                    },
                    {
                      label: 'Количество продаж (90 дн.)',
                      est: analysisResult.forecast.expectedQuantity,
                      fmt: (v: number | null) => (v == null ? '—' : `${formatInt(v)} шт.`),
                    },
                    {
                      label: 'Ожидаемая валовая прибыль',
                      est: analysisResult.forecast.expectedGrossProfit,
                      fmt: formatMoney,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-2 border-b border-gray-100 py-1.5"
                    >
                      <span className="text-gray-700">{item.label}</span>
                      <span className="font-mono font-semibold text-gray-900 tabular-nums">
                        {item.est.median == null
                          ? 'Нет данных'
                          : `${item.fmt(item.est.low)} — ${item.fmt(item.est.high)} (мед. ${item.fmt(
                              item.est.median
                            )})`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 8. Comparison with historical analogs */}
            <div className="border border-gray-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-gray-900">Сравнение с историческими продуктами</h3>
              <p className="mt-0.5 text-xs text-gray-500">
                Сопоставление параметров новой позиции с медианой исторических аналогов из активной базы.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                        <th className="py-2 pr-3">Показатель</th>
                        <th className="py-2 px-3 text-right">Новинка</th>
                        <th className="py-2 pl-3 text-right">Медиана аналогов</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {analysisResult.comparisonRows.map((r) => (
                        <tr key={r.metric}>
                          <td className="py-2.5 pr-3 font-medium text-gray-800">{r.metric}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#14533D] tabular-nums">
                            {r.newProductValue}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono text-gray-700 tabular-nums">
                            {r.analogMedianValue}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 border border-gray-200 bg-[#FAF8F3]/60 p-4">
                  <div className="text-xs font-semibold text-gray-800">График сравнения: Новинка vs Аналоги</div>
                  {analysisResult.comparisonRows.map((r) => {
                    const maxV = Math.max(r.newNumeric || 0, r.analogNumeric || 0, 1);
                    const newPct = r.newNumeric !== null ? Math.min(100, (Math.max(0, r.newNumeric) / maxV) * 100) : 0;
                    const anaPct =
                      r.analogNumeric !== null ? Math.min(100, (Math.max(0, r.analogNumeric) / maxV) * 100) : 0;
                    return (
                      <div key={r.metric} className="space-y-1 text-[11px]">
                        <div className="font-medium text-gray-700">{r.metric}</div>
                        <div className="grid grid-cols-[75px_1fr] items-center gap-2">
                          <span className="text-gray-500">Новинка</span>
                          <div className="h-2 bg-gray-200">
                            <div className="h-full bg-[#14533D]" style={{ width: `${newPct}%` }} />
                          </div>
                        </div>
                        <div className="grid grid-cols-[75px_1fr] items-center gap-2">
                          <span className="text-gray-500">Аналоги</span>
                          <div className="h-2 bg-gray-200">
                            <div className="h-full bg-gray-500" style={{ width: `${anaPct}%` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 7.4 Full risk checklist */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                <ShieldAlert className="h-4 w-4 text-[#14533D]" />
                Аудит рисков ({analysisResult.risks.length})
              </div>
              {analysisResult.risks.length === 0 ? (
                <p className="mt-2 text-xs text-emerald-800">
                  По всем 8 критериям проверки критических отклонений не обнаружено.
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {analysisResult.risks.map((r) => (
                    <div key={r.code} className="flex items-start gap-2 border border-gray-200 bg-[#FAF8F3]/50 p-3 text-xs">
                      {r.severity === 'high' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                      ) : r.severity === 'warn' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
                      )}
                      <div>
                        <div className="font-semibold text-gray-900">{r.title}</div>
                        <div className="mt-0.5 text-[11px] text-gray-600">{r.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 7.2 Real Historical Analogs (up to 10) */}
            <div className="border border-gray-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-gray-900">
                Найденные исторические аналоги ({analysisResult.analogs.length} из 10)
              </h3>
              <p className="mt-0.5 text-xs text-gray-500">
                Реальные товары из активной базы данных с учётом категории, группы, цены, себестоимости, сезона,
                описания и масштаба. Нажмите строку для подробной траектории.
              </p>

              {analysisResult.analogs.length === 0 ? (
                <div className="mt-3 border border-dashed border-gray-300 bg-[#FAF8F3] p-6 text-center text-xs text-gray-600">
                  Подходящих исторических аналогов в текущей загруженной базе не найдено.
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                        <th className="py-2 pr-3">Товар из базы / совпадения</th>
                        <th className="py-2 px-2 text-right">Цена</th>
                        <th className="py-2 px-2 text-right">Выручка 90 дн.</th>
                        <th className="py-2 px-2 text-right">Продажи</th>
                        <th className="py-2 px-2 text-right">Маржа %</th>
                        <th className="py-2 px-2 text-right">Точек</th>
                        <th className="py-2 pl-2 text-right">Сходство</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {analysisResult.analogs.map((sku) => (
                        <tr
                          key={sku.id}
                          onClick={() => onSelectSku(sku)}
                          className="cursor-pointer transition-colors hover:bg-emerald-50/50"
                        >
                          <td className="min-w-[220px] py-2.5 pr-3">
                            <div className="font-semibold text-gray-900">{sku.name}</div>
                            <div className="text-[11px] text-gray-500">
                              {sku.category} · {sku.group} ·{' '}
                              <span className="text-[#14533D]">
                                {sku.matchReasons.join(', ') || 'общий ориентир'}
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                            {formatRubles(sku.price)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-semibold text-gray-900 tabular-nums">
                            {formatMoney(sku.revenue)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                            {formatInt(sku.quantity)} шт.
                          </td>
                          <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                            {formatPercent(sku.rate)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                            {formatInt(sku.stores)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-2 text-right font-mono font-semibold text-[#14533D] tabular-nums">
                            {formatDec1(sku.similarityScore)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
