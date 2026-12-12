import type {
  ExternalProductRecord,
  ExternalSourceCheckLog,
  ExternalSourceConfig,
  ExternalSourceStatus,
  ExternalSourceType,
  LaunchInput,
  MeasureUnit,
} from '../types/launch';

export interface ServerCapabilities {
  openFoodFacts: boolean;
  perekrestokAdapter?: boolean;
  jsonFeed: boolean;
  csvFeed: boolean;
  htmlCatalogJsonLd: boolean;
  googleCustomSearchConfigured: boolean;
}

export const GOOGLE_CUSTOM_SEARCH_ENDPOINT = 'https://www.googleapis.com/customsearch/v1';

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
    url: 'https://ru.openfoodfacts.org',
    query: 'мармелад',
    description:
      'Международная открытая база продуктов (API v2 / search): названия, бренды, составы, вес/объём, штрихкоды и КБЖУ.',
  },
  {
    name: 'Перекрёсток (интернет-каталог perekrestok.ru)',
    type: 'perekrestok',
    url: 'https://www.perekrestok.ru/',
    query: '',
    description:
      'Проверка реальной доступности витрины Перекрёстка и извлечение JSON-LD без обхода защитных ограничений.',
  },
  {
    name: 'Веб-поиск товаров (Google Custom Search API)',
    type: 'search_api',
    url: GOOGLE_CUSTOM_SEARCH_ENDPOINT,
    query: 'колбаса с крапивой цена состав',
    description:
      'Работает строго через официальный JSON API googleapis.com/customsearch/v1 (требует GOOGLE_SEARCH_API_KEY и GOOGLE_SEARCH_CX на сервере).',
  },
  {
    name: 'Открытый каталог магазина / производителя (HTML JSON-LD)',
    type: 'html_catalog',
    url: '',
    query: '',
    description:
      'Извлекает реальные карточки товаров и цены (schema.org/Product, product OpenGraph) с указанной страницы.',
  },
  {
    name: 'Внешний JSON API или прайс-лист (CSV / Google Sheets)',
    type: 'json_feed',
    url: '',
    query: '',
    description:
      'Подключение открытого JSON-фида, CSV или Google Таблицы поставщика по прямой ссылке.',
  },
];

interface SafeApiResult<T> {
  ok: boolean;
  httpStatus: number;
  statusCode: ExternalSourceStatus;
  data?: T;
  message: string;
}

function sanitizeClientImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
}

function parseUnit(raw: unknown): MeasureUnit | null {
  if (raw === 'г' || raw === 'мл' || raw === 'шт' || raw === 'кг' || raw === 'л') {
    return raw;
  }
  return null;
}

/**
 * Unified safe API request handler for all client -> server calls.
 * Never calls response.json() blindly on empty, HTML, or non-JSON responses.
 */
async function safeApiJsonFetch<T>(url: string, init?: RequestInit): Promise<SafeApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      statusCode: 'connection_error',
      message:
        err instanceof Error
          ? `Сетевая ошибка обращения к серверу: ${err.message}`
          : 'Не удалось выполнить сетевой запрос к серверу.',
    };
  }

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: 'connection_error',
      message: `Не удалось прочитать ответ сервера (HTTP ${res.status}).`,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: 'format_error',
      message: `Сервер вернул пустой ответ без данных (HTTP ${res.status}). Проверьте работу API-сервера.`,
    };
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (
    contentType.includes('text/html') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html')
  ) {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: res.status === 401 || res.status === 403 ? 'auth_error' : 'format_error',
      message: `Сервер вернул HTML-страницу вместо JSON (HTTP ${res.status}). Проверьте маршрут API и настройки прокси.`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      httpStatus: res.status,
      statusCode: res.ok ? 'connected' : res.status === 401 || res.status === 403 ? 'auth_error' : 'connection_error',
      data: parsed,
      message: res.ok ? 'OK' : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: 'format_error',
      message: `Некорректный JSON-формат ответа сервера (HTTP ${res.status}): ${
        err instanceof Error ? err.message : 'ошибка синтаксиса'
      }.`,
    };
  }
}

function mapRawItemToRecord(
  r: Record<string, unknown>,
  idx: number,
  fallback: { sourceId: string; sourceName: string; sourceType: ExternalSourceType; url: string },
  fetchedAt: string
): ExternalProductRecord {
  const sourceId = String(r.sourceId || fallback.sourceId);
  const rawId = String(r.barcode || r.id || idx);
  return {
    id: `${sourceId}-${rawId}`,
    barcode: typeof r.barcode === 'string' && r.barcode.trim() ? r.barcode.trim() : undefined,
    sourceId,
    sourceName: String(r.sourceName || fallback.sourceName),
    sourceType: (r.sourceType as ExternalSourceType) || fallback.sourceType,
    sourceUrl: String(r.sourceUrl || fallback.url || ''),
    imageUrl: sanitizeClientImageUrl(r.imageUrl),
    name: String(r.name || ''),
    brand: String(r.brand || ''),
    category: String(r.category || ''),
    ingredients: String(r.ingredients || ''),
    nutrition: typeof r.nutrition === 'string' && r.nutrition.trim() ? r.nutrition.trim() : undefined,
    price: typeof r.price === 'number' && Number.isFinite(r.price) ? r.price : null,
    packageSize:
      typeof r.packageSize === 'number' && Number.isFinite(r.packageSize) ? r.packageSize : null,
    packageUnit: parseUnit(r.packageUnit),
    stores: String(r.stores || ''),
    rating: typeof r.rating === 'number' && Number.isFinite(r.rating) ? r.rating : null,
    nutritionGrade: typeof r.nutritionGrade === 'string' ? r.nutritionGrade : undefined,
    fetchedAt,
    dataOrigin: 'external',
  };
}

export async function fetchServerCapabilities(): Promise<ServerCapabilities | null> {
  const res = await safeApiJsonFetch<{ ok?: boolean; capabilities?: ServerCapabilities }>('/api/health');
  if (!res.ok || !res.data?.capabilities) return null;
  return res.data.capabilities;
}

export async function testExternalSourceConnection(
  source: Pick<ExternalSourceConfig, 'type' | 'url' | 'query'>
): Promise<{
  ok: boolean;
  statusCode: ExternalSourceStatus;
  httpStatus: number;
  sampleCount: number;
  processedCount: number;
  errorCount: number;
  message: string;
}> {
  const res = await safeApiJsonFetch<{
    ok?: boolean;
    statusCode?: ExternalSourceStatus;
    httpStatus?: number;
    sampleCount?: number;
    processedCount?: number;
    errorCount?: number;
    message?: string;
  }>('/api/external/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: source.type,
      url: source.type === 'search_api' ? GOOGLE_CUSTOM_SEARCH_ENDPOINT : source.url,
      query: source.query,
    }),
  });

  if (!res.data) {
    return {
      ok: false,
      statusCode: res.statusCode,
      httpStatus: res.httpStatus,
      sampleCount: 0,
      processedCount: 0,
      errorCount: 1,
      message: res.message,
    };
  }

  return {
    ok: Boolean(res.data.ok),
    statusCode: res.data.statusCode || (res.data.ok ? 'available' : 'connection_error'),
    httpStatus: Number(res.data.httpStatus || res.httpStatus || 0),
    sampleCount: Number(res.data.sampleCount || 0),
    processedCount: Number(res.data.processedCount || 0),
    errorCount: Number(res.data.errorCount || (res.data.ok ? 0 : 1)),
    message:
      res.data.message ||
      (res.data.ok ? 'Источник доступен.' : 'Не удалось проверить соединение с внешним источником.'),
  };
}

export async function syncExternalSourceRecords(
  source: ExternalSourceConfig,
  customQuery?: string,
  page = 1
): Promise<{
  ok: boolean;
  statusCode: ExternalSourceStatus;
  httpStatus: number;
  items: ExternalProductRecord[];
  processedCount: number;
  errorCount: number;
  totalAvailable: number;
  fetchedAt: string;
  message: string;
}> {
  const nowIso = new Date().toISOString();
  const res = await safeApiJsonFetch<{
    ok?: boolean;
    statusCode?: ExternalSourceStatus;
    httpStatus?: number;
    items?: Array<Record<string, unknown>>;
    processedCount?: number;
    errorCount?: number;
    totalAvailable?: number;
    fetchedAt?: string;
    message?: string;
  }>('/api/external/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: source.type,
      url: source.type === 'search_api' ? GOOGLE_CUSTOM_SEARCH_ENDPOINT : source.url,
      query: customQuery ?? source.query,
      limit: 30,
      page,
    }),
  });

  if (!res.data) {
    return {
      ok: false,
      statusCode: res.statusCode,
      httpStatus: res.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      totalAvailable: 0,
      fetchedAt: nowIso,
      message: res.message,
    };
  }

  const fetchedAt = res.data.fetchedAt || nowIso;
  const rawItems = Array.isArray(res.data.items) ? res.data.items : [];
  const items = rawItems
    .map((r, idx) =>
      mapRawItemToRecord(
        r,
        idx,
        {
          sourceId: source.id,
          sourceName: source.name,
          sourceType: source.type,
          url: source.url,
        },
        fetchedAt
      )
    )
    .filter((item) => item.name.trim().length > 0);

  return {
    ok: Boolean(res.data.ok),
    statusCode:
      res.data.statusCode ||
      (res.data.ok ? (items.length > 0 ? 'connected' : 'no_results') : 'connection_error'),
    httpStatus: Number(res.data.httpStatus || res.httpStatus || 0),
    items,
    processedCount: Number(res.data.processedCount || rawItems.length || 0),
    errorCount: Number(res.data.errorCount || (res.data.ok ? 0 : 1)),
    totalAvailable: Number(res.data.totalAvailable || items.length),
    fetchedAt,
    message:
      res.data.message ||
      (res.data.ok ? `Получено ${items.length} записей` : 'Ошибка синхронизации внешнего источника.'),
  };
}

export function buildExternalSearchQueries(input: LaunchInput): string[] {
  const queries: string[] = [];
  const cleanName = input.name.trim();
  const effectiveCat = (input.useCustomCategory ? input.customCategory : input.category).trim();
  const words =
    cleanName
      .toLowerCase()
      .replace(/ё/g, 'е')
      .match(/[а-яa-z0-9]+/g) || [];
  const meaningful = words.filter(
    (w) => w.length >= 4 && !['товар', 'продукт', 'новый', 'новая'].includes(w)
  );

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

  const res = await safeApiJsonFetch<{
    ok?: boolean;
    results?: Array<Record<string, unknown>>;
    logs?: ExternalSourceCheckLog[];
    fetchedAt?: string;
  }>('/api/external/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queries,
      sources: activeSources.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        url: s.type === 'search_api' ? GOOGLE_CUSTOM_SEARCH_ENDPOINT : s.url,
      })),
    }),
  });

  if (!res.data) {
    return {
      results: [],
      logs: activeSources.map((s) => ({
        sourceId: s.id,
        sourceName: s.name,
        url: s.url,
        status: 'error',
        statusCode: res.statusCode,
        message: res.message,
        foundCount: 0,
      })),
    };
  }

  const fetchedAt = res.data.fetchedAt || new Date().toISOString();
  const raw = Array.isArray(res.data.results) ? res.data.results : [];
  const results = raw
    .map((r, idx) =>
      mapRawItemToRecord(
        r,
        idx,
        {
          sourceId: String(r.sourceId || 'ext'),
          sourceName: String(r.sourceName || 'Внешний источник'),
          sourceType: (r.sourceType as ExternalSourceType) || 'openfoodfacts',
          url: String(r.sourceUrl || ''),
        },
        fetchedAt
      )
    )
    .filter((item) => item.name.trim().length > 0);

  return {
    results,
    logs: Array.isArray(res.data.logs) ? res.data.logs : [],
  };
}
