import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Info,
  Link2,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  evaluateLaunch,
  formatDec1,
  formatInt,
  formatMoney,
  formatPercent,
  formatRubles,
  getCategories,
  getGroupsForCategory,
  getWaysForSelection,
} from '../lib/predictor';
import type { LaunchInput, ModelCoefficients, SavedScenario, Season, SkuRecord } from '../types/launch';

interface LaunchEvaluatorViewProps {
  input: LaunchInput;
  activeRows: SkuRecord[];
  activeCoef: ModelCoefficients;
  onChangeInput: (next: LaunchInput) => void;
  savedScenarios: SavedScenario[];
  onSaveScenario: (score: number | null, adequate: boolean) => void;
  onLoadScenario: (scenario: SavedScenario) => void;
  onDeleteScenario: (id: string) => void;
  onSelectSku: (sku: SkuRecord) => void;
  onCopyTestLink: () => void;
  copiedLink: boolean;
}

const SEASONS: Season[] = ['зима', 'весна', 'лето', 'осень'];

const INVENTED_PRESETS: Array<{ label: string; build: (cats: string[]) => Partial<LaunchInput> }> = [
  {
    label: 'Комбуча облепиха-имбирь',
    build: () => ({
      mode: 'existing',
      name: 'Комбуча облепиха-имбирь без сахара, 330 мл',
      conceptNote: 'Функциональный ферментированный напиток с пробиотиками на натуральном соке',
      category: 'Напитки',
      group: 'Лимонады в стекле, пэт',
      way: 'Путь Напитки',
      season: 'лето',
      geo: 'Москва и МО',
      stores: 240,
      price: 165,
      targetMarginRate: 46,
    }),
  },
  {
    label: 'Протеин-пудинг фисташка',
    build: () => ({
      mode: 'existing',
      name: 'Десерт творожный протеиновый «Фисташка-матча», 140 г',
      conceptNote: '18 г белка, без добавленного сахара, короткий срок хранения 7 суток',
      category: 'Молочная Продукция',
      group: 'Творог мягкий',
      way: 'Путь Молочный',
      season: 'весна',
      geo: 'Москва, СПб',
      stores: 480,
      price: 129,
      targetMarginRate: 48,
    }),
  },
  {
    label: 'Принципиально новый продукт',
    build: (cats) => ({
      mode: 'novel',
      name: 'Адаптогенные мармеладные кубики с магнием и ромашкой, 60 г',
      conceptNote: 'Новая ниша вечернего функционального перекуса без прямых аналогов в матрице',
      customCategoryName: 'Функциональные нутри-снеки (новая ниша)',
      referenceCategory: cats.includes('Сладости, кондитерские изделия')
        ? 'Сладости, кондитерские изделия'
        : cats[0] || '',
      season: 'зима',
      geo: 'Флагманские точки Москвы',
      stores: 90,
      price: 245,
      targetMarginRate: 52,
    }),
  },
];

export function LaunchEvaluatorView({
  input,
  activeRows,
  activeCoef,
  onChangeInput,
  savedScenarios,
  onSaveScenario,
  onLoadScenario,
  onDeleteScenario,
  onSelectSku,
  onCopyTestLink,
  copiedLink,
}: LaunchEvaluatorViewProps) {
  const [analogQuery, setAnalogQuery] = useState('');

  const categories = useMemo(() => getCategories(activeRows), [activeRows]);
  const groups = useMemo(() => getGroupsForCategory(input.category, activeRows), [input.category, activeRows]);
  const ways = useMemo(
    () => getWaysForSelection(input.category, input.group, activeRows),
    [input.category, input.group, activeRows]
  );

  const result = useMemo(() => evaluateLaunch(input, activeRows, activeCoef), [input, activeRows, activeCoef]);

  const filteredAnalogs = useMemo(() => {
    const q = analogQuery.trim().toLowerCase();
    if (!q) return result.analogs;
    return result.analogs.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        String(a.id).includes(q)
    );
  }, [result.analogs, analogQuery]);

  const handleCategoryChange = (category: string) => {
    const nextGroups = getGroupsForCategory(category, activeRows);
    const nextGroup = nextGroups[0] || '';
    const nextWays = getWaysForSelection(category, nextGroup, activeRows);
    const nextWay = nextWays[0] || '';
    onChangeInput({ ...input, category, group: nextGroup, way: nextWay });
  };

  const handleGroupChange = (group: string) => {
    const nextWays = getWaysForSelection(input.category, group, activeRows);
    const nextWay = nextWays.includes(input.way) ? input.way : nextWays[0] || '';
    onChangeInput({ ...input, group, way: nextWay });
  };

  const applyPreset = (patch: Partial<LaunchInput>) => {
    const cat = patch.category ?? input.category;
    const validCat = categories.includes(cat) ? cat : categories[0] || '';
    const catGroups = getGroupsForCategory(validCat, activeRows);
    const grp = patch.group && catGroups.includes(patch.group) ? patch.group : catGroups[0] || '';
    const grpWays = getWaysForSelection(validCat, grp, activeRows);
    const way = patch.way && grpWays.includes(patch.way) ? patch.way : grpWays[0] || '';

    onChangeInput({
      ...input,
      ...patch,
      category: patch.mode === 'novel' ? '' : validCat,
      group: patch.mode === 'novel' ? '' : grp,
      way: patch.mode === 'novel' ? '' : way,
    });
  };

  const maxLogitAbs = useMemo(() => {
    if (result.factors.length === 0) return 1;
    return Math.max(...result.factors.map((f) => Math.abs(f.logit)), 0.5);
  }, [result.factors]);

  const maxTrajectoryRev = useMemo(() => {
    return Math.max(
      result.trajectoryAll.r90 || 0,
      result.trajectoryPositive.r90 || 0,
      result.trajectoryNegative.r90 || 0,
      1
    );
  }, [result.trajectoryAll, result.trajectoryPositive, result.trajectoryNegative]);

  const totalAbc = result.abcCounts.A + result.abcCounts.B + result.abcCounts.C;

  return (
    <div className="space-y-4">
      <div className="border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-950">
        <span className="font-semibold">Важное методическое ограничение:</span> модель оценивает вероятность
        положительного прироста выручки и количества на 61–90-й день (прокси), а не попадание в основной ассортимент
        после 90-го дня. Для принципиально новых придуманных продуктов без аналогов ML-скоринг отключается, а решение
        принимает продакт-менеджер по пилотному тесту.
      </div>

      <div className="print-full grid grid-cols-1 gap-5 lg:grid-cols-[355px_minmax(0,1fr)]">
        <aside className="no-print space-y-4">
          <div className="border border-neutral-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-neutral-900">ТЗ придуманной новинки</h2>
              <button
                type="button"
                onClick={() =>
                  onChangeInput({
                    ...input,
                    mode: 'novel',
                    name: '',
                    conceptNote: '',
                    customCategoryName: '',
                    stores: 80,
                    price: 199,
                  })
                }
                className="text-xs font-medium text-teal-800 hover:underline"
              >
                Очистить
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded border border-neutral-200 bg-neutral-50 p-1">
              <button
                type="button"
                onClick={() => {
                  const fallbackCat = input.category || categories[0] || '';
                  const nextGroups = getGroupsForCategory(fallbackCat, activeRows);
                  const nextGrp = input.group || nextGroups[0] || '';
                  const nextWays = getWaysForSelection(fallbackCat, nextGrp, activeRows);
                  onChangeInput({
                    ...input,
                    mode: 'existing',
                    category: fallbackCat,
                    group: nextGrp,
                    way: input.way || nextWays[0] || '',
                  });
                }}
                className={`rounded px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  input.mode === 'existing'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                С историей аналогов
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeInput({
                    ...input,
                    mode: 'novel',
                    referenceCategory: input.referenceCategory || input.category || categories[0] || '',
                  })
                }
                className={`rounded px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  input.mode === 'novel'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Принципиально новый
              </button>
            </div>

            <div className="mt-3">
              <div className="flex items-center gap-1 text-[11px] font-medium text-neutral-500">
                <Sparkles className="h-3 w-3 text-teal-700" />
                Быстрый тест придуманного продукта:
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {INVENTED_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p.build(categories))}
                    className="rounded border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] font-medium text-neutral-700 hover:border-teal-600 hover:bg-teal-50/40"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
              }}
            >
              <div>
                <label htmlFor="tz-name" className="block text-xs font-semibold text-neutral-700">
                  Название придуманной новинки
                </label>
                <input
                  id="tz-name"
                  type="text"
                  value={input.name}
                  onChange={(e) => onChangeInput({ ...input, name: e.target.value })}
                  placeholder="Введите название нового продукта"
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="tz-concept" className="block text-xs font-semibold text-neutral-700">
                  Идея / УТП и состав (для подбора аналогов)
                </label>
                <textarea
                  id="tz-concept"
                  rows={2}
                  value={input.conceptNote}
                  onChange={(e) => onChangeInput({ ...input, conceptNote: e.target.value })}
                  placeholder="Ключевые ингредиенты, формат упаковки, целевой сценарий"
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              {input.mode === 'existing' ? (
                <>
                  <div>
                    <label htmlFor="tz-category" className="block text-xs font-semibold text-neutral-700">
                      Товарная категория
                    </label>
                    <select
                      id="tz-category"
                      value={input.category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none"
                    >
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="">Новая / неизвестная категория</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="tz-group" className="block text-xs font-semibold text-neutral-700">
                      Товарная группа
                    </label>
                    <select
                      id="tz-group"
                      value={input.group}
                      onChange={(e) => handleGroupChange(e.target.value)}
                      className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none"
                    >
                      {groups.map((grp) => (
                        <option key={grp} value={grp}>
                          {grp}
                        </option>
                      ))}
                      <option value="">Новая / неизвестная группа</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="tz-way" className="block text-xs font-semibold text-neutral-700">
                      Направление / путь
                    </label>
                    <select
                      id="tz-way"
                      value={input.way}
                      onChange={(e) => onChangeInput({ ...input, way: e.target.value })}
                      className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none"
                    >
                      {ways.map((way) => (
                        <option key={way} value={way}>
                          {way}
                        </option>
                      ))}
                      <option value="">Неизвестное направление</option>
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="tz-custom-cat" className="block text-xs font-semibold text-neutral-700">
                      Название новой ниши / категории
                    </label>
                    <input
                      id="tz-custom-cat"
                      type="text"
                      value={input.customCategoryName}
                      onChange={(e) => onChangeInput({ ...input, customCategoryName: e.target.value })}
                      placeholder="Например, Нутри-снеки без сахара"
                      className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tz-ref-cat" className="block text-xs font-semibold text-neutral-700">
                      Ближайшая категория-ориентир (для экономики)
                    </label>
                    <select
                      id="tz-ref-cat"
                      value={input.referenceCategory}
                      onChange={(e) => onChangeInput({ ...input, referenceCategory: e.target.value })}
                      className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                    >
                      <option value="">Без ориентира</option>
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tz-season" className="block text-xs font-semibold text-neutral-700">
                    Сезон (план)
                  </label>
                  <select
                    id="tz-season"
                    value={input.season}
                    onChange={(e) => onChangeInput({ ...input, season: e.target.value as Season })}
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none"
                  >
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tz-stores" className="block text-xs font-semibold text-neutral-700">
                    Точек (план)
                  </label>
                  <input
                    id="tz-stores"
                    type="number"
                    min={1}
                    step={1}
                    value={input.stores || ''}
                    onChange={(e) => onChangeInput({ ...input, stores: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 font-mono text-sm text-neutral-900 tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-1">
                  <label htmlFor="tz-price" className="block text-xs font-semibold text-neutral-700">
                    Цена, ₽
                  </label>
                  <input
                    id="tz-price"
                    type="number"
                    min={0}
                    step={1}
                    value={input.price || ''}
                    onChange={(e) => onChangeInput({ ...input, price: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-2 font-mono text-xs text-neutral-900 tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="col-span-1">
                  <label htmlFor="tz-margin-plan" className="block text-xs font-semibold text-neutral-700">
                    Маржа, %
                  </label>
                  <input
                    id="tz-margin-plan"
                    type="number"
                    min={0}
                    max={95}
                    step={1}
                    value={input.targetMarginRate || ''}
                    onChange={(e) => onChangeInput({ ...input, targetMarginRate: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-2 font-mono text-xs text-neutral-900 tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="col-span-1">
                  <label htmlFor="tz-geo" className="block text-xs font-semibold text-neutral-700">
                    Регион
                  </label>
                  <input
                    id="tz-geo"
                    type="text"
                    value={input.geo}
                    onChange={(e) => onChangeInput({ ...input, geo: e.target.value })}
                    placeholder="Москва"
                    className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-2 text-xs text-neutral-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onSaveScenario(result.score, result.adequate)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded border border-teal-700 bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Сохранить сценарий ТЗ
                </button>
              </div>
            </form>
          </div>

          <div className="border border-neutral-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                Сохранённые сценарии
              </h3>
              <span className="font-mono text-xs text-neutral-400 tabular-nums">{savedScenarios.length}</span>
            </div>
            {savedScenarios.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-500">
                Сохраняйте варианты ТЗ, чтобы сравнивать разные придуманные продукты, охват и цены.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-neutral-200">
                {savedScenarios.map((sc) => (
                  <li key={sc.id} className="flex items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => onLoadScenario(sc)}
                      className="min-w-0 flex-1 text-left hover:text-teal-800"
                    >
                      <div className="truncate text-xs font-semibold text-neutral-900">
                        {sc.name || 'Без названия'}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-neutral-500">
                        {sc.mode === 'novel' ? sc.customCategoryName || 'Новая ниша' : sc.category} ·{' '}
                        {formatInt(sc.stores)} тт · {formatRubles(sc.price)}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-teal-800 tabular-nums">
                        {sc.score == null ? 'Тест' : formatPercent(sc.score)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteScenario(sc.id)}
                        className="p-1 text-neutral-400 hover:text-red-700"
                        aria-label={`Удалить сценарий ${sc.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <section className="min-w-0 space-y-4">
          <div className="border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 pb-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold text-neutral-900">
                  {input.name.trim() || 'Новый придуманный продукт (введите название)'}
                </h2>
                {input.conceptNote && <p className="mt-1 text-xs text-neutral-600">{input.conceptNote}</p>}
                <p className="mt-1 text-xs text-neutral-500 tabular-nums">
                  План: {input.season} · {input.geo || 'география не задана'} ·{' '}
                  {input.stores > 0 ? `${formatInt(input.stores)} тт` : 'масштаб не задан'} ·{' '}
                  {input.price > 0 ? formatRubles(input.price) : 'цена не задана'} · Целевая маржа:{' '}
                  {input.targetMarginRate > 0 ? `${input.targetMarginRate}%` : 'не задана'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCopyTestLink}
                  className="no-print inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      Ссылка скопирована
                    </>
                  ) : (
                    <>
                      <Link2 className="h-3.5 w-3.5" />
                      Ссылка на тест этого ТЗ
                    </>
                  )}
                </button>
                <div
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-semibold ${
                    result.adequate
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  {result.adequate ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  {result.isNovelMode
                    ? 'Принципиально новый продукт'
                    : result.adequate
                    ? 'Есть исторические аналоги'
                    : 'Недостаточно близких аналогов'}
                </div>
              </div>
            </div>

            {!result.hasHistory ? (
              <div className="mt-5 space-y-4">
                <div className="border border-dashed border-neutral-300 bg-neutral-50 p-6 text-sm text-neutral-700">
                  <p className="font-semibold text-neutral-900">
                    Честный отказ модели от ML-скоринга (прямых аналогов нет)
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                    Для принципиально нового продукта или неизвестной категории отсутствует сопоставимая история. По
                    требованию кейса инструмент не додумывает вероятность успеха. Выберите «Ближайшую
                    категорию-ориентир» слева, чтобы увидеть косвенные финансовые диапазоны, либо запустите ограниченный
                    пилот на 30–120 магазинах.
                  </p>
                </div>

                <div className="border border-neutral-200 p-4">
                  <h3 className="text-sm font-semibold text-neutral-900">Риски и параметры пилотного запуска</h3>
                  <ul className="mt-3 space-y-2.5">
                    {result.risks.map((r) => (
                      <li key={r.title} className="flex items-start gap-2 text-xs">
                        {r.severity === 'warn' ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        ) : (
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-400" />
                        )}
                        <div>
                          <div className="font-semibold text-neutral-800">{r.title}</div>
                          <div className="text-[11px] leading-relaxed text-neutral-600">{r.detail}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-5">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="border border-neutral-200 bg-neutral-50/70 p-4">
                    <div className="text-xs font-medium text-neutral-500">ML-оценка прокси (61–90 дн.)</div>
                    <div className="mt-1.5 font-mono text-3xl font-bold text-teal-800 tabular-nums">
                      {result.score == null ? 'Отказ' : formatPercent(result.score)}
                    </div>
                    <div className="mt-1.5 text-[11px] text-neutral-500">
                      {result.isNovelMode
                        ? 'Для новой ниши ML-вероятность не рассчитывается.'
                        : 'Не вероятность попадания в основной ассортимент (>90 дн.).'}
                    </div>
                  </div>

                  <div className="border border-neutral-200 bg-neutral-50/70 p-4">
                    <div className="text-xs font-medium text-neutral-500">
                      {result.isNovelMode ? 'Выручка ориентира (90 дн.)' : 'Медианная выручка аналогов'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-bold text-neutral-900 tabular-nums">
                      {formatMoney(result.revenueMedian)}
                    </div>
                    <div className="mt-1.5 font-mono text-[11px] text-neutral-600 tabular-nums">
                      IQR (25–75%): {formatMoney(result.revenueQ1)} — {formatMoney(result.revenueQ3)}
                    </div>
                  </div>

                  <div className="border border-neutral-200 bg-neutral-50/70 p-4">
                    <div className="text-xs font-medium text-neutral-500">
                      {result.isNovelMode ? 'Маржа ориентира' : 'Медианная маржа аналогов'}
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-bold text-neutral-900 tabular-nums">
                      {formatMoney(result.marginMedian)}
                    </div>
                    <div className="mt-1.5 font-mono text-[11px] text-neutral-600 tabular-nums">
                      Доля маржи: {formatPercent(result.marginRateMedian)} · ABC: A {result.abcCounts.A} / B{' '}
                      {result.abcCounts.B} / C {result.abcCounts.C}
                    </div>
                  </div>
                </div>

                <div className="border border-neutral-200 bg-neutral-50/50 px-4 py-3 text-xs text-neutral-700">
                  <span className="font-semibold text-neutral-900">Исторический ориентир:</span> {result.scopeLabel},{' '}
                  <span className="font-mono tabular-nums">n={result.poolSize}</span>. Наблюдаемая доля с приростом на
                  61–90-й день:{' '}
                  <span className="font-mono font-semibold text-teal-800 tabular-nums">
                    {formatPercent(result.observedTargetShare)}
                  </span>
                  . Значения за 90 дней — статистика прошлых запусков, а не финансовый прогноз.
                </div>

                <div className="border border-neutral-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-neutral-900">
                        Траектория выручки аналогов по окнам (медиана 30 → 60 → 90 дн.)
                      </h3>
                      <p className="text-xs text-neutral-500">
                        Сравнение динамики аналогов с приростом на 61–90 дн. и без него (выборка n={result.poolSize}).
                      </p>
                    </div>
                    {totalAbc > 0 && (
                      <div className="font-mono text-[11px] text-neutral-600 tabular-nums">
                        Класс A в пуле: {formatPercent(result.abcCounts.A / totalAbc)}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {[
                      {
                        title: `С приростом на 61–90 дн. (n=${result.trajectoryPositive.count})`,
                        stats: result.trajectoryPositive,
                        barClass: 'bg-teal-700',
                        icon: TrendingUp,
                        iconClass: 'text-emerald-700',
                      },
                      {
                        title: `Без прироста 61–90 дн. (n=${result.trajectoryNegative.count})`,
                        stats: result.trajectoryNegative,
                        barClass: 'bg-amber-600',
                        icon: TrendingDown,
                        iconClass: 'text-amber-700',
                      },
                    ].map((group) => {
                      const Icon = group.icon;
                      return (
                        <div key={group.title} className="border border-neutral-200 bg-neutral-50/50 p-3">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-800">
                            <Icon className={`h-3.5 w-3.5 ${group.iconClass}`} />
                            {group.title}
                          </div>
                          {group.stats.count === 0 ? (
                            <p className="mt-2 text-xs text-neutral-500">В выбранном пуле нет SKU этой группы.</p>
                          ) : (
                            <div className="mt-2.5 space-y-2">
                              {[
                                { label: '30 дн.', val: group.stats.r30 },
                                { label: '60 дн.', val: group.stats.r60 },
                                { label: '90 дн.', val: group.stats.r90 },
                              ].map((w) => {
                                const width = w.val == null ? 0 : Math.min(100, (w.val / maxTrajectoryRev) * 100);
                                return (
                                  <div key={w.label} className="grid grid-cols-[48px_1fr_80px] items-center gap-2 text-xs">
                                    <span className="text-neutral-500">{w.label}</span>
                                    <div className="h-2 bg-neutral-200">
                                      <div className={`h-full ${group.barClass}`} style={{ width: `${width}%` }} />
                                    </div>
                                    <span className="text-right font-mono text-neutral-800 tabular-nums">
                                      {formatMoney(w.val)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="border border-neutral-200 p-4">
                    <h3 className="text-sm font-semibold text-neutral-900">Объяснение модельной оценки</h3>
                    <p className="mt-0.5 text-[11px] text-neutral-500">
                      Вклад признаков в логит относительно базового уровня (интерсепт{' '}
                      <span className="font-mono tabular-nums">+{formatDec1(result.intercept)}</span>):
                    </p>
                    {result.factors.length === 0 ? (
                      <p className="mt-3 text-xs text-neutral-600">
                        {result.isNovelMode
                          ? 'Для принципиально нового продукта модель не использует исторические коэффициенты.'
                          : 'Оценка не рассчитана из-за малого числа точных аналогов; требуется экспертная проверка.'}
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {result.factors.map((f) => {
                          const pos = f.logit >= 0;
                          const widthPct = Math.min(100, (Math.abs(f.logit) / maxLogitAbs) * 100);
                          return (
                            <div key={f.label} className="text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-neutral-800">
                                  {f.label}: <span className="text-neutral-500">{f.valueName}</span>
                                </span>
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    pos ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {pos ? '+' : ''}
                                  {formatDec1(f.logit)}
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full bg-neutral-100">
                                <div
                                  className={`h-full ${pos ? 'bg-emerald-600' : 'bg-red-600'}`}
                                  style={{ width: `${widthPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="mt-3 border-t border-neutral-200 pt-2 text-[11px] text-neutral-500">
                      Коэффициенты отражают корреляции когорты и не являются причинным эффектом.
                    </p>
                  </div>

                  <div className="border border-neutral-200 p-4">
                    <h3 className="text-sm font-semibold text-neutral-900">Риски и недостающие данные</h3>
                    <ul className="mt-3 space-y-2.5">
                      {result.risks.map((r) => (
                        <li key={r.title} className="flex items-start gap-2 text-xs">
                          {r.severity === 'warn' ? (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                          ) : (
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-400" />
                          )}
                          <div>
                            <div className="font-semibold text-neutral-800">{r.title}</div>
                            <div className="text-[11px] leading-relaxed text-neutral-600">{r.detail}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="border border-neutral-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-neutral-900">Похожие исторические SKU</h3>
                      <p className="text-xs text-neutral-500">
                        Сопоставление по группе, направлению и словам названия / концепции. Нажмите строку для траектории
                        30/60/90 дн.
                      </p>
                    </div>
                    <div className="no-print relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-neutral-400" />
                      <input
                        type="text"
                        value={analogQuery}
                        onChange={(e) => setAnalogQuery(e.target.value)}
                        placeholder="Фильтр аналогов..."
                        className="w-48 rounded border border-neutral-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-500">
                          <th className="py-2 pr-3">SKU</th>
                          <th className="py-2 px-2 text-right">Выручка 90 дн.</th>
                          <th className="py-2 px-2 text-right">Маржа</th>
                          <th className="py-2 px-2 text-right">Рейтинг / отз.</th>
                          <th className="py-2 px-2 text-right">Точек</th>
                          <th className="py-2 px-2 text-center">ABC</th>
                          <th className="py-2 pl-2 text-right">Прирост 61–90</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200">
                        {filteredAnalogs.map((sku) => (
                          <tr
                            key={sku.id}
                            onClick={() => onSelectSku(sku)}
                            className="cursor-pointer transition-colors hover:bg-teal-50/50"
                          >
                            <td className="min-w-[210px] py-2.5 pr-3">
                              <div className="font-medium text-neutral-900">{sku.name}</div>
                              <div className="font-mono text-[11px] text-neutral-500 tabular-nums">
                                SKU {sku.id} · {sku.group}
                              </div>
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono font-medium text-neutral-900 tabular-nums">
                              {formatMoney(sku.revenue)}
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                              {formatPercent(sku.rate)}
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                              {sku.rating == null ? '—' : formatDec1(sku.rating)} / {formatInt(sku.reviews)}
                            </td>
                            <td className="whitespace-nowrap py-2.5 px-2 text-right font-mono text-neutral-700 tabular-nums">
                              {formatInt(sku.stores)}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono font-semibold text-neutral-800">
                              {sku.abc}
                            </td>
                            <td className="whitespace-nowrap py-2.5 pl-2 text-right font-semibold">
                              <span className={sku.target === 1 ? 'text-emerald-700' : 'text-amber-700'}>
                                {sku.target === 1 ? 'Есть' : 'Нет'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div
                  className={`border p-4 text-xs ${
                    result.recommendation.tier === 'high'
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : result.recommendation.tier === 'medium'
                      ? 'border-amber-200 bg-amber-50/50'
                      : 'border-neutral-200 bg-neutral-50'
                  }`}
                >
                  <div className="font-semibold text-neutral-900">
                    Рекомендуемый следующий шаг (правило MVP): {result.recommendation.headline}
                  </div>
                  <p className="mt-1 text-neutral-700">{result.recommendation.action}</p>
                  <p className="mt-2 text-[11px] text-neutral-500">
                    Размер группы: {result.groupSize} · категория: {result.categorySize}. Пороги 45% / 70%
                    демонстрационные и требуют калибровки под целевую бизнес-метрику.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
