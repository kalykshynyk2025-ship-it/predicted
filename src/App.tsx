import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Database,
  FlaskConical,
  Home,
  Layers,
  Menu,
  Package,
  Printer,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { AnalyticsDashboardView } from './components/AnalyticsDashboardView';
import { CategoriesView } from './components/CategoriesView';
import { DataImportView } from './components/DataImportView';
import { ForecastsView } from './components/ForecastsView';
import { HistoryView } from './components/HistoryView';
import { HomeDashboardView } from './components/HomeDashboardView';
import { LaunchEvaluatorView } from './components/LaunchEvaluatorView';
import { ModelAndPilotView } from './components/ModelAndPilotView';
import { SkuCatalogView } from './components/SkuCatalogView';
import { SkuDetailModal } from './components/SkuDetailModal';
import {
  analyzeNewProduct,
  computeChronologicalValidation,
  formatInt,
  getUniqueCategories,
  getUniqueGroups,
  getUniqueWays,
} from './lib/analyticsEngine';
import {
  addSavedAnalysisToRepository,
  commitDatasetToRepository,
  createInitialRepositoryState,
  getActiveVersion,
  loadRepositoryState,
  saveRepositoryState,
} from './lib/dataRepository';
import type {
  DatasetFunnelStats,
  LaunchAnalysisResult,
  LaunchInput,
  RepositoryState,
  SaveMode,
  SavedAnalysisRecord,
  Season,
  SkuRecord,
} from './types/launch';

type ActiveTab =
  | 'home'
  | 'estimate'
  | 'database'
  | 'analytics'
  | 'categories'
  | 'catalog'
  | 'forecasts'
  | 'history'
  | 'method';

function buildDefaultInputForRows(rows: SkuRecord[]): LaunchInput {
  const categories = getUniqueCategories(rows);
  const firstCat = categories[0] || '';
  const groups = getUniqueGroups(rows, firstCat);
  const firstGroup = groups[0] || '';
  const ways = getUniqueWays(rows, firstCat, firstGroup);

  return {
    name: '',
    description: '',
    category: firstCat,
    customCategory: '',
    useCustomCategory: categories.length === 0,
    group: firstGroup,
    customGroup: '',
    way: ways[0] || '',
    price: 165,
    costPrice: 82,
    season: 'лето',
    plannedLaunchDate: '2026-07-01',
    stores: 200,
    geo: 'Москва и МО',
    targetAudience: '',
    competitiveAdvantages: '',
  };
}

function readInitialUrlParams(): { tab: ActiveTab; partialInput: Partial<LaunchInput> } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawTab = params.get('tab');
    const validTabs: ActiveTab[] = [
      'home',
      'estimate',
      'database',
      'analytics',
      'categories',
      'catalog',
      'forecasts',
      'history',
      'method',
    ];
    const tab: ActiveTab = validTabs.includes(rawTab as ActiveTab) ? (rawTab as ActiveTab) : 'home';

    if (!params.has('name') && !params.has('cat') && !params.has('customCat')) {
      return { tab, partialInput: {} };
    }

    const seasonParam = params.get('season');
    const validSeason: Season =
      seasonParam === 'зима' || seasonParam === 'весна' || seasonParam === 'лето' || seasonParam === 'осень'
        ? seasonParam
        : 'лето';

    return {
      tab,
      partialInput: {
        name: params.get('name') ?? '',
        description: params.get('desc') ?? '',
        category: params.get('cat') ?? '',
        group: params.get('grp') ?? '',
        way: params.get('way') ?? '',
        customCategory: params.get('customCat') ?? '',
        useCustomCategory: params.get('useCustom') === '1',
        price: Number(params.get('price')) || 165,
        costPrice: Number(params.get('cost')) || 82,
        season: validSeason,
        plannedLaunchDate: params.get('launchDate') || '2026-07-01',
        stores: Number(params.get('stores')) || 200,
        geo: params.get('geo') ?? 'Москва и МО',
        targetAudience: params.get('ta') ?? '',
        competitiveAdvantages: params.get('adv') ?? '',
      },
    };
  } catch {
    return { tab: 'home', partialInput: {} };
  }
}

export default function App() {
  const [urlInit] = useState(readInitialUrlParams);
  const [activeTab, setActiveTab] = useState<ActiveTab>(urlInit.tab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [repoState, setRepoState] = useState<RepositoryState>(() => createInitialRepositoryState());
  const [hydrated, setHydrated] = useState(false);

  const activeVersion = useMemo(() => getActiveVersion(repoState), [repoState]);
  const activeRows = activeVersion.rows;

  const [input, setInput] = useState<LaunchInput>(() => ({
    ...buildDefaultInputForRows(activeRows),
    ...urlInit.partialInput,
  }));

  const [analysisResult, setAnalysisResult] = useState<LaunchAnalysisResult | null>(null);
  const [selectedSku, setSelectedSku] = useState<SkuRecord | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Hydrate repository from IndexedDB on mount
  useEffect(() => {
    let alive = true;
    loadRepositoryState().then((loaded) => {
      if (!alive) return;
      setRepoState(loaded);
      const active = getActiveVersion(loaded);
      const cats = getUniqueCategories(active.rows);
      setInput((prev) => {
        if (prev.useCustomCategory || (prev.category && cats.includes(prev.category))) {
          return prev;
        }
        const firstCat = cats[0] || '';
        const groups = getUniqueGroups(active.rows, firstCat);
        const firstGrp = groups[0] || '';
        const ways = getUniqueWays(active.rows, firstCat, firstGrp);
        return {
          ...prev,
          category: firstCat,
          group: firstGrp,
          way: ways[0] || '',
        };
      });
      setHydrated(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Persist repository mutations to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    void saveRepositoryState(repoState);
  }, [repoState, hydrated]);

  const activeValidation = useMemo(
    () => computeChronologicalValidation(activeRows, activeVersion.isBuiltin),
    [activeRows, activeVersion.isBuiltin]
  );

  const activeFormattedDate = useMemo(() => {
    try {
      return new Date(activeVersion.createdAt).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return activeVersion.createdAt;
    }
  }, [activeVersion.createdAt]);

  const syncInputToRows = (rows: SkuRecord[]) => {
    const cats = getUniqueCategories(rows);
    const firstCat = cats[0] || '';
    const groups = getUniqueGroups(rows, firstCat);
    const firstGrp = groups[0] || '';
    const ways = getUniqueWays(rows, firstCat, firstGrp);

    setInput((prev) => {
      if (prev.useCustomCategory) return prev;
      if (prev.category && cats.includes(prev.category)) return prev;
      return {
        ...prev,
        category: firstCat,
        group: firstGrp,
        way: ways[0] || '',
      };
    });
  };

  const handleCommitDataset = (params: {
    saveMode: SaveMode;
    label: string;
    fileNames: string[];
    incomingRows: SkuRecord[];
    incomingFunnel: DatasetFunnelStats;
  }): string => {
    const { nextState, summary } = commitDatasetToRepository(repoState, params);
    setRepoState(nextState);
    if (params.saveMode !== 'comparison') {
      const nextActive = getActiveVersion(nextState);
      syncInputToRows(nextActive.rows);
      setAnalysisResult(null);
    }
    return summary;
  };

  const handleSwitchVersion = (versionId: string) => {
    const target = repoState.versions.find((v) => v.id === versionId);
    if (!target) return;
    setRepoState((prev) => ({
      ...prev,
      activeVersionId: target.id,
    }));
    syncInputToRows(target.rows);
    setAnalysisResult(null);
  };

  const handleResetToBuiltin = () => {
    const fresh = createInitialRepositoryState();
    setRepoState((prev) => ({
      ...fresh,
      savedAnalyses: prev.savedAnalyses,
    }));
    const builtin = getActiveVersion(fresh);
    syncInputToRows(builtin.rows);
    setAnalysisResult(null);
  };

  const handleRunAnalysis = () => {
    const result = analyzeNewProduct(input, activeRows, activeVersion.label, activeValidation);
    setAnalysisResult(result);

    const saved: SavedAnalysisRecord = {
      id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: result.analyzedAt,
      datasetVersionId: activeVersion.id,
      datasetLabel: activeVersion.label,
      input: { ...input },
      result,
    };
    setRepoState((prev) => addSavedAnalysisToRepository(prev, saved));
  };

  const handleSaveBatchResults = (records: Array<{ input: LaunchInput; result: LaunchAnalysisResult }>) => {
    setRepoState((prev) => {
      let next = prev;
      for (const rec of [...records].reverse()) {
        next = addSavedAnalysisToRepository(next, {
          id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: rec.result.analyzedAt,
          datasetVersionId: activeVersion.id,
          datasetLabel: activeVersion.label,
          input: rec.input,
          result: rec.result,
        });
      }
      return next;
    });
  };

  const handleUseSkuAsTemplate = (sku: SkuRecord) => {
    const validSeason: Season =
      sku.season === 'зима' || sku.season === 'весна' || sku.season === 'лето' || sku.season === 'осень'
        ? sku.season
        : 'лето';
    const nextInput: LaunchInput = {
      name: `Новинка по аналогу: ${sku.name}`,
      description: `На основе референса SKU ${sku.id}`,
      category: sku.category,
      customCategory: '',
      useCustomCategory: false,
      group: sku.group,
      customGroup: '',
      way: sku.way,
      price: Math.round(sku.price),
      costPrice: sku.costPrice !== null ? Math.round(sku.costPrice) : Math.round(sku.price * (1 - sku.rate)),
      season: validSeason,
      plannedLaunchDate: '2026-07-01',
      stores: sku.stores,
      geo: 'Москва и МО',
      targetAudience: '',
      competitiveAdvantages: '',
    };
    setInput(nextInput);
    setAnalysisResult(analyzeNewProduct(nextInput, activeRows, activeVersion.label, activeValidation));
    setActiveTab('estimate');
  };

  const handleAnalyzeCategory = (category: string, group?: string) => {
    const groups = getUniqueGroups(activeRows, category);
    const grp = group || groups[0] || '';
    const ways = getUniqueWays(activeRows, category, grp);
    const nextInput: LaunchInput = {
      ...input,
      useCustomCategory: false,
      category,
      group: grp,
      way: ways[0] || '',
      name: input.name || `Новая позиция (${category})`,
    };
    setInput(nextInput);
    setAnalysisResult(null);
    setActiveTab('estimate');
  };

  const handleCopyTestLink = async () => {
    const params = new URLSearchParams();
    params.set('tab', 'estimate');
    if (input.name) params.set('name', input.name);
    if (input.description) params.set('desc', input.description);
    params.set('useCustom', input.useCustomCategory ? '1' : '0');
    if (input.useCustomCategory) {
      if (input.customCategory) params.set('customCat', input.customCategory);
    } else {
      if (input.category) params.set('cat', input.category);
      if (input.group) params.set('grp', input.group);
      if (input.way) params.set('way', input.way);
    }
    params.set('price', String(input.price));
    params.set('cost', String(input.costPrice));
    params.set('season', input.season);
    params.set('launchDate', input.plannedLaunchDate);
    params.set('stores', String(input.stores));
    if (input.geo) params.set('geo', input.geo);
    if (input.targetAudience) params.set('ta', input.targetAudience);
    if (input.competitiveAdvantages) params.set('adv', input.competitiveAdvantages);

    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', `?${params.toString()}`);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard may be restricted in iframe
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Главная', icon: Home },
    { id: 'estimate', label: 'Анализ новинки', icon: FlaskConical },
    { id: 'database', label: 'База данных', icon: Database },
    { id: 'analytics', label: 'Историческая аналитика', icon: BarChart3 },
    { id: 'categories', label: 'Категории', icon: Layers },
    { id: 'catalog', label: 'Товары-аналоги', icon: Package },
    { id: 'forecasts', label: 'Прогнозы', icon: TrendingUp },
    { id: 'history', label: 'История анализов', icon: Clock },
    { id: 'method', label: 'Модели и качество прогнозов', icon: ShieldCheck },
  ];

  const activeNavMeta = navItems.find((n) => n.id === activeTab) || navItems[0];

  const handleSelectNav = (id: ActiveTab) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#1F2937]">
      <div className="flex min-h-screen">
        {/* Sidebar (Desktop) */}
        <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-emerald-950/15 bg-[#14533D] text-white lg:flex">
          <div className="border-b border-white/15 px-5 py-5">
            <div className="text-xl font-extrabold tracking-tight text-white">ВКУСЛАБ</div>
            <div className="mt-1 text-[11px] leading-snug text-emerald-100/80">
              Лаборатория прогнозирования успешности новинок
            </div>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Главное меню">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#ECFDF5] text-[#14533D]'
                      : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="leading-snug">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-white/15 px-4 py-4 text-[11px] text-emerald-100/80">
            <div className="font-semibold text-white">Активная версия v{activeVersion.versionNumber}</div>
            <div className="mt-0.5 truncate">{activeVersion.label}</div>
            <div className="mt-1 font-mono text-emerald-200 tabular-nums">
              {formatInt(activeRows.length)} SKU · {activeVersion.categoriesCount} категорий
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-gray-900/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-10 flex w-72 flex-col bg-[#14533D] text-white">
              <div className="flex items-center justify-between border-b border-white/15 px-5 py-4">
                <div>
                  <div className="text-lg font-extrabold">ВКУСЛАБ</div>
                  <div className="text-[11px] text-emerald-100/80">Аналитика новинок</div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded p-1 text-white/80 hover:bg-white/10"
                  aria-label="Закрыть меню"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 px-3 py-4">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded px-3 py-2.5 text-left text-xs font-semibold ${
                        active ? 'bg-[#ECFDF5] text-[#14533D]' : 'text-emerald-50 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Shell */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print border-b border-emerald-900/15 bg-white px-4 py-3 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="rounded border border-gray-300 p-1.5 text-gray-700 hover:bg-gray-50 lg:hidden"
                  aria-label="Открыть навигацию"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-gray-900">{activeNavMeta.label}</span>
                    <span className="hidden rounded bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#14533D] sm:inline-block">
                      ВКУСЛАБ
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('database')}
                    className="mt-0.5 flex flex-wrap items-center gap-1.5 text-left text-xs text-gray-600 hover:text-[#14533D]"
                  >
                    <Activity className="h-3.5 w-3.5 shrink-0 text-[#14533D]" />
                    <span>
                      Аналитика построена на базе:{' '}
                      <span className="font-semibold text-gray-900">{activeVersion.label}</span>,{' '}
                      <span className="font-mono text-[11px] text-gray-600 tabular-nums">
                        {activeFormattedDate}
                      </span>{' '}
                      <span className="font-mono text-[11px] text-[#14533D] tabular-nums">
                        ({formatInt(activeRows.length)} SKU)
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('database')}
                  className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100"
                >
                  <Database className="h-3.5 w-3.5" />
                  Загрузить таблицу
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Печать / PDF</span>
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-5 sm:px-6">
            {activeTab === 'home' && (
              <HomeDashboardView
                activeVersion={activeVersion}
                comparisonCount={repoState.comparisonDataset?.rows.length ?? null}
                savedAnalyses={repoState.savedAnalyses}
                onNavigate={(t) => setActiveTab(t)}
              />
            )}

            {activeTab === 'estimate' && (
              <LaunchEvaluatorView
                input={input}
                activeRows={activeRows}
                sourceLabel={activeVersion.label}
                analysisResult={analysisResult}
                onChangeInput={setInput}
                onRunAnalysis={handleRunAnalysis}
                onSelectSku={setSelectedSku}
                onCopyTestLink={handleCopyTestLink}
                copiedLink={copiedLink}
              />
            )}

            {activeTab === 'database' && (
              <DataImportView
                activeVersion={activeVersion}
                versions={repoState.versions}
                comparisonLabel={repoState.comparisonDataset?.label ?? null}
                comparisonCount={repoState.comparisonDataset?.rows.length ?? null}
                onCommitDataset={handleCommitDataset}
                onSwitchVersion={handleSwitchVersion}
                onResetToBuiltin={handleResetToBuiltin}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsDashboardView
                rows={activeRows}
                funnel={activeVersion.funnel}
                sourceLabel={activeVersion.label}
                onSelectSku={setSelectedSku}
              />
            )}

            {activeTab === 'categories' && (
              <CategoriesView
                rows={activeRows}
                sourceLabel={activeVersion.label}
                onAnalyzeCategory={handleAnalyzeCategory}
              />
            )}

            {activeTab === 'catalog' && (
              <SkuCatalogView
                rows={activeRows}
                sourceLabel={activeVersion.label}
                comparisonDataset={repoState.comparisonDataset}
                onSelectSku={setSelectedSku}
              />
            )}

            {activeTab === 'forecasts' && (
              <ForecastsView
                activeRows={activeRows}
                sourceLabel={activeVersion.label}
                validation={activeValidation}
                savedAnalyses={repoState.savedAnalyses}
                currentAnalysis={analysisResult}
                onOpenInputInEvaluator={(loadedInput, loadedResult) => {
                  setInput(loadedInput);
                  setAnalysisResult(loadedResult || null);
                  setActiveTab('estimate');
                }}
                onSaveBatchResults={handleSaveBatchResults}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                savedAnalyses={repoState.savedAnalyses}
                versions={repoState.versions}
                activeVersionId={activeVersion.id}
                onOpenSavedResult={(rec) => {
                  setInput(rec.input);
                  setAnalysisResult(rec.result);
                  setActiveTab('estimate');
                }}
                onRerunOnActiveDb={(loadedInput) => {
                  setInput(loadedInput);
                  setAnalysisResult(
                    analyzeNewProduct(loadedInput, activeRows, activeVersion.label, activeValidation)
                  );
                  setActiveTab('estimate');
                }}
                onSwitchVersion={handleSwitchVersion}
              />
            )}

            {activeTab === 'method' && (
              <ModelAndPilotView
                validation={activeValidation}
                activeRowCount={activeRows.length}
                sourceLabel={activeVersion.label}
              />
            )}
          </main>

          <footer className="no-print border-t border-emerald-900/15 bg-white/70 px-4 py-3 text-[11px] text-gray-500 sm:px-6">
            ВКУСЛАБ · Лаборатория прогнозирования успешности новинок · База:{' '}
            <span className="font-medium text-gray-800">{activeVersion.label}</span> (
            {formatInt(activeRows.length)} SKU)
          </footer>
        </div>
      </div>

      <SkuDetailModal
        sku={selectedSku}
        onClose={() => setSelectedSku(null)}
        onUseAsTemplate={handleUseSkuAsTemplate}
      />
    </div>
  );
}
