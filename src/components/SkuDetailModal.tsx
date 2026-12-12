import { ArrowUpRight, CheckCircle2, X, AlertCircle } from 'lucide-react';
import { formatDec1, formatInt, formatMoney, formatPercent, formatRubles } from '../lib/predictor';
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

  const windows = [
    { label: '0–30 дней', value: sku.r30 },
    { label: '0–60 дней', value: sku.r60 },
    { label: '0–90 дней', value: sku.revenue },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sku-modal-title"
    >
      <div
        className="w-full max-w-2xl rounded-md border border-neutral-200 bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div>
            <div className="font-mono text-xs text-neutral-500 tabular-nums">
              SKU {sku.id} · {sku.date} · Сезон заведения: {sku.season}
            </div>
            <h3 id="sku-modal-title" className="mt-1 text-lg font-semibold text-neutral-900">
              {sku.name}
            </h3>
            <p className="mt-1 text-xs text-neutral-600">
              {sku.category} / {sku.group} / {sku.way}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-neutral-200 p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
            aria-label="Закрыть карточку SKU"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="border border-neutral-200 bg-neutral-50/70 p-3">
            <div className="text-[11px] text-neutral-500">Выручка 90 дн.</div>
            <div className="mt-1 font-mono text-base font-semibold text-neutral-900 tabular-nums">
              {formatMoney(sku.revenue)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">ABC-класс: {sku.abc}</div>
          </div>

          <div className="border border-neutral-200 bg-neutral-50/70 p-3">
            <div className="text-[11px] text-neutral-500">Валовая маржа</div>
            <div className="mt-1 font-mono text-base font-semibold text-neutral-900 tabular-nums">
              {formatMoney(sku.margin)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-neutral-600 tabular-nums">
              Доля: {formatPercent(sku.rate)}
            </div>
          </div>

          <div className="border border-neutral-200 bg-neutral-50/70 p-3">
            <div className="text-[11px] text-neutral-500">Охват и цена</div>
            <div className="mt-1 font-mono text-base font-semibold text-neutral-900 tabular-nums">
              {formatInt(sku.stores)} тт
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-neutral-600 tabular-nums">
              Цена прод.: {formatRubles(sku.price)}
            </div>
          </div>

          <div className="border border-neutral-200 bg-neutral-50/70 p-3">
            <div className="text-[11px] text-neutral-500">Рейтинг покупателей</div>
            <div className="mt-1 font-mono text-base font-semibold text-neutral-900 tabular-nums">
              {sku.rating == null ? '—' : formatDec1(sku.rating)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-neutral-600 tabular-nums">
              {formatInt(sku.ratings)} оц. · {formatInt(sku.reviews)} отз.
            </div>
          </div>
        </div>

        <div className="mt-5 border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-neutral-900">Накопление выручки по окнам</h4>
            <div className="flex items-center gap-1.5 text-xs font-medium">
              {sku.target === 1 ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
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
                <div key={w.label} className="grid grid-cols-[88px_1fr_92px] items-center gap-3 text-xs">
                  <span className="text-neutral-600">{w.label}</span>
                  <div className="h-2.5 overflow-hidden bg-neutral-100">
                    <div className="h-full bg-teal-700" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-right font-mono font-medium text-neutral-900 tabular-nums">
                    {formatMoney(w.value)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4">
          <span className="text-xs text-neutral-500">
            Данные из исторической когорты 2026 г. (окно 90 дн. закрыто).
          </span>
          <div className="flex items-center gap-2">
            {onUseAsTemplate && (
              <button
                type="button"
                onClick={() => {
                  onUseAsTemplate(sku);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded border border-teal-700 bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Взять параметры в ТЗ
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
