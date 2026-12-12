import { ArrowUpRight, CheckCircle2, Clock, Database, RefreshCw } from 'lucide-react';
import { formatInt, formatMoney, formatPercent, formatRubles } from '../lib/analyticsEngine';
import type { DatabaseVersionRecord, LaunchInput, SavedAnalysisRecord } from '../types/launch';

interface HistoryViewProps {
  savedAnalyses: SavedAnalysisRecord[];
  versions: DatabaseVersionRecord[];
  activeVersionId: string;
  onRerunOnActiveDb: (input: LaunchInput) => void;
  onOpenSavedResult: (record: SavedAnalysisRecord) => void;
  onSwitchVersion: (versionId: string) => void;
}

export function HistoryView({
  savedAnalyses,
  versions,
  activeVersionId,
  onRerunOnActiveDb,
  onOpenSavedResult,
  onSwitchVersion,
}: HistoryViewProps) {
  return (
    <div className="space-y-5">
      <div className="border border-emerald-900/15 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">История анализов и экспертных оценок</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Системные расчёты и решения продуктовых менеджеров хранятся раздельно и доступны для пересчёта на новой БД.
            </p>
          </div>
          <span className="font-mono text-xs text-gray-600 tabular-nums">
            Всего записей: {savedAnalyses.length}
          </span>
        </div>

        {savedAnalyses.length === 0 ? (
          <div className="mt-4 border border-dashed border-gray-300 bg-[#FAF8F3] px-6 py-8 text-center">
            <Clock className="mx-auto h-7 w-7 text-gray-400" />
            <div className="mt-2 text-sm font-semibold text-gray-800">История анализов пуста</div>
            <p className="mt-1 text-xs text-gray-500">
              Перейдите в раздел «Анализ новинки» и нажмите «ПРОАНАЛИЗИРОВАТЬ НОВИНКУ», чтобы сохранить первый расчёт.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {savedAnalyses.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 bg-[#FAF8F3] p-4"
              >
                <div className="min-w-[260px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-gray-900">{item.input.name}</span>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-gray-800 border border-gray-300">
                      Система: {item.result.decision.code}
                    </span>
                    {item.expertAssessment && (
                      <span className="rounded bg-[#ECFDF5] border border-emerald-300 px-2 py-0.5 text-[11px] font-semibold text-[#14533D]">
                        Менеджер ({item.expertAssessment.action === 'confirmed' ? 'подтверждено' : 'изменено'}):{' '}
                        {item.expertAssessment.managerDecision}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                    <span>Категория: {item.result.categoryAnalysis.categoryName}</span>
                    <span>Фасовка: {item.result.inputUnitBreakdown?.packageDisplay || '—'}</span>
                    <span className="font-mono tabular-nums">Цена: {formatRubles(item.input.price)}</span>
                    <span className="font-mono tabular-nums">
                      Прогноз 90 дн.: {formatMoney(item.result.forecast.expectedRevenue90.median)}
                    </span>
                    <span className="font-mono tabular-nums">
                      Маржа: {formatPercent(item.result.forecast.expectedMarginRate)}
                    </span>
                  </div>
                  {item.expertAssessment && (
                    <div className="mt-1.5 border-l-2 border-[#14533D] pl-2.5 text-[11px] text-gray-700">
                      {item.expertAssessment.comment && <div>Комментарий: {item.expertAssessment.comment}</div>}
                      {item.expertAssessment.disagreementReasons && (
                        <div>Корректировка: {item.expertAssessment.disagreementReasons}</div>
                      )}
                      {item.expertAssessment.tastingResult && (
                        <div>Дегустация: {item.expertAssessment.tastingResult}</div>
                      )}
                      {item.expertAssessment.customAnalogs.length > 0 && (
                        <div>
                          Доп. аналогов менеджера: {item.expertAssessment.customAnalogs.length}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-1 text-[11px] text-gray-500">
                    База расчёта: {item.datasetLabel} ·{' '}
                    {new Date(item.createdAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenSavedResult(item)}
                    className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50"
                  >
                    Открыть отчёт
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRerunOnActiveDb(item.input)}
                    className="inline-flex items-center gap-1 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F2E]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Пересчитать на текущей БД
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border border-emerald-900/15 bg-white p-5">
        <div className="flex items-center gap-2 border-b border-gray-200 pb-3">
          <Database className="h-4 w-4 text-[#14533D]" />
          <h2 className="text-base font-bold text-gray-900">Журнал версий внутренней базы данных</h2>
        </div>

        {versions.length === 0 ? (
          <div className="mt-4 border border-dashed border-gray-300 bg-[#FAF8F3] p-6 text-center text-xs text-gray-500">
            Внутренняя база данных пока не загружена. Загрузите Excel/CSV во вкладке «База данных».
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-semibold text-gray-500">
                  <th className="py-2 pr-3">Версия / Источник</th>
                  <th className="py-2 px-3">Режим</th>
                  <th className="py-2 px-3 text-right">SKU</th>
                  <th className="py-2 px-3 text-right">Категорий / Групп</th>
                  <th className="py-2 px-3">Загружена</th>
                  <th className="py-2 pl-3 text-right">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {versions.map((v) => {
                  const isActive = v.id === activeVersionId;
                  return (
                    <tr key={v.id} className={isActive ? 'bg-[#ECFDF5]' : ''}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-gray-900">
                          v{v.versionNumber} · {v.label}
                        </div>
                        <div className="text-[11px] text-gray-500">{v.fileNames.join(', ')}</div>
                      </td>
                      <td className="py-2.5 px-3 text-gray-700">
                        {v.saveMode === 'replace'
                          ? 'Полная замена'
                          : v.saveMode === 'append'
                          ? 'Добавление'
                          : v.saveMode === 'update'
                          ? 'Обновление'
                          : 'Архив'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-gray-900 tabular-nums">
                        {formatInt(v.processedRowsCount)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-gray-700 tabular-nums">
                        {formatInt(v.categoriesCount)} / {formatInt(v.groupsCount)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-gray-600 tabular-nums">
                        {new Date(v.createdAt).toLocaleString('ru-RU')}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#14533D]">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Активна
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSwitchVersion(v.id)}
                            className="rounded border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-800 hover:bg-gray-50"
                          >
                            Сделать активной
                          </button>
                        )}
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
