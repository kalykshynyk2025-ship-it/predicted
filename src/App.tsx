import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Database,
  FlaskConical,
  Home,
  Layers,
  Link2,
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
  createDefaultGoogleSheets,
  createInitialRepositoryState,
  getActiveVersion,
  getAllExternalRecords,
  loadRepositoryState,
  mergeFindingsIntoExternalSources,
  removeExternalSourceFromRepository,
  removeGoogleSheetSourceFromRepository,
  saveExpertAssessmentToRepository,
  saveRepositoryState,
  upsertExternalSourceInRepository,
  upsertGoogleSheetSourceInRepository,
} from './lib/dataRepository';
import { searchLiveExternalAnalogs } from './lib/externalSources';
import { normalizeMeasureUnit } from './lib/units';
import type {
  DatasetFunnelStats,
  ExpertAssessmentRecord,
  ExternalSourceConfig,
  GoogleSheetSourceConfig,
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

const EMPTY_FUNNEL: DatasetFunnelStats = {
  totalUploaded: 0,
  startedSales: 0,
  matureClosed: 0,
  positiveGrowth: 0,
};

function buildDefaultInputForRows(rows: SkuRecord[]): LaunchInput {
  const categories = getUniqueCategories(rows);
  const firstCat = categories[0] || '';
  const groups = getUniqueGroups(rows, firstCat);
  const firstGroup = groups[0] || '';
  const ways = getUniqueWays(rows, firstCat, firstGroup);

  return {
    name: '',
    description: '',
    ingredients: '',
    category: firstCat,
    customCategory: '',
    useCustomCategory: categories.length === 0,
    group: firstGroup,
    customGroup: '',
    way: ways[0] || '',
    packageSize: 0,
    packageUnit: 'г',
    price: 0,
    costPrice: 0,
    season: 'лето',
    plannedLaunchDate: new Date().toISOString().slice(0, 10),
    stores: 0,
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
    const parsedUnit = normalizeMeasureUnit(params.get('pkgUnit')) || 'г';

    return {
      tab,
      partialInput: {
        name: params.get('name') ?? '',
        description: params.get('desc') ?? '',
        ingredients: params.get('ing') ?? '',
        category: params.get('cat') ?? '',
        group: params.get('grp') ?? '',
        way: params.get('way') ?? '',
        customCategory: params.get('customCat') ?? '',
        useCustomCategory: params.get('useCustom') === '1',
        packageSize: Number(params.get('pkgSize')) || 0,
        packageUnit: parsedUnit,
        price: Number(params.get('price')) || 0,
        costPrice: Number(params.get('cost')) || 0,
        season: validSeason,
        plannedLaunchDate: params.get('launchDate') || new Date().toISOString().slice(0, 10),
        stores: Number(params.get('stores')) || 0,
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
  const activeRows = activeVersion?.rows || [];
  const activeFunnel = activeVersion?.funnel || EMPTY_FUNNEL;
  const activeSourceLabel = activeVersion?.label || 'Внутренняя база не загружена';
  const externalRecords = useMemo(() => getAllExternalRecords(repoState), [repoState]);
  const pastExpertAssessments = useMemo(
    () =>
      repoState.savedAnalyses
        .map((s) => s.expertAssessment)
        .filter((e): e is ExpertAssessmentRecord => Boolean(e)),
    [repoState.savedAnalyses]
  );

  const [input, setInput] = useState<LaunchInput>(() => ({
    ...buildDefaultInputForRows(activeRows),
    ...urlInit.partialInput,
  }));

  const [useExternalInAnalysis, setUseExternalInAnalysis] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<LaunchAnalysisResult | null>(null);
  const [currentAnalysisId, setCurrentAnalysisId] = useState<string | null>(null);
  const [selectedSku, setSelectedSku] = useState<SkuRecord | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [openAddGoogleSheetSignal, setOpenAddGoogleSheetSignal] = useState(0);

  const currentSavedRecord = useMemo(
    () =>
      currentAnalysisId
        ? repoState.savedAnalyses.find((a) => a.id === currentAnalysisId) || null
        : null,
    [currentAnalysisId, repoState.savedAnalyses]
  );

  // Hydrate repository from IndexedDB on mount
  useEffect(() => {
    let alive = true;
    loadRepositoryState().then((loaded) => {
      if (!alive) return;
      setRepoState(loaded);
      const active = getActiveVersion(loaded);
      const rows = active?.rows || [];
      const cats = getUniqueCategories(rows);
      setInput((prev) => {
        if (prev.useCustomCategory || (prev.category && cats.includes(prev.category))) {
          return prev;
        }
        const firstCat = cats[0] || '';
        const groups = getUniqueGroups(rows, firstCat);
        const firstGrp = groups[0] || '';
        const ways = getUniqueWays(rows, firstCat, firstGrp);
        return {
          ...prev,
          useCustomCategory: cats.length === 0 ? true : prev.useCustomCategory,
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
    () => computeChronologicalValidation(activeRows, Boolean(activeVersion?.isBuiltin)),
    [activeRows, activeVersion?.isBuiltin]
  );

  const activeFormattedDate = useMemo(() => {
    if (!activeVersion) return '';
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
  }, [activeVersion]);

  const syncInputToRows = (rows: SkuRecord[]) => {
    const cats = getUniqueCategories(rows);
    const firstCat = cats[0] || '';
    const groups = getUniqueGroups(rows, firstCat);
    const firstGrp = groups[0] || '';
    const ways = getUniqueWays(rows, firstCat, firstGrp);

    setInput((prev) => {
      if (cats.length === 0) {
        return {
          ...prev,
          useCustomCategory: true,
          category: '',
          group: '',
          way: '',
        };
      }
      if (prev.useCustomCategory) return prev;
      if (prev.category && cats.includes(prev.category)) return prev;
      return {
        ...prev,
        useCustomCategory: false,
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
      syncInputToRows(nextActive?.rows || []);
      setAnalysisResult(null);
      setCurrentAnalysisId(null);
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
    setCurrentAnalysisId(null);
  };

  const handleClearAllInternalData = () => {
    setRepoState((prev) => ({
      ...prev,
      activeVersionId: '',
      versions: [],
      comparisonDataset: null,
    }));
    syncInputToRows([]);
    setAnalysisResult(null);
    setCurrentAnalysisId(null);
  };

  const handleUpsertExternalSource = (source: ExternalSourceConfig) => {
    setRepoState((prev) => upsertExternalSourceInRepository(prev, source));
  };

  const handleRemoveExternalSource = (sourceId: string) => {
    setRepoState((prev) => removeExternalSourceFromRepository(prev, sourceId));
  };

  const handleUpsertGoogleSheet = (sheet: GoogleSheetSourceConfig) => {
    setRepoState((prev) => upsertGoogleSheetSourceInRepository(prev, sheet));
  };

  const handleRemoveGoogleSheet = (sheetId: string) => {
    setRepoState((prev) => removeGoogleSheetSourceFromRepository(prev, sheetId));
  };

  const handleOpenConnectGoogleSheet = () => {
    setActiveTab('database');
    setOpenAddGoogleSheetSignal((n) => n + 1);
  };

  const executeAnalysisForInput = async (targetInput: LaunchInput) => {
    setIsAnalyzing(true);
    try {
      let liveSearchResults = [] as ReturnType<typeof getAllExternalRecords>;
      let sourceLogs = [] as LaunchAnalysisResult['explainability']['externalSourcesChecked'];

      if (useExternalInAnalysis && repoState.externalSources.some((s) => s.enabled)) {
        const live = await searchLiveExternalAnalogs(targetInput, repoState.externalSources);
        liveSearchResults = live.results;
        sourceLogs = live.logs;
      }

      const result = analyzeNewProduct(
        targetInput,
        activeRows,
        activeSourceLabel,
        activeValidation,
        {
          syncedRecords: externalRecords,
          liveSearchResults,
          sourceLogs,
          pastExpertAssessments,
        }
      );

      const newId = `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const saved: SavedAnalysisRecord = {
        id: newId,
        createdAt: result.analyzedAt,
        datasetVersionId: activeVersion?.id || 'none',
        datasetLabel: activeSourceLabel,
        input: { ...targetInput },
        result,
      };

      setAnalysisResult(result);
      setCurrentAnalysisId(newId);
      setRepoState((prev) => {
        const mergedExternal =
          liveSearchResults.length > 0
            ? mergeFindingsIntoExternalSources(prev, liveSearchResults)
            : prev;
        return addSavedAnalysisToRepository(mergedExternal, saved);
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRunAnalysis = () => {
    void executeAnalysisForInput(input);
  };

  const handleSaveExpertAssessment = (
    draft: Omit<ExpertAssessmentRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!currentAnalysisId) return;
    const now = new Date().toISOString();
    const record: ExpertAssessmentRecord = {
      ...draft,
      id: currentSavedRecord?.expertAssessment?.id || `exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: currentSavedRecord?.expertAssessment?.createdAt || now,
      updatedAt: now,
    };
    setRepoState((prev) => saveExpertAssessmentToRepository(prev, currentAnalysisId, record));
  };

  const handleSaveBatchResults = (records: Array<{ input: LaunchInput; result: LaunchAnalysisResult }>) => {
    setRepoState((prev) => {
      let next = prev;
      for (const rec of [...records].reverse()) {
        next = addSavedAnalysisToRepository(next, {
          id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: rec.result.analyzedAt,
          datasetVersionId: activeVersion?.id || 'none',
          datasetLabel: activeSourceLabel,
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
      ingredients: sku.ingredients || '',
      category: sku.category,
      customCategory: '',
      useCustomCategory: false,
      group: sku.group,
      customGroup: '',
      way: sku.way,
      packageSize: sku.packageSize || 0,
      packageUnit: sku.packageUnit || 'г',
      price: Math.round(sku.price),
      costPrice: sku.costPrice !== null ? Math.round(sku.costPrice) : Math.round(sku.price * (1 - sku.rate)),
      season: validSeason,
      plannedLaunchDate: new Date().toISOString().slice(0, 10),
      stores: sku.stores,
      geo: 'Москва и МО',
      targetAudience: '',
      competitiveAdvantages: '',
    };
    setInput(nextInput);
    setActiveTab('estimate');
    void executeAnalysisForInput(nextInput);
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
    setCurrentAnalysisId(null);
    setActiveTab('estimate');
  };

  const handleCopyTestLink = async () => {
    const params = new URLSearchParams();
    params.set('tab', 'estimate');
    if (input.name) params.set('name', input.name);
    if (input.ingredients) params.set('ing', input.ingredients);
    if (input.description) params.set('desc', input.description);
    params.set('useCustom', input.useCustomCategory ? '1' : '0');
    if (input.useCustomCategory) {
      if (input.customCategory) params.set('customCat', input.customCategory);
    } else {
      if (input.category) params.set('cat', input.category);
      if (input.group) params.set('grp', input.group);
      if (input.way) params.set('way', input.way);
    }
    if (input.packageSize) params.set('pkgSize', String(input.packageSize));
    params.set('pkgUnit', input.packageUnit);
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
            <div className="text-xl font-extrabold tracking-tight text-white">ВкусЛаб</div>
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
            <div className="font-semibold text-white">
              {activeVersion ? `Активная база v${activeVersion.versionNumber}` : 'Внутренняя база не загружена'}
            </div>
            <div className="mt-0.5 truncate">{activeSourceLabel}</div>
            <div className="mt-1 font-mono text-emerald-200 tabular-nums">
              {formatInt(activeRows.length)} SKU · внеш. {formatInt(externalRecords.length)}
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
                  <div className="text-lg font-extrabold">ВкусЛаб</div>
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
                      ВкусЛаб
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('database')}
                    className="mt-0.5 flex flex-wrap items-center gap-1.5 text-left text-xs text-gray-600 hover:text-[#14533D]"
                  >
                    <Activity className="h-3.5 w-3.5 shrink-0 text-[#14533D]" />
                    {activeVersion ? (
                      <span>
                        Аналитика построена на базе:{' '}
                        <span className="font-semibold text-gray-900">{activeVersion.label}</span>,{' '}
                        <span className="font-mono text-[11px] text-gray-600 tabular-nums">
                          {activeFormattedDate}
                        </span>{' '}
                        <span className="font-mono text-[11px] text-[#14533D] tabular-nums">
                          ({formatInt(activeRows.length)} SKU · внеш. {formatInt(externalRecords.length)})
                        </span>
                      </span>
                    ) : (
                      <span>
                        Внутренняя база не загружена · подключено внешних источников:{' '}
                        <span className="font-semibold text-[#14533D]">
                          {
                            repoState.externalSources.filter(
                              (s) => s.status === 'connected' || s.status === 'available'
                            ).length
                          }
                        </span>
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenConnectGoogleSheet}
                  className="inline-flex items-center gap-1.5 rounded bg-[#14533D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#104231]"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Подключить Google Таблицу
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('database')}
                  className="inline-flex items-center gap-1.5 rounded border border-[#14533D] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#14533D] hover:bg-emerald-100"
                >
                  <Database className="h-3.5 w-3.5" />
                  База / источники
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
                externalSources={repoState.externalSources}
                savedAnalyses={repoState.savedAnalyses}
                onNavigate={(t) => setActiveTab(t)}
                onConnectGoogleSheet={handleOpenConnectGoogleSheet}
              />
            )}

            {activeTab === 'estimate' && (
              <LaunchEvaluatorView
                input={input}
                activeRows={activeRows}
                sourceLabel={activeSourceLabel}
                externalSources={repoState.externalSources}
                useExternalInAnalysis={useExternalInAnalysis}
                isAnalyzing={isAnalyzing}
                analysisResult={analysisResult}
                currentAnalysisId={currentAnalysisId}
                existingExpertAssessment={currentSavedRecord?.expertAssessment}
                onChangeInput={setInput}
                onToggleUseExternal={setUseExternalInAnalysis}
                onRunAnalysis={handleRunAnalysis}
                onSelectSku={setSelectedSku}
                onSaveExpertAssessment={handleSaveExpertAssessment}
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
                externalSources={repoState.externalSources}
                googleSheets={repoState.googleSheets || createDefaultGoogleSheets()}
                openAddGoogleSheetSignal={openAddGoogleSheetSignal}
                onCommitDataset={handleCommitDataset}
                onSwitchVersion={handleSwitchVersion}
                onClearAllInternalData={handleClearAllInternalData}
                onUpsertExternalSource={handleUpsertExternalSource}
                onRemoveExternalSource={handleRemoveExternalSource}
                onUpsertGoogleSheet={handleUpsertGoogleSheet}
                onRemoveGoogleSheet={handleRemoveGoogleSheet}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsDashboardView
                rows={activeRows}
                funnel={activeFunnel}
                sourceLabel={activeSourceLabel}
                onSelectSku={setSelectedSku}
              />
            )}

            {activeTab === 'categories' && (
              <CategoriesView
                rows={activeRows}
                sourceLabel={activeSourceLabel}
                onAnalyzeCategory={handleAnalyzeCategory}
              />
            )}

            {activeTab === 'catalog' && (
              <SkuCatalogView
                rows={activeRows}
                sourceLabel={activeSourceLabel}
                comparisonDataset={repoState.comparisonDataset}
                externalRecords={externalRecords}
                onSelectSku={setSelectedSku}
              />
            )}

            {activeTab === 'forecasts' && (
              <ForecastsView
                activeRows={activeRows}
                sourceLabel={activeSourceLabel}
                validation={activeValidation}
                externalRecords={externalRecords}
                savedAnalyses={repoState.savedAnalyses}
                currentAnalysis={analysisResult}
                onOpenInputInEvaluator={(loadedInput, loadedResult, analysisId) => {
                  setInput(loadedInput);
                  setAnalysisResult(loadedResult || null);
                  setCurrentAnalysisId(analysisId || null);
                  setActiveTab('estimate');
                }}
                onSaveBatchResults={handleSaveBatchResults}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                savedAnalyses={repoState.savedAnalyses}
                versions={repoState.versions}
                activeVersionId={activeVersion?.id || ''}
                onOpenSavedResult={(rec) => {
                  setInput(rec.input);
                  setAnalysisResult(rec.result);
                  setCurrentAnalysisId(rec.id);
                  setActiveTab('estimate');
                }}
                onRerunOnActiveDb={(loadedInput) => {
                  setInput(loadedInput);
                  setActiveTab('estimate');
                  void executeAnalysisForInput(loadedInput);
                }}
                onSwitchVersion={handleSwitchVersion}
              />
            )}

            {activeTab === 'method' && (
              <ModelAndPilotView
                validation={activeValidation}
                activeRowCount={activeRows.length}
                sourceLabel={activeSourceLabel}
              />
            )}
          </main>

          <footer className="no-print border-t border-emerald-900/15 bg-white/70 px-4 py-3 text-[11px] text-gray-500 sm:px-6">
            ВкусЛаб · Лаборатория прогнозирования успешности новинок · База:{' '}
            <span className="font-medium text-gray-800">{activeSourceLabel}</span> (
            {formatInt(activeRows.length)} SKU · внеш. {formatInt(externalRecords.length)})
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
