import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Lock, ShieldAlert, TrendingUp } from 'lucide-react';
import { DATA_DICTIONARY, formatDec3, formatInt, formatPercent } from '../lib/analyticsEngine';
import type { ValidationSummary } from '../types/launch';

interface ModelAndPilotViewProps {
  validation: ValidationSummary;
  activeRowCount: number;
  sourceLabel: string;
}

type DictFilter = 'all' | 'pre' | 'post';

export function ModelAndPilotView({
  validation,
  activeRowCount,
  sourceLabel,
}: ModelAndPilotViewProps) {
  const [dictFilter, setDictFilter] = useState<DictFilter>('all');

  const approaches = [
    { name: 'Общая доля (базовый ориентир)', key: 'global' as const, data: validation.global },
    { name: 'Категория (сглаженная)', key: 'category' as const, data: validation.category },
    { name: 'Логистическая регрессия (ML)', key: 'model' as const, data: validation.model },
  ];

  const filteredDict = DATA_DICTIONARY.filter((d) =>
    dictFilter === 'all' ? true : dictFilter === 'pre' ? d.preLaunch : !d.preLaunch
  );

  const prePilotChecklist = [
    'Единое бизнес-правило успеха (North Star Metric): доля новинок, удержавшихся в основном ассортименте >90 дней.',
    'Плановые цена полки, себестоимость с НДС, количество торговых точек и доступность на полке, зафиксированные до запуска.',
    'Снимки категорий и товарных групп на дату подготовки ТЗ; исключение служебных и разовых промо-артикулов.',
    'Многолетняя история запусков для калибровки сезонности и журнал отклонённых на этапе ТЗ идей.',
  ];

  const pilotPhases = [
    {
      phase: 'Этап 1 · Теневое тестирование',
      duration: '4–6 недель',
      scope: 'Все новые ТЗ фиксируются в ВКУСЛАБ с пре-лонч параметрами и прогнозом без обязательного вмешательства в решение.',
      goal: 'Проверить отсутствие утечки данных и калибровку вероятностей на новых когортах.',
    },
    {
      phase: 'Этап 2 · Контролируемый пилот',
      duration: '90+ дней наблюдения',
      scope: 'Сравнение запусков, скорректированных по рекомендациям ВКУСЛАБ (цена/себестоимость/охват), с контрольной группой.',
      goal: 'Оценить прирост выживаемости новинок, валовой прибыли и сокращение убыточных запусков.',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-emerald-900/15 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-bold text-gray-900">
            <ShieldAlert className="h-4 w-4 text-[#14533D]" />
            Модель данных ВКУСЛАБ и защита от утечки
          </div>
          <p className="mt-2 text-xs leading-relaxed text-gray-700">
            Для пре-лонч прогнозирования используются только признаки, известные до выхода новинки на полку:
            категория, товарная группа, направление, плановая цена, себестоимость, сезон и охват. Пост-фактум показатели
            (фактическая выручка, рейтинг и отзывы) применяются только для поиска исторических аналогов и анализа рынка.
          </p>
          <div className="mt-4 border border-gray-200 bg-[#FAF8F3] p-3.5 text-xs">
            <div className="font-semibold text-gray-900">Прокси-цель на закрытом окне</div>
            <div className="mt-1 font-mono text-[11px] text-gray-800">
              (revenue_90 − revenue_60 &gt; 0,01 ₽) И (quantity_90 − quantity_60 &gt; 0)
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-gray-600">
              Если в загруженной таблице нет динамики 60→90 дн., система использует медиану выручки категории как базовый ориентир устойчивости.
            </p>
          </div>
        </div>

        <div className="border border-emerald-900/15 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-bold text-gray-900">
            <TrendingUp className="h-4 w-4 text-[#14533D]" />
            Хронологическая проверка на активной базе
          </div>
          <p className="mt-2 text-xs leading-relaxed text-gray-700">
            Источник: <span className="font-semibold text-gray-900">{sourceLabel || 'Не загружена'}</span> ({formatInt(activeRowCount)} SKU).{' '}
            {validation.splitLabel}.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="border border-gray-200 bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-gray-500">Train (обучение)</div>
              <div className="mt-1 font-mono text-lg font-bold text-gray-900 tabular-nums">
                {formatInt(validation.trainCount)}
              </div>
              <div className="text-[10px] text-gray-500">ранние SKU</div>
            </div>
            <div className="border border-gray-200 bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-gray-500">Test (отложенная)</div>
              <div className="mt-1 font-mono text-lg font-bold text-gray-900 tabular-nums">
                {formatInt(validation.testCount)}
              </div>
              <div className="text-[10px] text-gray-500">поздние SKU</div>
            </div>
            <div className="border border-gray-200 bg-[#ECFDF5] p-3">
              <div className="text-[11px] text-emerald-900">Тест: успешные</div>
              <div className="mt-1 font-mono text-lg font-bold text-[#14533D] tabular-nums">
                {formatInt(validation.testPos)}
              </div>
              <div className="font-mono text-[10px] text-emerald-800 tabular-nums">
                {validation.testCount > 0 ? formatPercent(validation.testPos / validation.testCount) : '—'}
              </div>
            </div>
            <div className="border border-gray-200 bg-white p-3">
              <div className="text-[11px] text-gray-500">Тест: слабые</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">
                {formatInt(validation.testNeg)}
              </div>
              <div className="font-mono text-[10px] text-gray-500 tabular-nums">
                {validation.testCount > 0 ? formatPercent(validation.testNeg / validation.testCount) : '—'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {!validation.sufficientForTesting ? (
        <div className="border border-amber-300 bg-amber-50/70 p-5 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="text-sm font-bold text-amber-900">
                Метрики качества модели не рассчитываются на текущей выборке
              </div>
              <p className="mt-1 leading-relaxed text-amber-900/90">
                {validation.insufficientReason ||
                  'Недостаточно записей или отсутствует разнообразие классов в отложенной выборке.'}
              </p>
              <p className="mt-1 text-[11px] text-amber-800">
                Чтобы избежать фиктивных оценок точности, таблицы ROC-AUC и матрица ошибок скрыты до загрузки достаточного объёма данных (≥ 20 SKU с обоими исходами).
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="border border-emerald-900/15 bg-white p-5">
          <h2 className="text-base font-bold text-gray-900">
            Сравнение подходов на отложенной когорте (n={formatInt(validation.testCount)})
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Метрики пересчитываются автоматически при каждой загрузке или переключении версии базы данных.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                  <th className="py-2 pr-4">Подход</th>
                  <th className="py-2 px-3 text-right">ROC-AUC ↑</th>
                  <th className="py-2 px-3 text-right">AP (PR-AUC) ↑</th>
                  <th className="py-2 px-3 text-right">Brier ↓</th>
                  <th className="py-2 px-3 text-right">Accuracy ↑</th>
                  <th className="py-2 px-3 text-right">Precision ↑</th>
                  <th className="py-2 px-3 text-right">Recall ↑</th>
                  <th className="py-2 pl-3 text-right">F1 ↑</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {approaches.map((row) => (
                  <tr key={row.key} className={row.key === 'model' ? 'bg-[#ECFDF5] font-semibold' : ''}>
                    <td className="py-2.5 pr-4 text-gray-900">{row.name}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.auc)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.ap)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.brier)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatPercent(row.data.accuracy)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatPercent(row.data.precision)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatPercent(row.data.recall)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono text-[#14533D] tabular-nums">
                      {formatDec3(row.data.f1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-gray-200 pt-4 md:grid-cols-3">
            {approaches.map((row) => {
              const [[tn, fp], [fn, tp]] = row.data.confusion;
              return (
                <div key={row.key} className="border border-gray-200 bg-[#FAF8F3] p-3">
                  <div className="text-xs font-semibold text-gray-800">{row.name}</div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                    <div className="border border-gray-200 bg-white px-2 py-1.5">
                      <span className="text-gray-500">TN (верно 0):</span>{' '}
                      <span className="font-semibold text-gray-900">{tn}</span>
                    </div>
                    <div className="border border-gray-200 bg-white px-2 py-1.5">
                      <span className="text-gray-500">FP (ложн. 1):</span>{' '}
                      <span className="font-semibold text-amber-800">{fp}</span>
                    </div>
                    <div className="border border-gray-200 bg-white px-2 py-1.5">
                      <span className="text-gray-500">FN (пропуск 1):</span>{' '}
                      <span className="font-semibold text-red-700">{fn}</span>
                    </div>
                    <div className="border border-gray-200 bg-white px-2 py-1.5">
                      <span className="text-gray-500">TP (верно 1):</span>{' '}
                      <span className="font-semibold text-emerald-800">{tp}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="border border-emerald-900/15 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">Словарь признаков (пре-лонч и пост-фактум)</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Разделение признаков для исключения утечки целевой переменной.
            </p>
          </div>
          <div className="flex items-center gap-1 text-xs">
            {(['all', 'pre', 'post'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setDictFilter(f)}
                className={`rounded px-2.5 py-1 font-medium ${
                  dictFilter === f
                    ? 'bg-[#14533D] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {f === 'all' ? 'Все' : f === 'pre' ? 'До запуска' : 'Пост-фактум'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                <th className="py-2 pr-3">Поле</th>
                <th className="py-2 px-3">Описание</th>
                <th className="py-2 px-3">Статус</th>
                <th className="py-2 pl-3">Применение</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredDict.map((d) => (
                <tr key={d.field}>
                  <td className="py-2 pr-3 font-mono font-semibold text-gray-900">{d.field}</td>
                  <td className="py-2 px-3 text-gray-700">{d.description}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    {d.preLaunch ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#14533D]">
                        Доступно до запуска
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                        <Lock className="h-3 w-3" /> Пост-фактум
                      </span>
                    )}
                  </td>
                  <td className="py-2 pl-3 text-gray-600">{d.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-emerald-900/15 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-bold text-gray-900">
            <ClipboardList className="h-4 w-4 text-[#14533D]" />
            Что необходимо до запуска пилота
          </div>
          <ul className="mt-3 space-y-2.5">
            {prePilotChecklist.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs leading-relaxed text-gray-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14533D]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border border-emerald-900/15 bg-white p-5">
          <h2 className="text-base font-bold text-gray-900">План проверки эффективности (Пилот)</h2>
          <div className="mt-3 space-y-3">
            {pilotPhases.map((p) => (
              <div key={p.phase} className="border border-gray-200 bg-[#FAF8F3] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-gray-900">{p.phase}</span>
                  <span className="font-mono text-[11px] font-semibold text-[#14533D]">{p.duration}</span>
                </div>
                <p className="mt-1.5 text-gray-700">{p.scope}</p>
                <p className="mt-1 text-[11px] text-gray-500">Цель: {p.goal}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
