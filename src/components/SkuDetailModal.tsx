import { AlertCircle, ArrowUpRight, CheckCircle2, X } from 'lucide-react';
import { formatDec1, formatInt, formatMoney, formatPercent, formatRubles } from '../lib/analyticsEngine';
import { computeUnitPrices } from '../lib/units';
import type { SkuRecord } from '../types/launch';

interface SkuDetailModalProps {
  sku: SkuRecord | null;
  onClose: () => void;
  onUseAsTemplate?: (sku: SkuRecord) => void;
}

export function SkuDetailModal({ sku, onClose, onUseAsTemplate }: SkuDetailModalProps) {
  if (!sku) return null;

  const delta61_90 = sku.revenue - sku.r60;
  const maxRev = Math.max(sku.revenue, sku.r60, sku.r30, 1);
  const unitInfo = computeUnitPrices(sku.price, sku.packageSize, sku.packageUnit);

  const windows = [
    { label: '0–30 дней', value: sku.r30, qty: sku.q30 },
    { label: '0–60 дней', value: sku.r60, qty: sku.q60 },
    { label: '0–90 дней', value: sku.revenue, qty: sku.quantity },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sku-modal-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-emerald-900/20 bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 pb-4">
          <div>
            <div className="font-mono text-xs text-gray-500 tabular-nums">
              SKU {sku.id} · {sku.date} · Сезон: {sku.season} · Источник: {sku.sourceName || 'Загруженная таблица'}
            </div>
            <h3 id="sku-modal-title" className="mt-1 text-lg font-bold text-gray-900">
              {sku.name}
            </h3>
            <p className="mt-1 text-xs text-gray-600">
              {sku.category} / {sku.group} / {sku.way} · Фасовка: {unitInfo.packageDisplay}
            </p>
            {(sku.ingredients || sku.description) && (
              <p className="mt-2 rounded bg-[#FAF8F3] px-2.5 py-1.5 text-xs text-gray-700">
                {sku.ingredients ? `Состав: ${sku.ingredients}` : sku.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            aria-label="Закрыть карточку SKU"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="border border-gray-200 bg-[#FAF8F3] p-3">
            <div className="text-[11px] text-gray-500">Выручка 90 дн.</div>
            <div className="mt-1 font-mono text-base font-bold text-gray-900 tabular-nums">
              {formatMoney(sku.revenue)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-gray-600 tabular-nums">
              {formatInt(sku.quantity)} шт. · ABC: {sku.abc}
            </div>
          </div>

          <div className="border border-gray-200 bg-[#FAF8F3] p-3">
            <div className="text-[11px] text-gray-500">Валовая маржа</div>
            <div className="mt-1 font-mono text-base font-bold text-gray-900 tabular-nums">
              {formatMoney(sku.margin)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-gray-600 tabular-nums">
              Доля: {formatPercent(sku.rate)}
            </div>
          </div>

          <div className="border border-gray-200 bg-[#FAF8F3] p-3">
            <div className="text-[11px] text-gray-500">Цена и единица</div>
            <div className="mt-1 font-mono text-base font-bold text-gray-900 tabular-nums">
              {formatRubles(sku.price)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#14533D] tabular-nums">
              {unitInfo.per100Price !== null
                ? `${formatRubles(unitInfo.per100Price)} ${unitInfo.per100Label}`
                : unitInfo.perBasePrice !== null
                ? `${formatRubles(unitInfo.perBasePrice)} ${unitInfo.perBaseLabel}`
                : `${formatInt(sku.stores)} тт`}
            </div>
          </div>

          <div className="border border-gray-200 bg-[#FAF8F3] p-3">
            <div className="text-[11px] text-gray-500">Охват и рейтинг</div>
            <div className="mt-1 font-mono text-base font-bold text-gray-900 tabular-nums">
              {formatInt(sku.stores)} тт
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-gray-600 tabular-nums">
              Рейт.: {sku.rating == null ? '—' : formatDec1(sku.rating)} · {formatInt(sku.reviews)} отз.
            </div>
          </div>
        </div>

        <div className="mt-5 border border-gray-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-gray-900">Накопление выручки и объёма по окнам</h4>
            <div className="flex items-center gap-1.5 text-xs font-medium">
              {sku.target === 1 ? (
                <span className="inline-flex items-center gap-1 text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Прирост 61–90 дн.: +{formatMoney(delta61_90)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Без прироста на 61–90 дн. ({formatMoney(delta61_90)})
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            {windows.map((w) => {
              const pct = Math.max(0, Math.min(100, (w.value / maxRev) * 100));
              return (
                <div key={w.label} className="grid grid-cols-[88px_1fr_145px] items-center gap-3 text-xs">
                  <span className="text-gray-600">{w.label}</span>
                  <div className="h-2.5 overflow-hidden bg-gray-100">
                    <div className="h-full bg-[#14533D]" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-right font-mono font-medium text-gray-900 tabular-nums">
                    {formatMoney(w.value)} ({formatInt(w.qty)} шт.)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4">
          <span className="text-xs text-gray-500">
            Фактическая запись из активной БД ({sku.sourceName || 'Загруженная таблица'}).
          </span>
          <div className="flex items-center gap-2">
            {onUseAsTemplate && (
              <button
                type="button"
                onClick={() => {
                  onUseAsTemplate(sku);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F2E]"
              >
                Взять параметры в ТЗ
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
