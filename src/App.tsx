import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { DataImportView } from './components/DataImportView';
import { HistoricalAnalyticsView } from './components/HistoricalAnalyticsView';
import { LaunchEvaluatorView } from './components/LaunchEvaluatorView';
import { ModelAndPilotView } from './components/ModelAndPilotView';
import { SkuCatalogView } from './components/SkuCatalogView';
import { SkuDetailModal } from './components/SkuDetailModal';
import {
  DATASET,
  DEFAULT_SKU_ROWS,
  buildEmpiricalCoefficients,
  formatInt,
  getGroupsForCategory,
  getWaysForSelection,
} from './lib/predictor';
import type {
  DatasetSourceInfo,
  LaunchInput,
  ModelCoefficients,
  SavedScenario,
  Season,
  SkuRecord,
} from './types/launch';

type ActiveTab = 'estimate' | 'import' | 'history' | 'catalog' | 'method';

const STORAGE_KEY = 'predskazatel_saved_scenarios_v1';

const DEFAULT_INPUT: LaunchInput = {
  mode: 'existing',
  name: 'Комбуча облепиха-имбирь без сахара, 330 мл',
  conceptNote: 'Новый функциональный ферментированный напиток на натуральном соке',
  category: 'Напитки',
  group: 'Лимонады в стекле, пэт',
  way: 'Путь Напитки',
  customCategoryName: '',
  referenceCategory: 'Напитки',
  season: 'лето',
  geo: 'Москва и МО',
  stores: 240,
  price: 165,
  targetMarginRate: 46,
};

function readInitialStateFromUrl(): { tab: ActiveTab; input: LaunchInput } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawTab = params.get('tab');
    const tab: ActiveTab =
      rawTab === 'import' || rawTab === 'history' || rawTab === 'catalog' || rawTab === 'method'
        ? rawTab
        : 'estimate';

    if (!params.has('name') && !params.has('mode') && !params.has('cat')) {
      return { tab, input: DEFAULT_INPUT };
    }

    const seasonParam = params.get('season');
    const validSeason: Season =
      seasonParam === 'зима' || seasonParam === 'весна' || seasonParam === 'лето' || seasonParam === 'осень'
        ? seasonParam
        : DEFAULT_INPUT.season;

    return {
      tab,
      input: {
        mode: params.get('mode') === 'novel' ? 'novel' : 'existing',
        name: params.get('name') ?? DEFAULT_INPUT.name,
        conceptNote: params.get('note') ?? '',
        category: params.get('cat') ?? DEFAULT_INPUT.category,
        group: params.get('grp') ?? DEFAULT_INPUT.group,
        way: params.get('way') ?? DEFAULT_INPUT.way,
        customCategoryName: params.get('ncat') ?? '',
        referenceCategory: params.get('ref') ?? DEFAULT_INPUT.referenceCategory,
        season: validSeason,
        geo: params.get('geo') ?? DEFAULT_INPUT.geo,
        stores: Number(params.get('stores')) || DEFAULT_INPUT.stores,
        price: Number(params.get('price')) || DEFAULT_INPUT.price,
        targetMarginRate: Number(params.get('margin')) || DEFAULT_INPUT.targetMarginRate,
      },
    };
  } catch {
    return { tab: 'estimate', input: DEFAULT_INPUT };
  }
}

function readSavedScenarios(): SavedScenario[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [initial] = useState(readInitialStateFromUrl);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initial.tab);
  const [input, setInput] = useState<LaunchInput>(initial.input);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(readSavedScenarios);
  const [selectedSku, setSelectedSku] = useState<SkuRecord | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [activeRows, setActiveRows] = useState<SkuRecord[]>(DEFAULT_SKU_ROWS);
  const [activeCoef, setActiveCoef] = useState<ModelCoefficients>(DATASET.coef);
  const [sourceInfo, setSourceInfo] = useState<DatasetSourceInfo>({
    label: 'Базовая когорта ВкусВилл 2026',
    sourceType: 'builtin',
    rowCount: DEFAULT_SKU_ROWS.length,
    loadedAt: 'встроено',
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedScenarios));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedScenarios]);

  const handleSaveScenario = (score: number | null, adequate: boolean) => {
    const item: SavedScenario = {
      ...input,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(),
      score,
      adequate,
    };
    setSavedScenarios((prev) => [item, ...prev].slice(0, 12));
  };

  const handleLoadScenario = (scenario: SavedScenario) => {
    setInput({
      mode: scenario.mode || 'existing',
      name: scenario.name,
      conceptNote: scenario.conceptNote || '',
      category: scenario.category,
      group: scenario.group,
      way: scenario.way,
      customCategoryName: scenario.customCategoryName || '',
      referenceCategory: scenario.referenceCategory || '',
      season: scenario.season,
      geo: scenario.geo,
      stores: scenario.stores,
      price: scenario.price,
      targetMarginRate: scenario.targetMarginRate || 45,
    });
  };

  const handleDeleteScenario = (id: string) => {
    setSavedScenarios((prev) => prev.filter((s) => s.id !== id));
  };

  const handleUseSkuAsTemplate = (sku: SkuRecord) => {
    const validSeason: Season =
      sku.season === 'зима' || sku.season === 'весна' || sku.season === 'лето' || sku.season === 'осень'
        ? sku.season
        : 'лето';
    setInput({
      mode: 'existing',
      name: `Новый аналог: ${sku.name}`,
      conceptNote: `На основе референса SKU ${sku.id}`,
      category: sku.category,
      group: sku.group,
      way: sku.way,
      customCategoryName: '',
      referenceCategory: sku.category,
      season: validSeason,
      geo: 'Москва и МО',
      stores: sku.stores,
      price: Math.round(sku.price),
      targetMarginRate: Math.round(sku.rate * 100),
    });
    setActiveTab('estimate');
  };

  const handleSelectCategoryForEstimate = (category: string) => {
    const groups = getGroupsForCategory(category, activeRows);
    const group = groups[0] || '';
    const ways = getWaysForSelection(category, group, activeRows);
    const way = ways[0] || '';
    setInput((prev) => ({
      ...prev,
      mode: 'existing',
      name: `Новая придуманная позиция (${category})`,
      category,
      group,
      way,
    }));
    setActiveTab('estimate');
  };

  const handleReplaceHistoricalDataset = (rows: SkuRecord[], info: DatasetSourceInfo) => {
    setActiveRows(rows);
    setActiveCoef(buildEmpiricalCoefficients(rows));
    setSourceInfo(info);

    const firstCat = rows[0]?.category || '';
    const groups = getGroupsForCategory(firstCat, rows);
    const grp = groups[0] || '';
    const ways = getWaysForSelection(firstCat, grp, rows);
    setInput((prev) => ({
      ...prev,
      category: firstCat,
      group: grp,
      way: ways[0] || '',
      referenceCategory: firstCat,
    }));
  };

  const handleResetDataset = () => {
    setActiveRows(DEFAULT_SKU_ROWS);
    setActiveCoef(DATASET.coef);
    setSourceInfo({
      label: 'Базовая когорта ВкусВилл 2026',
      sourceType: 'builtin',
      rowCount: DEFAULT_SKU_ROWS.length,
      loadedAt: 'встроено',
    });
    setInput(DEFAULT_INPUT);
  };

  const handleCopyTestLink = async () => {
    const params = new URLSearchParams();
    params.set('tab', 'estimate');
    params.set('mode', input.mode);
    if (input.name) params.set('name', input.name);
    if (input.conceptNote) params.set('note', input.conceptNote);
    if (input.mode === 'existing') {
      if (input.category) params.set('cat', input.category);
      if (input.group) params.set('grp', input.group);
      if (input.way) params.set('way', input.way);
    } else {
      if (input.customCategoryName) params.set('ncat', input.customCategoryName);
      if (input.referenceCategory) params.set('ref', input.referenceCategory);
    }
    params.set('season', input.season);
    if (input.geo) params.set('geo', input.geo);
    params.set('stores', String(input.stores));
    params.set('price', String(input.price));
    params.set('margin', String(input.targetMarginRate));

    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', `?${params.toString()}`);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'estimate', label: 'Оценка новинки' },
    { id: 'import', label: 'Загрузка данных' },
    { id: 'history', label: 'Историческая аналитика' },
    { id: 'catalog', label: 'Каталог SKU' },
    { id: 'method', label: 'Модель и пилот' },
  ];

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#132228]">
      <header className="no-print border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <div className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight text-neutral-900">
            Предсказатель
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Разделы приложения">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`whitespace-nowrap rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Печать / PDF
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] px-4 py-5 sm:px-6">
        {activeTab === 'estimate' && (
          <LaunchEvaluatorView
            input={input}
            activeRows={activeRows}
            activeCoef={activeCoef}
            onChangeInput={setInput}
            savedScenarios={savedScenarios}
            onSaveScenario={handleSaveScenario}
            onLoadScenario={handleLoadScenario}
            onDeleteScenario={handleDeleteScenario}
            onSelectSku={setSelectedSku}
            onCopyTestLink={handleCopyTestLink}
            copiedLink={copiedLink}
          />
        )}

        {activeTab === 'import' && (
          <DataImportView
            activeRows={activeRows}
            activeCoef={activeCoef}
            sourceInfo={sourceInfo}
            onReplaceHistoricalDataset={handleReplaceHistoricalDataset}
            onResetDataset={handleResetDataset}
            onOpenNewProductInEvaluator={(idea) => {
              setInput(idea);
              setActiveTab('estimate');
            }}
          />
        )}

        {activeTab === 'history' && (
          <HistoricalAnalyticsView
            rows={activeRows}
            isCustomDataset={sourceInfo.sourceType !== 'builtin'}
            onSelectCategoryForEstimate={handleSelectCategoryForEstimate}
          />
        )}

        {activeTab === 'catalog' && <SkuCatalogView rows={activeRows} onSelectSku={setSelectedSku} />}

        {activeTab === 'method' && <ModelAndPilotView />}
      </main>

      <footer className="no-print mx-auto max-w-[1320px] border-t border-neutral-200 px-4 py-4 text-[11px] text-neutral-500 sm:px-6">
        Активная база: {sourceInfo.label} ({formatInt(activeRows.length)} зрелых SKU). Все расчёты, импорт Excel/CSV и
        ссылки на Google Таблицы выполняются в браузере.
      </footer>

      <SkuDetailModal
        sku={selectedSku}
        onClose={() => setSelectedSku(null)}
        onUseAsTemplate={handleUseSkuAsTemplate}
      />
    </div>
  );
}
