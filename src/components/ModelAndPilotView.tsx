import { CheckCircle2, ClipboardList, ShieldAlert, TrendingUp } from 'lucide-react';
import { formatDec3, formatInt, formatPercent } from '../lib/predictor';
import type { ValidationSummary } from '../types/launch';

interface ModelAndPilotViewProps {
  validation: ValidationSummary;
  activeRowCount: number;
}

export function ModelAndPilotView({ validation, activeRowCount }: ModelAndPilotViewProps) {
  const approaches = [
    { name: 'Общая доля (базовый ориентир)', key: 'global' as const, data: validation.global },
    { name: 'Категория (сглаженная)', key: 'category' as const, data: validation.category },
    { name: 'Логистическая регрессия (ML)', key: 'model' as const, data: validation.model },
  ];

  const prePilotChecklist = [
    'Дата последней продажи или бинарный признак попадания в основной ассортимент после 90-го дня; единое бизнес-правило успеха (North Star Metric).',
    'Плановые цена полки, себестоимость с НДС, количество торговых точек, регионы и магазинодни (доступность на полке), зафиксированные до даты запуска.',
    'Исторические снимки категорий и товарных групп на дату формирования ТЗ; правила исключения служебных, сезонных и разовых SKU.',
    'Многолетняя история запусков для оценки сезонности и журнал отклонённых на этапе ТЗ идей.',
  ];

  const pilotPhases = [
    {
      phase: 'Этап 1 · Теневое тестирование',
      duration: '4–6 недель',
      scope: 'Все новые ТЗ записываются в систему ВКУСЛАБ с фиксацией пре-лонч параметров и оценки модели без влияния на решения менеджеров.',
      goal: 'Проверить отсутствие утечки данных, долю отказов модели от оценки и стабильность калибровки на новых когортах.',
    },
    {
      phase: 'Этап 2 · Контролируемый пилот',
      duration: '90+ дней наблюдения',
      scope: 'Сравнение сопоставимых групп менеджеров / запусков, использующих ВКУСЛАБ при подготовке ТЗ, с контрольной группой.',
      goal: 'Оценить реальный прирост доли SKU в основном ассортименте (>90 дней), чистую маржу, структуру ABC и сокращение времени подготовки ТЗ.',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <ShieldAlert className="h-4 w-4 text-teal-700" />
            Модель данных ВКУСЛАБ и пре-лонч ограничения
          </div>
          <p className="mt-2 text-xs leading-relaxed text-neutral-700">
            В основе платформы — модель с кодированием признаков, известных до запуска на этапе подготовки ТЗ:
            товарной категории, группы и направления. Пост-фактум показатели продаж, рейтинги и отзывы строго
            исключены из входа модели.
          </p>
          <div className="mt-4 border border-neutral-200 bg-neutral-50/70 p-3.5 text-xs">
            <div className="font-semibold text-neutral-900">Текущая прокси-цель (таргет MVP)</div>
            <div className="mt-1 font-mono text-[11px] text-neutral-800">
              (revenue_90 − revenue_60 &gt; 0,01 ₽) И (quantity_90 − quantity_60 &gt; 0)
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-600">
              Цель является временным прокси на закрытом 90-дневном окне, а не истинной North Star Metric (доля новинок
              в основном ассортименте &gt;90 дней после запуска).
            </p>
          </div>
        </div>

        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <TrendingUp className="h-4 w-4 text-teal-700" />
            Дизайн хронологической проверки
          </div>
          <p className="mt-2 text-xs leading-relaxed text-neutral-700">
            Разделение выполнено по времени без перемешивания будущих и прошлых SKU ({validation.splitLabel}).
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="border border-neutral-200 bg-neutral-50/70 p-3">
              <div className="text-[11px] text-neutral-500">Train (обучение)</div>
              <div className="mt-1 font-mono text-lg font-bold text-neutral-900 tabular-nums">
                {formatInt(validation.trainCount)}
              </div>
              <div className="text-[10px] text-neutral-500">исторический срез</div>
            </div>
            <div className="border border-neutral-200 bg-neutral-50/70 p-3">
              <div className="text-[11px] text-neutral-500">Test (отложенная)</div>
              <div className="mt-1 font-mono text-lg font-bold text-neutral-900 tabular-nums">
                {formatInt(validation.testCount)}
              </div>
              <div className="text-[10px] text-neutral-500">проверочная когорта</div>
            </div>
            <div className="border border-neutral-200 bg-neutral-50/70 p-3">
              <div className="text-[11px] text-neutral-500">Тест: есть прирост</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {formatInt(validation.testPos)}
              </div>
              <div className="font-mono text-[10px] text-neutral-500 tabular-nums">
                {formatPercent(validation.testCount > 0 ? validation.testPos / validation.testCount : 0)}
              </div>
            </div>
            <div className="border border-neutral-200 bg-white p-3">
              <div className="text-[11px] text-neutral-500">Тест: без прироста</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">
                {formatInt(validation.testNeg)}
              </div>
              <div className="font-mono text-[10px] text-neutral-500 tabular-nums">
                {formatPercent(validation.testCount > 0 ? validation.testNeg / validation.testCount : 0)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-neutral-200 bg-white p-5">
        <h2 className="text-base font-semibold text-neutral-900">
          Сравнение подходов на отложенной когорте (n={formatInt(validation.testCount)})
        </h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          Для интерактивной оценки в интерфейсе модель обучена на активной базе ({formatInt(activeRowCount)} зрелых
          SKU); показатели качества ниже рассчитаны строго на отложенной тестовой когорте.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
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
            <tbody className="divide-y divide-neutral-200">
              {approaches.map((row) => (
                <tr key={row.key} className={row.key === 'model' ? 'bg-teal-50/40 font-semibold' : ''}>
                  <td className="py-2.5 pr-4 text-neutral-900">{row.name}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.auc)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.ap)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatDec3(row.data.brier)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatPercent(row.data.accuracy)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatPercent(row.data.precision)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatPercent(row.data.recall)}</td>
                  <td className="py-2.5 pl-3 text-right font-mono text-teal-800 tabular-nums">
                    {formatDec3(row.data.f1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-neutral-200 pt-4 md:grid-cols-3">
          {approaches.map((row) => {
            const [[tn, fp], [fn, tp]] = row.data.confusion;
            return (
              <div key={row.key} className="border border-neutral-200 bg-neutral-50/50 p-3">
                <div className="text-xs font-semibold text-neutral-800">{row.name}</div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                  <div className="border border-neutral-200 bg-white px-2 py-1.5">
                    <span className="text-neutral-500">TN (верно 0):</span>{' '}
                    <span className="font-semibold text-neutral-900">{tn}</span>
                  </div>
                  <div className="border border-neutral-200 bg-white px-2 py-1.5">
                    <span className="text-neutral-500">FP (ложн. 1):</span>{' '}
                    <span className="font-semibold text-amber-800">{fp}</span>
                  </div>
                  <div className="border border-neutral-200 bg-white px-2 py-1.5">
                    <span className="text-neutral-500">FN (пропуск 1):</span>{' '}
                    <span className="font-semibold text-red-700">{fn}</span>
                  </div>
                  <div className="border border-neutral-200 bg-white px-2 py-1.5">
                    <span className="text-neutral-500">TP (верно 1):</span>{' '}
                    <span className="font-semibold text-emerald-700">{tp}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <ClipboardList className="h-4 w-4 text-teal-700" />
            Что необходимо до запуска пилота
          </div>
          <ul className="mt-3 space-y-2.5">
            {prePilotChecklist.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs leading-relaxed text-neutral-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border border-neutral-200 bg-white p-5">
          <h2 className="text-base font-semibold text-neutral-900">План проверки эффективности (Пилот)</h2>
          <div className="mt-3 space-y-3">
            {pilotPhases.map((p) => (
              <div key={p.phase} className="border border-neutral-200 bg-neutral-50/50 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-900">{p.phase}</span>
                  <span className="font-mono text-[11px] text-teal-800">{p.duration}</span>
                </div>
                <p className="mt-1.5 text-neutral-700">{p.scope}</p>
                <p className="mt-1 text-[11px] text-neutral-500">Цель: {p.goal}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 border-t border-neutral-200 pt-3 text-[11px] text-neutral-600">
            Ключевые метрики пилота: North Star Metric (&gt;90 дней в основном ассортименте), валовая/чистая маржа,
            распределение по ABC, длительность подготовки ТЗ и доля отказов модели от оценки.
          </div>
        </div>
      </div>
    </div>
  );
}
