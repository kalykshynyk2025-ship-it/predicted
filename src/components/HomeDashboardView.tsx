import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  FlaskConical,
  Globe,
  Layers,
  Link2,
} from 'lucide-react';
import {
  aggregateByCategory,
  formatInt,
  formatMoney,
  formatPercent,
} from '../lib/analyticsEngine';
import type {
  DatabaseVersionRecord,
  ExternalSourceConfig,
  SavedAnalysisRecord,
} from '../types/launch';

interface HomeDashboardViewProps {
  activeVersion: DatabaseVersionRecord | null;
  comparisonCount: number | null;
  externalSources: ExternalSourceConfig[];
  savedAnalyses: SavedAnalysisRecord[];
  onNavigate: (tab: 'estimate' | 'database' | 'analytics' | 'categories' | 'history') => void;
  onConnectGoogleSheet: () => void;
}

export function HomeDashboardView({
  activeVersion,
  comparisonCount,
  externalSources,
  savedAnalyses,
  onNavigate,
  onConnectGoogleSheet,
}: HomeDashboardViewProps) {
  const rows = activeVersion?.rows || [];
  const topCategories = aggregateByCategory(rows).slice(0, 5);
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const successCount = rows.filter((r) => r.target === 1).length;
  const connectedExternal = externalSources.filter(
    (s) => s.status === 'connected' || s.status === 'available'
  );
  const externalRecordsTotal = externalSources.reduce((s, src) => s + (src.records?.length || 0), 0);

  const readinessStatus =
    rows.length >= 20
      ? { label: 'Готова к работе и прогнозам', ok: true }
      : rows.length > 0
      ? { label: 'Ограниченная выборка (< 20 SKU)', ok: false }
      : connectedExternal.length > 0
      ? { label: 'Подключены только внешние источники', ok: false }
      : { label: 'Недостаточно данных для оценки', ok: false };

  const formattedDate = activeVersion
    ? new Date(activeVersion.createdAt).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Не загружена';

  return (
    <div className="space-y-6">
      <div className="border border-emerald-900/15 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              ВкусЛаб · Лаборатория прогнозирования успешности новинок
            </div>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-gray-900">
              Платформа оценки запуска новых продуктов
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              Анализ строится исключительно на реальной загруженной таблице продаж и подключённых внешних источниках.
              Тестовые и вымышленные данные полностью исключены.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('estimate')}
              className="inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#114432]"
            >
              <FlaskConical className="h-4 w-4" />
              Анализ новинки
            </button>
            <button
              type="button"
              onClick={onConnectGoogleSheet}
              className="inline-flex items-center gap-2 rounded border border-[#14533D] bg-[#ECFDF5] px-4 py-2.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100"
            >
              <Link2 className="h-4 w-4" />
              Подключить Google Таблицу
            </button>
            <button
              type="button"
              onClick={() => onNavigate('database')}
              className="inline-flex items-center gap-2 rounded border border-gray-300 bg-white px-4 py-2.5 text-xs font-semibold text-gray-800 hover:bg-[#FAF8F3]"
            >
              <Database className="h-4 w-4 text-[#14533D]" />
              База данных и источники
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="border border-gray-200 bg-white p-4">
          <div className="text-xs font-medium text-gray-500">Загружено товаров (внутренняя БД)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-gray-900 tabular-nums">
            {formatInt(rows.length)}
          </div>
          <div className="mt-1 font-mono text-xs text-gray-500 tabular-nums">
            {activeVersion
              ? `Обработано строк файла: ${formatInt(activeVersion.totalUploadedRows)}`
              : 'Загрузите Excel / CSV для расчёта'}
          </div>
        </div>

        <div className="border border-gray-200 bg-white p-4">
          <div className="text-xs font-medium text-gray-500">Категории и группы</div>
          <div className="mt-1 font-mono text-2xl font-bold text-gray-900 tabular-nums">
            {formatInt(activeVersion?.categoriesCount || 0)}{' '}
            <span className="text-sm font-normal text-gray-500">кат.</span> /{' '}
            {formatInt(activeVersion?.groupsCount || 0)}{' '}
            <span className="text-sm font-normal text-gray-500">гр.</span>
          </div>
          <div className="mt-1 text-xs text-gray-500">Извлечены динамически из базы</div>
        </div>

        <div className="border border-gray-200 bg-white p-4">
          <div className="text-xs font-medium text-gray-500">Статус готовности аналитики</div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-bold">
            {readinessStatus.ok ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span className="text-emerald-800">{readinessStatus.label}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <span className="text-amber-800">{readinessStatus.label}</span>
              </>
            )}
          </div>
          <div className="mt-1 font-mono text-xs text-gray-500 tabular-nums">
            {activeVersion ? `Версия: v${activeVersion.versionNumber} · ${formattedDate}` : 'База не подключена'}
          </div>
        </div>

        <div className="border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Globe className="h-3.5 w-3.5 text-[#14533D]" />
            Внешние источники данных
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-gray-900 tabular-nums">
            {formatInt(connectedExternal.length)} <span className="text-sm font-normal text-gray-500">акт.</span> /{' '}
            {formatInt(externalRecordsTotal)} <span className="text-sm font-normal text-gray-500">зап.</span>
          </div>
          <div className="mt-1 truncate text-xs text-gray-500">
            {externalSources.length === 0
              ? 'Подключите открытые каталоги в разделе «База данных»'
              : `Всего настроено подключений: ${externalSources.length}`}
          </div>
        </div>

        <div className="border border-gray-200 bg-white p-4">
          <div className="text-xs font-medium text-gray-500">Совокупная выручка в базе</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#14533D] tabular-nums">
            {rows.length > 0 ? formatMoney(totalRevenue) : '—'}
          </div>
          <div className="mt-1 font-mono text-xs text-gray-500 tabular-nums">
            {rows.length > 0
              ? `Успешных / с ростом: ${formatPercent(successCount / rows.length)}`
              : 'Нет загруженных фактических продаж'}
          </div>
        </div>

        <div className="border border-gray-200 bg-white p-4">
          <div className="text-xs font-medium text-gray-500">Проведённые анализы и экспертные решения</div>
          <div className="mt-1 font-mono text-2xl font-bold text-gray-900 tabular-nums">
            {formatInt(savedAnalyses.length)}
          </div>
          <div className="mt-1 text-xs text-gray-500">
            {comparisonCount !== null
              ? `Набор сравнения загружен (${formatInt(comparisonCount)} SKU)`
              : `С экспертным решением: ${savedAnalyses.filter((a) => Boolean(a.expertAssessment)).length}`}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-gray-200 pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <Layers className="h-4 w-4 text-[#14533D]" />
              Топ-5 категорий активной базы
            </div>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#14533D] hover:underline"
            >
              Все категории <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {topCategories.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-xs text-gray-500">
                Недостаточно данных для достоверной оценки — загрузите таблицу в разделе «База данных».
              </p>
              <button
                type="button"
                onClick={() => onNavigate('database')}
                className="mt-3 rounded border border-[#14533D] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-50"
              >
                Загрузить данные
              </button>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-gray-200">
              {topCategories.map((c) => (
                <div key={c.category} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-gray-900">{c.category}</div>
                    <div className="font-mono text-[11px] text-gray-500 tabular-nums">
                      {formatInt(c.skuCount)} SKU · рост: {formatPercent(c.successShare)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-semibold text-gray-900">{formatMoney(c.totalRevenue)}</div>
                    <div className="text-[11px] text-emerald-800">маржа {formatPercent(c.medianMarginRate)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-gray-200 pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <BarChart3 className="h-4 w-4 text-[#14533D]" />
              Последние анализы новинок
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#14533D] hover:underline"
            >
              История анализов <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {savedAnalyses.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-xs text-gray-500">Вы ещё не запускали анализ новой новинки.</p>
              <button
                type="button"
                onClick={() => onNavigate('estimate')}
                className="mt-3 rounded border border-[#14533D] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-50"
              >
                Перейти к анализу новинки
              </button>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-gray-200">
              {savedAnalyses.slice(0, 5).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-gray-900">{item.input.name}</div>
                    <div className="truncate text-[11px] text-gray-500">
                      {item.result.categoryAnalysis.categoryName} · {item.datasetLabel}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-[11px] font-semibold text-[#14533D]">
                      {item.expertAssessment
                        ? `Менеджер: ${item.expertAssessment.managerDecision}`
                        : item.result.decision.code}
                    </div>
                    <div className="font-mono text-[10px] text-gray-400 tabular-nums">
                      {new Date(item.createdAt).toLocaleDateString('ru-RU')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
