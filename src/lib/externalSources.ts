import type {
  ExternalProductRecord,
  ExternalSourceCheckLog,
  ExternalSourceConfig,
  ExternalSourceType,
  LaunchInput,
} from '../types/launch';

export interface ServerCapabilities {
  openFoodFacts: boolean;
  jsonFeed: boolean;
  csvFeed: boolean;
  htmlCatalogJsonLd: boolean;
  googleCustomSearchConfigured: boolean;
}

export const EXTERNAL_SOURCE_PRESETS: Array<{
  name: string;
  type: ExternalSourceType;
  url: string;
  query: string;
  description: string;
}> = [
  {
    name: 'Open Food Facts (открытая база продуктов)',
    type: 'openfoodfacts',
    url: 'https://world.openfoodfacts.org',
    query: 'колбаса',
    description: 'Международная открытая база продуктов: составы, вес/объём, бренды, категории и прямые ссылки.',
  },
  {
    name: 'Открытый каталог магазина / производителя (HTML JSON-LD)',
    type: 'html_catalog',
    url: '',
    query: '',
    description: 'Извлекает реальные карточки товаров и цены (schema.org/Product, OpenGraph) с указанной страницы.',
  },
  {
    name: 'Внешний JSON API или прайс-лист (CSV / Google Sheets)',
    type: 'json_feed',
    url: '',
    query: '',
    description: 'Подключение внешнего каталога поставщика или аналитической выгрузки по прямой ссылке.',
  },
  {
    name: 'Веб-поиск товаров (Google Custom Search API)',
    type: 'search_api',
    url: 'https://www.googleapis.com/customsearch/v1',
    query: 'колбаса с крапивой купить цена',
    description: 'Требует настройки GOOGLE_SEARCH_API_KEY и GOOGLE_SEARCH_CX в переменных сервера.',
  },
];

export async function fetchServerCapabilities(): Promise<ServerCapabilities | null> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return null;
    const data = (await res.json()) as { capabilities?: ServerCapabilities };
    return data.capabilities || null;
  } catch {
    return null;
  }
}

export async function testExternalSourceConnection(
  source: Pick<ExternalSourceConfig, 'type' | 'url' | 'query'>
): Promise<{ ok: boolean; status: number; sampleCount: number; message: string }> {
  const res = await fetch('/api/external/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: source.type,
      url: source.url,
      query: source.query,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    status?: number;
    sampleCount?: number;
    message?: string;
  };
  return {
    ok: Boolean(data.ok),
    status: Number(data.status || res.status),
    sampleCount: Number(data.sampleCount || 0),
    message: data.message || (res.ok ? 'Соединение установлено' : 'Источник недоступен'),
  };
}

export async function syncExternalSourceRecords(
  source: ExternalSourceConfig,
  customQuery?: string
): Promise<{
  ok: boolean;
  items: ExternalProductRecord[];
  fetchedAt: string;
  message: string;
}> {
  const res = await fetch('/api/external/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: source.type,
      url: source.url,
      query: customQuery ?? source.query,
      limit: 40,
    }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    items?: Array<Record<string, unknown>>;
    fetchedAt?: string;
    message?: string;
  };

  const fetchedAt = data.fetchedAt || new Date().toISOString();
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: ExternalProductRecord[] = rawItems.map((r, idx) => ({
    id: `${source.id}-${String(r.id || idx)}`,
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
    sourceUrl: String(r.sourceUrl || source.url || ''),
    name: String(r.name || ''),
    brand: String(r.brand || ''),
    category: String(r.category || ''),
    ingredients: String(r.ingredients || ''),
    price: typeof r.price === 'number' && Number.isFinite(r.price) ? r.price : null,
    packageSize:
      typeof r.packageSize === 'number' && Number.isFinite(r.packageSize) ? r.packageSize : null,
    packageUnit:
      r.packageUnit === 'г' ||
      r.packageUnit === 'мл' ||
      r.packageUnit === 'шт' ||
      r.packageUnit === 'кг' ||
      r.packageUnit === 'л'
        ? r.packageUnit
        : null,
    stores: String(r.stores || ''),
    rating: typeof r.rating === 'number' && Number.isFinite(r.rating) ? r.rating : null,
    nutritionGrade: typeof r.nutritionGrade === 'string' ? r.nutritionGrade : undefined,
    fetchedAt,
    dataOrigin: 'external',
  }));

  return {
    ok: Boolean(data.ok),
    items,
    fetchedAt,
    message: data.message || (res.ok ? `Получено ${items.length} записей` : 'Ошибка синхронизации'),
  };
}

export function buildExternalSearchQueries(input: LaunchInput): string[] {
  const queries: string[] = [];
  const cleanName = input.name.trim();
  const effectiveCat = (input.useCustomCategory ? input.customCategory : input.category).trim();
  const words = cleanName
    .toLowerCase()
    .replace(/ё/g, 'е')
    .match(/[а-яa-z0-9]+/g) || [];
  const meaningful = words.filter((w) => w.length >= 4 && !['товар', 'продукт', 'новый', 'новая'].includes(w));

  if (cleanName) queries.push(cleanName);
  if (meaningful.length >= 2) {
    queries.push(`${meaningful[0]} ${meaningful[meaningful.length - 1]}`);
  }
  if (meaningful[0]) {
    queries.push(meaningful[0]);
  }
  if (effectiveCat && !queries.some((q) => q.toLowerCase() === effectiveCat.toLowerCase())) {
    queries.push(effectiveCat);
  }

  return [...new Set(queries)].slice(0, 4);
}

export async function searchLiveExternalAnalogs(
  input: LaunchInput,
  sources: ExternalSourceConfig[]
): Promise<{
  results: ExternalProductRecord[];
  logs: ExternalSourceCheckLog[];
}> {
  const activeSources = sources.filter((s) => s.enabled);
  if (activeSources.length === 0) {
    return { results: [], logs: [] };
  }

  const queries = buildExternalSearchQueries(input);
  if (queries.length === 0) {
    return { results: [], logs: [] };
  }

  try {
    const res = await fetch('/api/external/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        queries,
        sources: activeSources.map((s) => ({
          id: s.id,
          name: s.name,
          type: s.type,
          url: s.url,
        })),
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      results?: Array<Record<string, unknown>>;
      logs?: ExternalSourceCheckLog[];
      fetchedAt?: string;
    };

    const fetchedAt = data.fetchedAt || new Date().toISOString();
    const raw = Array.isArray(data.results) ? data.results : [];
    const results: ExternalProductRecord[] = raw.map((r, idx) => ({
      id: `${String(r.sourceId || 'ext')}-${String(r.id || idx)}`,
      sourceId: String(r.sourceId || ''),
      sourceName: String(r.sourceName || 'Внешний источник'),
      sourceType: (r.sourceType as ExternalSourceType) || 'openfoodfacts',
      sourceUrl: String(r.sourceUrl || ''),
      name: String(r.name || ''),
      brand: String(r.brand || ''),
      category: String(r.category || ''),
      ingredients: String(r.ingredients || ''),
      price: typeof r.price === 'number' && Number.isFinite(r.price) ? r.price : null,
      packageSize:
        typeof r.packageSize === 'number' && Number.isFinite(r.packageSize) ? r.packageSize : null,
      packageUnit:
        r.packageUnit === 'г' ||
        r.packageUnit === 'мл' ||
        r.packageUnit === 'шт' ||
        r.packageUnit === 'кг' ||
        r.packageUnit === 'л'
          ? r.packageUnit
          : null,
      stores: String(r.stores || ''),
      rating: typeof r.rating === 'number' && Number.isFinite(r.rating) ? r.rating : null,
      nutritionGrade: typeof r.nutritionGrade === 'string' ? r.nutritionGrade : undefined,
      fetchedAt,
      dataOrigin: 'external',
    }));

    return {
      results,
      logs: Array.isArray(data.logs) ? data.logs : [],
    };
  } catch (err) {
    return {
      results: [],
      logs: activeSources.map((s) => ({
        sourceId: s.id,
        sourceName: s.name,
        url: s.url,
        status: 'error' as const,
        message: err instanceof Error ? err.message : 'Сетевая ошибка обращения к внешнему источнику',
        foundCount: 0,
      })),
    };
  }
}
