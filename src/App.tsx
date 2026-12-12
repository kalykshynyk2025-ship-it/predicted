import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { HistoricalAnalyticsView } from './components/HistoricalAnalyticsView';
import { LaunchEvaluatorView } from './components/LaunchEvaluatorView';
import { ModelAndPilotView } from './components/ModelAndPilotView';
import { SkuCatalogView } from './components/SkuCatalogView';
import { SkuDetailModal } from './components/SkuDetailModal';
import { getGroupsForCategory, getWaysForSelection } from './lib/predictor';
import type { LaunchInput, SavedScenario, Season, SkuRecord } from './types/launch';

type ActiveTab = 'estimate' | 'history' | 'catalog' | 'method';

const STORAGE_KEY = 'predskazatel_saved_scenarios_v1';

const DEFAULT_INPUT: LaunchInput = {
  name: 'Лимонад клубника-мята, 330 мл',
  category: 'Напитки',
  group: 'Лимонады в стекле, пэт',
  way: 'Путь Напитки',
  season: 'лето',
  geo: 'Москва и МО',
  stores: 250,
  price: 149,
};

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
  const [activeTab, setActiveTab] = useState<ActiveTab>('estimate');
  const [input, setInput] = useState<LaunchInput>(DEFAULT_INPUT);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(readSavedScenarios);
  const [selectedSku, setSelectedSku] = useState<SkuRecord | null>(null);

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
      name: scenario.name,
      category: scenario.category,
      group: scenario.group,
      way: scenario.way,
      season: scenario.season,
      geo: scenario.geo,
      stores: scenario.stores,
      price: scenario.price,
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
      name: `${sku.name} (аналог)`,
      category: sku.category,
      group: sku.group,
      way: sku.way,
      season: validSeason,
      geo: 'Москва и МО',
      stores: sku.stores,
      price: Math.round(sku.price),
    });
    setActiveTab('estimate');
  };

  const handleSelectCategoryForEstimate = (category: string) => {
    const groups = getGroupsForCategory(category);
    const group = groups[0] || '';
    const ways = getWaysForSelection(category, group);
    const way = ways[0] || '';
    setInput((prev) => ({
      ...prev,
      name: `Новая позиция: ${category}`,
      category,
      group,
      way,
    }));
    setActiveTab('estimate');
  };

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'estimate', label: 'Оценка новинки' },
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
            onChangeInput={setInput}
            savedScenarios={savedScenarios}
            onSaveScenario={handleSaveScenario}
            onLoadScenario={handleLoadScenario}
            onDeleteScenario={handleDeleteScenario}
            onSelectSku={setSelectedSku}
          />
        )}

        {activeTab === 'history' && (
          <HistoricalAnalyticsView onSelectCategoryForEstimate={handleSelectCategoryForEstimate} />
        )}

        {activeTab === 'catalog' && <SkuCatalogView onSelectSku={setSelectedSku} />}

        {activeTab === 'method' && <ModelAndPilotView />}
      </main>

      <footer className="no-print mx-auto max-w-[1320px] border-t border-neutral-200 px-4 py-4 text-[11px] text-neutral-500 sm:px-6">
        Источник исторических данных: novelty_launch_2026 3.xlsx (Sheet1, 2 064 зрелых SKU с закрытым окном 90 дней).
        Расчёты выполняются локально в браузере.
      </footer>

      <SkuDetailModal
        sku={selectedSku}
        onClose={() => setSelectedSku(null)}
        onUseAsTemplate={handleUseSkuAsTemplate}
      />
    </div>
  );
}
