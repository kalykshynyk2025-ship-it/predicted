import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FlaskConical,
  Globe,
  Info,
  Link2,
  Plus,
  Scale,
  ShieldAlert,
  Trash2,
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
import { ALL_MEASURE_UNITS, computeUnitPrices } from '../lib/units';
import type {
  AnalogClassification,
  CustomManagerAnalog,
  ExpertAssessmentRecord,
  ExternalSourceConfig,
  LaunchAnalysisResult,
  LaunchDecisionCode,
  LaunchInput,
  MeasureUnit,
  Season,
  SkuRecord,
} from '../types/launch';

interface LaunchEvaluatorViewProps {
  input: LaunchInput;
  activeRows: SkuRecord[];
  sourceLabel: string;
  externalSources: ExternalSourceConfig[];
  useExternalInAnalysis: boolean;
  isAnalyzing: boolean;
  analysisResult: LaunchAnalysisResult | null;
  currentAnalysisId: string | null;
  existingExpertAssessment?: ExpertAssessmentRecord;
  onChangeInput: (next: LaunchInput) => void;
  onToggleUseExternal: (enabled: boolean) => void;
  onRunAnalysis: () => void;
  onSelectSku: (sku: SkuRecord) => void;
  onSaveExpertAssessment: (assessment: Omit<ExpertAssessmentRecord, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onCopyTestLink: () => void;
  copiedLink: boolean;
}

const SEASONS: Season[] = ['зима', 'весна', 'лето', 'осень'];

const ALL_DECISIONS: LaunchDecisionCode[] = [
  'РЕКОМЕНДУЕТСЯ ЗАПУСК',
  'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК',
  'НЕОБХОДИМО ИЗМЕНИТЬ ПАРАМЕТРЫ',
  'НЕ РЕКОМЕНДУЕТСЯ ЗАПУСК',
  'НЕДОСТАТОЧНО ДАННЫХ ДЛЯ РЕКОМЕНДАЦИИ',
];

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

const CLASS_BADGES: Record<AnalogClassification, { label: string; cls: string }> = {
  direct: { label: 'Прямой аналог', cls: 'bg-[#ECFDF5] text-[#14533D] border-emerald-300' },
  indirect: { label: 'Косвенный аналог', cls: 'bg-amber-50 text-amber-900 border-amber-300' },
  trend: { label: 'Рыночный тренд', cls: 'bg-gray-100 text-gray-700 border-gray-300' },
};

export function LaunchEvaluatorView({
  input,
  activeRows,
  sourceLabel,
  externalSources,
  useExternalInAnalysis,
  isAnalyzing,
  analysisResult,
  currentAnalysisId,
  existingExpertAssessment,
  onChangeInput,
  onToggleUseExternal,
  onRunAnalysis,
  onSelectSku,
  onSaveExpertAssessment,
  onCopyTestLink,
  copiedLink,
}: LaunchEvaluatorViewProps) {
  const categories = useMemo(() => getUniqueCategories(activeRows), [activeRows]);
  const groups = useMemo(() => getUniqueGroups(activeRows, input.category), [activeRows, input.category]);
  const ways = useMemo(
    () => getUniqueWays(activeRows, input.category, input.group),
    [activeRows, input.category, input.group]
  );

  const enabledExternalCount = externalSources.filter((s) => s.enabled).length;

  // Manager expert assessment local form state synced to current analysis
  const [expertAction, setExpertAction] = useState<'confirmed' | 'overridden'>('confirmed');
  const [managerDecision, setManagerDecision] = useState<LaunchDecisionCode>(
    'РЕКОМЕНДУЕТСЯ ТЕСТОВЫЙ ЗАПУСК'
  );
  const [comment, setComment] = useState('');
  const [disagreementReasons, setDisagreementReasons] = useState('');
  const [tastingResult, setTastingResult] = useState('');
  const [testSalesNotes, setTestSalesNotes] = useState('');
  const [customAnalogs, setCustomAnalogs] = useState<CustomManagerAnalog[]>([]);
  const [newAnalogName, setNewAnalogName] = useState('');
  const [newAnalogPrice, setNewAnalogPrice] = useState('');
  const [newAnalogSize, setNewAnalogSize] = useState('');
  const [newAnalogUnit, setNewAnalogUnit] = useState<MeasureUnit>('г');
  const [newAnalogSource, setNewAnalogSource] = useState('');
  const [newAnalogNote, setNewAnalogNote] = useState('');
  const [expertSavedNotice, setExpertSavedNotice] = useState(false);

  useEffect(() => {
    if (existingExpertAssessment) {
      setExpertAction(existingExpertAssessment.action);
      setManagerDecision(existingExpertAssessment.managerDecision);
      setComment(existingExpertAssessment.comment);
      setDisagreementReasons(existingExpertAssessment.disagreementReasons);
      setTastingResult(existingExpertAssessment.tastingResult);
      setTestSalesNotes(existingExpertAssessment.testSalesNotes);
      setCustomAnalogs(existingExpertAssessment.customAnalogs || []);
    } else if (analysisResult) {
      setExpertAction('confirmed');
      setManagerDecision(analysisResult.decision.code);
      setComment('');
      setDisagreementReasons('');
      setTastingResult('');
      setTestSalesNotes('');
      setCustomAnalogs([]);
    }
    setExpertSavedNotice(false);
  }, [currentAnalysisId, existingExpertAssessment, analysisResult?.decision.code]);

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
        Решение_системы: analysisResult.decision.code,
        Решение_менеджера: existingExpertAssessment?.managerDecision || '',
        База_данных: analysisResult.sourceLabel,
      })),
      'Отчёт_новинка'
    );
  };

  const handleAddCustomAnalog = () => {
    if (!newAnalogName.trim()) return;
    const item: CustomManagerAnalog = {
      id: `ca-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: newAnalogName.trim(),
      price: newAnalogPrice ? Number(newAnalogPrice) : null,
      packageSize: newAnalogSize ? Number(newAnalogSize) : null,
      packageUnit: newAnalogUnit,
      source: newAnalogSource.trim(),
      note: newAnalogNote.trim(),
    };
    setCustomAnalogs((prev) => [...prev, item]);
    setNewAnalogName('');
    setNewAnalogPrice('');
    setNewAnalogSize('');
    setNewAnalogSource('');
    setNewAnalogNote('');
  };

  const handleExpertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!analysisResult || !currentAnalysisId) return;
    const finalDecision =
      expertAction === 'confirmed' ? analysisResult.decision.code : managerDecision;

    onSaveExpertAssessment({
      analysisId: currentAnalysisId,
      productName: analysisResult.inputSnapshot.name || 'Новая позиция',
      categoryName: analysisResult.categoryAnalysis.categoryName,
      systemDecision: analysisResult.decision.code,
      action: expertAction,
      managerDecision: finalDecision,
      comment: comment.trim(),
      disagreementReasons: disagreementReasons.trim(),
      tastingResult: tastingResult.trim(),
      testSalesNotes: testSalesNotes.trim(),
      customAnalogs,
    });
    setExpertSavedNotice(true);
  };

  const inputUnitBreakdown = useMemo(
    () => computeUnitPrices(input.price, input.packageSize, input.packageUnit),
    [input.price, input.packageSize, input.packageUnit]
  );

  const plannedMarginPct =
    input.price > 0 && input.costPrice >= 0
      ? ((input.price - input.costPrice) / input.price) * 100
      : null;

  return (
    <div className="print-full grid grid-cols-1 gap-5 lg:grid-cols-[390px_minmax(0,1fr)]">
      <aside className="no-print border border-gray-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2 border-b border-gray-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Карточка новой новинки</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Справочники из базы ({categories.length} кат.) · Внешних: {enabledExternalCount}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeInput({
                ...input,
                name: '',
                description: '',
                ingredients: '',
                packageSize: 0,
                price: 0,
                costPrice: 0,
                stores: 0,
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
              placeholder="Например: Колбаса с крапивой"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="nl-ingredients" className="block text-xs font-semibold text-gray-700">
              Состав и ключевые ингредиенты
            </label>
            <input
              id="nl-ingredients"
              type="text"
              value={input.ingredients}
              onChange={(e) => onChangeInput({ ...input, ingredients: e.target.value })}
              placeholder="Например: свинина, говядина, крапива сушёная, соль, специи"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="nl-desc" className="block text-xs font-semibold text-gray-700">
              Описание и позиционирование
            </label>
            <textarea
              id="nl-desc"
              rows={2}
              value={input.description}
              onChange={(e) => onChangeInput({ ...input, description: e.target.value })}
              placeholder="Краткая концепция, формат упаковки, УТП"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900 focus:border-[#14533D] focus:outline-none"
            />
          </div>

          <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-800">Категория и подкатегория</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#14533D]">
                <input
                  type="checkbox"
                  checked={input.useCustomCategory}
                  onChange={(e) => onChangeInput({ ...input, useCustomCategory: e.target.checked })}
                  className="accent-[#14533D]"
                />
                Вручную
              </label>
            </div>

            {input.useCustomCategory ? (
              <div className="mt-2.5 space-y-2">
                <input
                  type="text"
                  value={input.customCategory}
                  onChange={(e) => onChangeInput({ ...input, customCategory: e.target.value })}
                  placeholder="Категория (напр. Колбасы)"
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                />
                <input
                  type="text"
                  value={input.customGroup}
                  onChange={(e) => onChangeInput({ ...input, customGroup: e.target.value })}
                  placeholder="Подкатегория / товарная группа"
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
                    Подкатегория / группа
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

          {/* Package Weight / Volume & Unit */}
          <div className="grid grid-cols-[1fr_92px] gap-2.5">
            <div>
              <label htmlFor="nl-size" className="block text-xs font-semibold text-gray-700">
                Вес / объём упаковки
              </label>
              <input
                id="nl-size"
                type="number"
                min={0}
                step="0.01"
                value={input.packageSize || ''}
                onChange={(e) => onChangeInput({ ...input, packageSize: Number(e.target.value) || 0 })}
                placeholder="Напр. 200"
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="nl-unit" className="block text-xs font-semibold text-gray-700">
                Ед. изм.
              </label>
              <select
                id="nl-unit"
                value={input.packageUnit}
                onChange={(e) => onChangeInput({ ...input, packageUnit: e.target.value as MeasureUnit })}
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs text-gray-900"
              >
                {ALL_MEASURE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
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
                placeholder="Напр. 180"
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
                placeholder="Напр. 95"
                className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900 tabular-nums"
              />
            </div>
          </div>

          {(plannedMarginPct !== null || inputUnitBreakdown.perBasePrice !== null) && (
            <div className="space-y-1 border border-emerald-200/70 bg-[#ECFDF5]/70 px-2.5 py-2 font-mono text-[11px] text-gray-700 tabular-nums">
              {plannedMarginPct !== null && (
                <div>
                  Юнит-маржа:{' '}
                  <span className={`font-semibold ${plannedMarginPct >= 28 ? 'text-[#14533D]' : 'text-amber-700'}`}>
                    {formatDec1(plannedMarginPct)}%
                  </span>
                </div>
              )}
              {inputUnitBreakdown.per100Price !== null && (
                <div>
                  Удельная цена: <span className="font-semibold text-[#14533D]">{formatRubles(inputUnitBreakdown.per100Price)}</span>{' '}
                  {inputUnitBreakdown.per100Label}
                </div>
              )}
              {inputUnitBreakdown.perBasePrice !== null && (
                <div>
                  Базовая цена: <span className="font-semibold text-[#14533D]">{formatRubles(inputUnitBreakdown.perBasePrice)}</span>{' '}
                  {inputUnitBreakdown.perBaseLabel}
                </div>
              )}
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
                min={0}
                step={1}
                value={input.stores || ''}
                onChange={(e) => onChangeInput({ ...input, stores: Number(e.target.value) || 0 })}
                placeholder="Напр. 150"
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
            <label htmlFor="nl-adv" className="block text-xs font-semibold text-gray-700">
              Конкурентные преимущества
            </label>
            <input
              id="nl-adv"
              type="text"
              value={input.competitiveAdvantages}
              onChange={(e) => onChangeInput({ ...input, competitiveAdvantages: e.target.value })}
              placeholder="Чистый состав, натуральные добавки, фермерская рецептура"
              className="mt-1 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 border border-gray-200 bg-[#FAF8F3] px-3 py-2 text-[11px] font-medium text-gray-800">
            <input
              type="checkbox"
              checked={useExternalInAnalysis}
              onChange={(e) => onToggleUseExternal(e.target.checked)}
              className="accent-[#14533D]"
            />
            <span>Искать аналоги во внешних источниках ({enabledExternalCount} ак.)</span>
          </label>

          <button
            type="submit"
            disabled={isAnalyzing}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded bg-[#14533D] px-4 py-2.5 text-xs font-bold tracking-wide text-white hover:bg-[#104231] disabled:opacity-60"
          >
            <FlaskConical className="h-4 w-4" />
            {isAnalyzing ? 'ПОИСК ПО БАЗЕ И ВНЕШНИМ ИСТОЧНИКАМ...' : 'ПРОАНАЛИЗИРОВАТЬ НОВИНКУ'}
          </button>
        </form>
      </aside>

      <section className="min-w-0 space-y-4">
        {!analysisResult ? (
          <div className="border border-dashed border-gray-300 bg-white p-10 text-center">
            <FlaskConical className="mx-auto h-8 w-8 text-[#14533D]" />
            <h3 className="mt-3 text-base font-semibold text-gray-900">Готово к анализу новинки</h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs text-gray-600">
              Заполните параметры слева (название, состав, вес/объём и единицу измерения, цену и себестоимость) и
              нажмите «ПРОАНАЛИЗИРОВАТЬ НОВИНКУ». Расчёт объединит внутреннюю базу ({sourceLabel || 'не загружена'}) и
              подключённые внешние источники ({enabledExternalCount}).
            </p>
            <button
              type="button"
              disabled={isAnalyzing || !input.name.trim()}
              onClick={onRunAnalysis}
              className="mt-4 inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231] disabled:opacity-40"
            >
              Запустить анализ по введённым параметрам
            </button>
          </div>
        ) : (
          <>
            {/* Top summary & system decision */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
                <div>
                  <div className="text-[11px] font-medium text-gray-500">
                    Внутренняя БД: {analysisResult.sourceLabel} · Проанализировано{' '}
                    {new Date(analysisResult.analyzedAt).toLocaleString('ru-RU')}
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-gray-900">
                    {analysisResult.inputSnapshot.name || 'Новая позиция'}
                  </h2>
                  <p className="mt-1 text-xs text-gray-600 tabular-nums">
                    {analysisResult.categoryAnalysis.categoryName} · Фасовка:{' '}
                    {analysisResult.inputUnitBreakdown.packageDisplay} · {analysisResult.inputSnapshot.season} ·{' '}
                    {analysisResult.inputSnapshot.stores > 0
                      ? `${formatInt(analysisResult.inputSnapshot.stores)} тт · `
                      : ''}
                    {analysisResult.inputSnapshot.price > 0
                      ? formatRubles(analysisResult.inputSnapshot.price)
                      : 'Цена не задана'}
                    {analysisResult.inputUnitBreakdown.per100Price !== null
                      ? ` (${formatRubles(analysisResult.inputUnitBreakdown.per100Price)} ${
                          analysisResult.inputUnitBreakdown.per100Label
                        } · ${formatRubles(analysisResult.inputUnitBreakdown.perBasePrice)} ${
                          analysisResult.inputUnitBreakdown.perBaseLabel
                        })`
                      : analysisResult.inputUnitBreakdown.perBasePrice !== null
                      ? ` (${formatRubles(analysisResult.inputUnitBreakdown.perBasePrice)} ${
                          analysisResult.inputUnitBreakdown.perBaseLabel
                        })`
                      : ''}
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

              {(() => {
                const st = DECISION_STYLES[analysisResult.decision.code];
                return (
                  <div className={`mt-4 border p-4 ${st.border} ${st.bg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-1 text-xs font-bold tracking-wide ${st.badge}`}>
                          СИСТЕМНОЕ РЕШЕНИЕ: {analysisResult.decision.code}
                        </span>
                        {analysisResult.forecast.isPreliminaryEstimate && (
                          <span className="border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Предварительная экспертная оценка
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-gray-600">{analysisResult.sufficiencyDetail}</span>
                    </div>

                    {existingExpertAssessment && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[#14533D]/30 bg-[#ECFDF5] px-3 py-2 text-xs text-[#14533D]">
                        <span className="font-semibold">
                          ИТОГ МЕНЕДЖЕРА (сохранён): {existingExpertAssessment.managerDecision}{' '}
                          {existingExpertAssessment.action === 'overridden'
                            ? '(решение изменено экспертом)'
                            : '(подтверждено экспертом)'}
                        </span>
                        <span className="font-mono text-[11px]">
                          {new Date(existingExpertAssessment.updatedAt).toLocaleString('ru-RU')}
                        </span>
                      </div>
                    )}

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
                          <p className="mt-1.5 text-xs text-gray-600">Критических рисков не выявлено.</p>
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

            {/* Section 8: Structured Conclusion */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  Заключение по продукту «{analysisResult.structuredConclusion.productTitle}»
                </h3>
                <span className="border border-gray-300 bg-[#FAF8F3] px-2.5 py-0.5 text-xs font-semibold text-gray-800">
                  Ценовая позиция: {analysisResult.structuredConclusion.pricePosition}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">Внутренняя база и аналоги</div>
                  <p className="mt-1 text-gray-700">{analysisResult.structuredConclusion.internalDbSummary}</p>
                  <p className="mt-1 text-gray-600">{analysisResult.structuredConclusion.marketAnalogsSummary}</p>
                </div>
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">Внешний рынок и ценовой ориентир</div>
                  <p className="mt-1 text-gray-700">{analysisResult.structuredConclusion.externalMarketSummary}</p>
                  {analysisResult.forecast.estimatedPriceBand.unitLow !== null && (
                    <p className="mt-1 font-mono text-[11px] text-[#14533D]">
                      Диапазон цен аналогов ({analysisResult.forecast.estimatedPriceBand.unitLabel}):{' '}
                      {formatRubles(analysisResult.forecast.estimatedPriceBand.unitLow)} —{' '}
                      {formatRubles(analysisResult.forecast.estimatedPriceBand.unitHigh)}
                    </p>
                  )}
                </div>
                <div className="border border-gray-200 bg-white p-3">
                  <div className="font-semibold text-gray-900">Потенциальные преимущества</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-gray-700">
                    {analysisResult.structuredConclusion.advantages.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div className="border border-gray-200 bg-white p-3">
                  <div className="font-semibold text-gray-900">Что необходимо проверить до запуска</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-gray-700">
                    {analysisResult.structuredConclusion.whatToCheck.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* Category Analysis + Forecast */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="border border-gray-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-gray-900">
                  Анализ категории «{analysisResult.categoryAnalysis.categoryName}»
                </h3>
                {!analysisResult.categoryAnalysis.existsInDb ? (
                  <div className="mt-3 border border-dashed border-gray-300 bg-[#FAF8F3] p-4 text-xs text-gray-600">
                    Категория отсутствует во внутренней базе данных. Фиктивные показатели не подставляются.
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
                      <div className="text-[11px] text-gray-500">Медианная цена упаковки</div>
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

            {/* Comparison including unit prices */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#14533D]" />
                <h3 className="text-sm font-semibold text-gray-900">
                  Сравнение параметров и удельных цен (Новинка vs Аналоги)
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-gray-500">
                Сравнение цен за 100 г / 1 кг (или 100 мл / 1 л, 1 шт.) выполняется только в совместимых единицах измерения.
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

            {/* Stage 1: Internal Historical Analogs */}
            <div className="border border-gray-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-gray-900">
                Этап 1 · Внутренние аналоги из загруженной базы ({analysisResult.analogs.length})
              </h3>
              <p className="mt-0.5 text-xs text-gray-500">
                Реальные SKU из внутренней базы с классификацией (прямой / косвенный / рыночный тренд) и пересчётом цен за единицу.
              </p>

              {analysisResult.analogs.length === 0 ? (
                <div className="mt-3 border border-dashed border-gray-300 bg-[#FAF8F3] p-5 text-center text-xs text-gray-600">
                  Во внутренней базе данных подходящих аналогов не найдено.
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                        <th className="py-2 pr-3">Товар / Классификация / Совпадения</th>
                        <th className="py-2 px-2 text-right">Фасовка</th>
                        <th className="py-2 px-2 text-right">Цена / Удельная</th>
                        <th className="py-2 px-2 text-right">Выручка 90 дн.</th>
                        <th className="py-2 px-2 text-right">Продажи</th>
                        <th className="py-2 px-2 text-right">Маржа %</th>
                        <th className="py-2 pl-2 text-right">Сходство</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {analysisResult.analogs.map((sku) => {
                        const badge = CLASS_BADGES[sku.classification];
                        return (
                          <tr
                            key={sku.id}
                            onClick={() => onSelectSku(sku)}
                            className="cursor-pointer transition-colors hover:bg-emerald-50/50"
                          >
                            <td className="min-w-[230px] py-2.5 pr-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-gray-900">{sku.name}</span>
                                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-gray-500">
                                {sku.category} · {sku.group} ·{' '}
                                <span className="text-[#14533D]">
                                  {sku.matchReasons.join(', ') || 'общий ориентир'}
                                </span>
                              </div>
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700">
                              {sku.unitBreakdown.packageDisplay}
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700 tabular-nums">
                              <div>{formatRubles(sku.price)}</div>
                              {sku.unitBreakdown.per100Price !== null && (
                                <div className="text-[10px] text-[#14533D]">
                                  {formatRubles(sku.unitBreakdown.per100Price)} {sku.unitBreakdown.per100Label}
                                </div>
                              )}
                              {sku.unitBreakdown.perBasePrice !== null && (
                                <div className="text-[10px] text-gray-500">
                                  {formatRubles(sku.unitBreakdown.perBasePrice)} {sku.unitBreakdown.perBaseLabel}
                                </div>
                              )}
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
                            <td className="whitespace-nowrap py-2.5 pl-2 text-right font-mono font-semibold text-[#14533D] tabular-nums">
                              {formatDec1(sku.similarityScore)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Stage 2: External Market Analogs */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#14533D]" />
                  <h3 className="text-sm font-semibold text-gray-900">
                    Этап 2 · Внешние рыночные аналоги ({analysisResult.externalAnalogs.length})
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-gray-500">
                  Источник: открытые каталоги, сайты производителей и API
                </span>
              </div>

              {analysisResult.explainability.externalSourcesChecked.length > 0 && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {analysisResult.explainability.externalSourcesChecked.map((log) => {
                    const logBadge =
                      log.statusCode === 'setup_required'
                        ? 'Требуется настройка'
                        : log.statusCode === 'auth_error'
                        ? 'Ошибка авторизации'
                        : log.statusCode === 'rate_limited'
                        ? 'Ограничение запросов'
                        : log.statusCode === 'format_error'
                        ? 'Ошибка формата'
                        : log.statusCode === 'no_results'
                        ? 'Нет результатов'
                        : log.statusCode === 'available'
                        ? 'Доступен'
                        : log.status === 'ok'
                        ? `найдено ${log.foundCount}`
                        : 'Ошибка соединения';
                    const isWarn =
                      log.statusCode === 'setup_required' ||
                      log.statusCode === 'rate_limited' ||
                      log.statusCode === 'no_results';
                    return (
                      <div
                        key={log.sourceId}
                        className={`border px-3 py-2 text-[11px] ${
                          log.status === 'ok'
                            ? 'border-emerald-200 bg-[#ECFDF5]/60 text-emerald-950'
                            : isWarn
                            ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                            : 'border-red-200 bg-red-50/70 text-red-900'
                        }`}
                      >
                        <div className="font-semibold">
                          {log.sourceName} · {logBadge}
                        </div>
                        <div className="mt-0.5 text-gray-700">{log.message}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {analysisResult.externalAnalogs.length === 0 ? (
                <div className="mt-3 border border-dashed border-gray-300 bg-[#FAF8F3] p-5 text-center text-xs text-gray-600">
                  В подключённых внешних источниках аналоги не найдены. Подключите или обновите внешние базы в разделе
                  «База данных».
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-[11px] font-medium text-gray-500">
                        <th className="py-2 pr-3">Товар / Бренд / Состав</th>
                        <th className="py-2 px-2">Тип / Совпадения</th>
                        <th className="py-2 px-2 text-right">Фасовка</th>
                        <th className="py-2 px-2 text-right">Цена / Удельная</th>
                        <th className="py-2 pl-2 text-right">Источник / Ссылка</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {analysisResult.externalAnalogs.map((ext) => {
                        const badge = CLASS_BADGES[ext.classification];
                        return (
                          <tr key={ext.id} className="hover:bg-[#FAF8F3]">
                            <td className="min-w-[220px] max-w-[320px] py-2.5 pr-3">
                              <div className="flex items-start gap-2">
                                {ext.imageUrl && /^https?:\/\//i.test(ext.imageUrl) && (
                                  <img
                                    src={ext.imageUrl}
                                    alt={ext.name}
                                    loading="lazy"
                                    className="h-9 w-9 shrink-0 rounded border border-gray-200 object-contain"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-gray-900">{ext.name}</div>
                                  <div className="text-[11px] text-gray-500">
                                    {ext.brand || 'Бренд не указан'} · {ext.category || 'Без категории'}
                                    {ext.barcode ? ` · ШК ${ext.barcode}` : ''}
                                  </div>
                                  {ext.ingredients && (
                                    <div className="mt-0.5 truncate text-[10px] text-gray-500">
                                      Состав: {ext.ingredients}
                                    </div>
                                  )}
                                  {ext.nutrition && (
                                    <div className="mt-0.5 truncate text-[10px] text-[#14533D]">
                                      {ext.nutrition}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2">
                              <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              <div className="mt-1 text-[10px] text-gray-500">
                                {ext.matchReasons.join(', ') || 'семантический ориентир'}
                              </div>
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-700">
                              {ext.unitBreakdown.packageDisplay}
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-gray-800 tabular-nums">
                              {ext.price !== null ? (
                                <>
                                  <div>{formatRubles(ext.price)}</div>
                                  {ext.unitBreakdown.per100Price !== null && (
                                    <div className="text-[10px] text-[#14533D]">
                                      {formatRubles(ext.unitBreakdown.per100Price)} {ext.unitBreakdown.per100Label}
                                    </div>
                                  )}
                                  {ext.unitBreakdown.perBasePrice !== null && (
                                    <div className="text-[10px] text-gray-500">
                                      {formatRubles(ext.unitBreakdown.perBasePrice)} {ext.unitBreakdown.perBaseLabel}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-gray-400">Не указана в источнике</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                              {ext.sourceUrl ? (
                                <a
                                  href={ext.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-[#14533D] hover:underline"
                                >
                                  {ext.sourceName}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-gray-600">{ext.sourceName}</span>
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

            {/* Risks Audit */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                <ShieldAlert className="h-4 w-4 text-[#14533D]" />
                Аудит рисков ({analysisResult.risks.length})
              </div>
              {analysisResult.risks.length === 0 ? (
                <p className="mt-2 text-xs text-emerald-800">
                  По ключевым коммерческим критериям критических отклонений не обнаружено.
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

            {/* Section 9: Explainability & Provenance */}
            <div className="border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  Объяснимость вывода и происхождение данных
                </h3>
                <span className="border border-gray-300 bg-[#FAF8F3] px-2.5 py-0.5 text-xs font-semibold text-gray-800">
                  Надёжность: {analysisResult.explainability.reliabilityLabel}
                </span>
              </div>

              {analysisResult.explainability.expertContextNote && (
                <div className="mt-3 border border-emerald-200 bg-[#ECFDF5] px-3 py-2 text-xs text-[#14533D]">
                  {analysisResult.explainability.expertContextNote}
                </div>
              )}

              <div className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2 lg:grid-cols-4">
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">1. Фактические внутренние</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-gray-700">
                    {analysisResult.explainability.provenanceBreakdown.factualInternal.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">2. Внешние рыночные</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-gray-700">
                    {analysisResult.explainability.provenanceBreakdown.externalMarket.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">3. Расчётные метрики</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-gray-700">
                    {analysisResult.explainability.provenanceBreakdown.calculated.length === 0 ? (
                      <li>Укажите цену, вес и себестоимость для расчёта</li>
                    ) : (
                      analysisResult.explainability.provenanceBreakdown.calculated.map((x) => <li key={x}>{x}</li>)
                    )}
                  </ul>
                </div>
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3">
                  <div className="font-semibold text-gray-900">4. Прогнозные / допущения</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-gray-700">
                    {analysisResult.explainability.provenanceBreakdown.forecastedOrAssumed.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {analysisResult.explainability.missingData.length > 0 && (
                <div className="mt-3 border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                  <div className="font-semibold">Каких данных не хватает:</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                    {analysisResult.explainability.missingData.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Section 10: Product Manager Expert Assessment */}
            <div className="no-print border border-[#14533D]/25 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-[#14533D]" />
                  <h3 className="text-sm font-semibold text-gray-900">
                    Экспертная оценка продуктового менеджера
                  </h3>
                </div>
                <span className="text-[11px] text-gray-500">
                  Системная оценка не перезаписывается — решение менеджера сохраняется отдельно
                </span>
              </div>

              <form onSubmit={handleExpertSubmit} className="mt-4 space-y-4 text-xs">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="border border-gray-200 bg-[#FAF8F3] p-3">
                    <div className="text-[11px] text-gray-500">Рекомендация системы (неизменяемая)</div>
                    <div className="mt-1 font-bold text-gray-900">{analysisResult.decision.code}</div>
                  </div>

                  <div className="border border-gray-200 bg-[#FAF8F3] p-3">
                    <div className="text-[11px] font-semibold text-gray-700">Действие менеджера</div>
                    <div className="mt-1.5 flex flex-wrap gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-gray-800">
                        <input
                          type="radio"
                          name="expert-action"
                          checked={expertAction === 'confirmed'}
                          onChange={() => {
                            setExpertAction('confirmed');
                            setManagerDecision(analysisResult.decision.code);
                          }}
                          className="accent-[#14533D]"
                        />
                        Подтвердить системное решение
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-gray-800">
                        <input
                          type="radio"
                          name="expert-action"
                          checked={expertAction === 'overridden'}
                          onChange={() => setExpertAction('overridden')}
                          className="accent-[#14533D]"
                        />
                        Скорректировать вручную
                      </label>
                    </div>
                    {expertAction === 'overridden' && (
                      <select
                        value={managerDecision}
                        onChange={(e) => setManagerDecision(e.target.value as LaunchDecisionCode)}
                        className="mt-2 w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-900"
                      >
                        {ALL_DECISIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-gray-700">Комментарий менеджера</label>
                    <textarea
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Выводы по продукту, полке, позиционированию..."
                      className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-gray-700">
                      Причины несогласия / корректировки расчёта
                    </label>
                    <textarea
                      rows={2}
                      value={disagreementReasons}
                      onChange={(e) => setDisagreementReasons(e.target.value)}
                      placeholder="Если решение изменено — укажите обоснование..."
                      className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-gray-700">Результаты дегустации</label>
                    <input
                      type="text"
                      value={tastingResult}
                      onChange={(e) => setTastingResult(e.target.value)}
                      placeholder="Баллы дегустации, замечания по вкусу и аромату"
                      className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-gray-700">Итоги тестовых продаж</label>
                    <input
                      type="text"
                      value={testSalesNotes}
                      onChange={(e) => setTestSalesNotes(e.target.value)}
                      placeholder="Результаты пилота, списания, повторные покупки"
                      className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900"
                    />
                  </div>
                </div>

                {/* Custom manager analogs */}
                <div className="border border-gray-200 bg-[#FAF8F3]/60 p-3.5">
                  <div className="font-semibold text-gray-900">
                    Дополнительные аналоги, указанные менеджером ({customAnalogs.length})
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1.4fr_90px_80px_80px_1fr_auto]">
                    <input
                      type="text"
                      value={newAnalogName}
                      onChange={(e) => setNewAnalogName(e.target.value)}
                      placeholder="Название аналога"
                      className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newAnalogPrice}
                      onChange={(e) => setNewAnalogPrice(e.target.value)}
                      placeholder="Цена, ₽"
                      className="rounded border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newAnalogSize}
                      onChange={(e) => setNewAnalogSize(e.target.value)}
                      placeholder="Вес/объём"
                      className="rounded border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs"
                    />
                    <select
                      value={newAnalogUnit}
                      onChange={(e) => setNewAnalogUnit(e.target.value as MeasureUnit)}
                      className="rounded border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs"
                    >
                      {ALL_MEASURE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newAnalogSource}
                      onChange={(e) => setNewAnalogSource(e.target.value)}
                      placeholder="Сеть / ссылка"
                      className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomAnalog}
                      className="inline-flex items-center justify-center gap-1 rounded border border-[#14533D] bg-white px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-[#ECFDF5]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Добавить
                    </button>
                  </div>

                  {customAnalogs.length > 0 && (
                    <div className="mt-2.5 space-y-1.5">
                      {customAnalogs.map((ca) => {
                        const unit = computeUnitPrices(ca.price, ca.packageSize, ca.packageUnit);
                        return (
                          <div
                            key={ca.id}
                            className="flex flex-wrap items-center justify-between gap-2 border border-gray-200 bg-white px-3 py-2 text-[11px]"
                          >
                            <div>
                              <span className="font-semibold text-gray-900">{ca.name}</span> · {unit.packageDisplay}
                              {ca.price !== null ? ` · ${formatRubles(ca.price)}` : ''}
                              {unit.perBasePrice !== null
                                ? ` (${formatRubles(unit.per100Price)} ${unit.per100Label || ''} · ${formatRubles(
                                    unit.perBasePrice
                                  )} ${unit.perBaseLabel})`
                                : ''}
                              {ca.source ? ` · ${ca.source}` : ''}
                            </div>
                            <button
                              type="button"
                              onClick={() => setCustomAnalogs((prev) => prev.filter((x) => x.id !== ca.id))}
                              className="text-gray-400 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={!currentAnalysisId}
                    className="inline-flex items-center gap-2 rounded bg-[#14533D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#104231] disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Сохранить итоговое экспертное решение
                  </button>
                  {expertSavedNotice && (
                    <span className="text-xs font-semibold text-[#14533D]">
                      Экспертная оценка сохранена в истории анализов отдельно от расчёта системы.
                    </span>
                  )}
                </div>
              </form>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
