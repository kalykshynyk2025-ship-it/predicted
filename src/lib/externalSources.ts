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
  apiUnavailable?: boolean;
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

function parseClientNum(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/₽|руб\.?|р\.?$/gi, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseClientUnitText(raw: unknown): {
  size: number | null;
  unit: MeasureUnit | null;
} {
  const s = String(raw ?? '').trim();
  if (!s) return { size: null, unit: null };
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(кг|мл|шт|гр|г|л|kg|ml|g|l|pcs)(?=$|[\s.,;)/])/i);
  if (!m) return { size: null, unit: null };
  const size = Number(m[1].replace(',', '.'));
  const uRaw = m[2].toLowerCase();
  let unit: MeasureUnit | null = null;
  if (uRaw === 'г' || uRaw === 'гр' || uRaw === 'g') unit = 'г';
  else if (uRaw === 'кг' || uRaw === 'kg') unit = 'кг';
  else if (uRaw === 'мл' || uRaw === 'ml') unit = 'мл';
  else if (uRaw === 'л' || uRaw === 'l') unit = 'л';
  else if (uRaw === 'шт' || uRaw === 'pcs') unit = 'шт';
  return { size: Number.isFinite(size) && size > 0 ? size : null, unit };
}

function formatOpenFoodFactsNutritionClient(nutriments: unknown): string | undefined {
  if (!nutriments || typeof nutriments !== 'object') return undefined;
  const n = nutriments as Record<string, unknown>;
  const kcal = parseClientNum(n['energy-kcal_100g'] ?? n['energy-kcal']);
  const proteins = parseClientNum(n.proteins_100g ?? n.proteins);
  const fat = parseClientNum(n.fat_100g ?? n.fat);
  const carbs = parseClientNum(n.carbohydrates_100g ?? n.carbohydrates);
  const fmt = (v: number) => Number(v.toFixed(1));
  const parts: string[] = [];
  if (kcal !== null) parts.push(`${Math.round(kcal)} ккал`);
  if (proteins !== null) parts.push(`Б: ${fmt(proteins)} г`);
  if (fat !== null) parts.push(`Ж: ${fmt(fat)} г`);
  if (carbs !== null) parts.push(`У: ${fmt(carbs)} г`);
  return parts.length > 0 ? `${parts.join(', ')} (на 100 г)` : undefined;
}

function mapOffItemDirect(
  p: Record<string, unknown>,
  defaultHostOrigin: string,
  index: number
): Record<string, unknown> | null {
  const name = String(p.product_name_ru || p.product_name || p.generic_name_ru || '').trim();
  if (!name) return null;

  const code = String(p.code || p._id || '').trim();
  const explicitQty = parseClientNum(p.product_quantity);
  const parsedQty = parseClientUnitText(
    explicitQty && p.product_quantity_unit
      ? `${explicitQty} ${String(p.product_quantity_unit)}`
      : p.quantity || name
  );

  const rawCategories = Array.isArray(p.categories_tags)
    ? p.categories_tags.map((c) => String(c).replace(/^[a-z]{2}:/, '').replace(/-/g, ' '))
    : String(p.categories || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const category = rawCategories[rawCategories.length - 1] || rawCategories[0] || 'Продукты питания';

  const brand = Array.isArray(p.brands_tags)
    ? String(p.brands_tags[0] || p.brands || '').trim()
    : String(p.brands || '').trim();

  const barcode = /^\d{6,14}$/.test(code) ? code : undefined;
  const sourceUrl = code
    ? `${defaultHostOrigin}/product/${encodeURIComponent(code)}`
    : defaultHostOrigin;

  return {
    id: code || `off-${index + 1}`,
    barcode,
    name,
    brand,
    category,
    ingredients: String(p.ingredients_text_ru || p.ingredients_text || '').trim(),
    nutrition: formatOpenFoodFactsNutritionClient(p.nutriments),
    imageUrl: sanitizeClientImageUrl(p.image_front_small_url || p.image_url || p.image_small_url),
    price: null,
    packageSize: parsedQty.size,
    packageUnit: parsedQty.unit,
    stores: Array.isArray(p.stores_tags) ? p.stores_tags.join(', ') : String(p.stores || '').trim(),
    rating: null,
    nutritionGrade:
      typeof p.nutriscore_grade === 'string' && p.nutriscore_grade !== 'unknown'
        ? p.nutriscore_grade.toUpperCase()
        : undefined,
    sourceUrl,
  };
}

function parseClientCsvLines(text: string): Array<Record<string, string>> {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const sample = lines.slice(0, 3).join('\n');
  const delim = (sample.match(/;/g) || []).length > (sample.match(/,/g) || []).length ? ';' : ',';
  const splitRow = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitRow(lines[0]);
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < Math.min(lines.length, 300); i++) {
    const cols = splitRow(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] || '';
    });
    rows.push(obj);
  }
  return rows;
}

/**
 * Direct browser CORS fallback when deployed on static hosting where /api/* returns HTTP 404/405/HTML.
 */
async function runDirectBrowserSourceFallback(
  type: ExternalSourceType,
  url: string,
  query: string,
  pageSize = 25,
  page = 1
): Promise<{
  ok: boolean;
  statusCode: ExternalSourceStatus;
  httpStatus: number;
  rawItems: Array<Record<string, unknown>>;
  processedCount: number;
  errorCount: number;
  totalAvailable: number;
  message: string;
}> {
  if (type === 'openfoodfacts') {
    const rawQuery = query.trim() || 'мармелад';
    const cleanSize = Math.min(40, Math.max(5, pageSize));
    const cleanPage = Math.max(1, page);
    const fields =
      'code,product_name,product_name_ru,generic_name_ru,brands,categories,ingredients_text,ingredients_text_ru,quantity,product_quantity,product_quantity_unit,stores,nutriscore_grade,nutriments,image_front_small_url,image_url';

    let normalizedOrigin = 'https://ru.openfoodfacts.org';
    try {
      const parsed = new URL(url.trim() || 'https://ru.openfoodfacts.org');
      if (parsed.hostname.includes('openfoodfacts.org')) {
        normalizedOrigin = parsed.origin;
      }
    } catch {
      normalizedOrigin = 'https://ru.openfoodfacts.org';
    }

    if (/^\d{8,14}$/.test(rawQuery)) {
      try {
        const res = await fetch(
          `${normalizedOrigin}/api/v2/product/${encodeURIComponent(rawQuery)}.json?fields=${fields}`
        );
        const text = await res.text();
        const json = JSON.parse(text) as { status?: number; product?: Record<string, unknown> };
        if (json.status === 1 && json.product) {
          const mapped = mapOffItemDirect(json.product, normalizedOrigin, 0);
          if (mapped) {
            return {
              ok: true,
              statusCode: 'connected',
              httpStatus: res.status,
              rawItems: [mapped],
              processedCount: 1,
              errorCount: 0,
              totalAvailable: 1,
              message: `Товар по штрихкоду ${rawQuery} найден в Open Food Facts (прямой CORS-запрос).`,
            };
          }
        }
        return {
          ok: true,
          statusCode: 'no_results',
          httpStatus: res.status,
          rawItems: [],
          processedCount: 0,
          errorCount: 0,
          totalAvailable: 0,
          message: `Штрихкод ${rawQuery} не найден в Open Food Facts.`,
        };
      } catch (err) {
        return {
          ok: false,
          statusCode: 'connection_error',
          httpStatus: 0,
          rawItems: [],
          processedCount: 0,
          errorCount: 1,
          totalAvailable: 0,
          message:
            err instanceof Error
              ? `Ошибка обращения к Open Food Facts: ${err.message}`
              : 'Ошибка обращения к Open Food Facts.',
        };
      }
    }

    const candidates: Array<{ label: string; endpoint: string; mode: 'cgi' | 'sal' }> =
      normalizedOrigin === 'https://world.openfoodfacts.org'
        ? [
            {
              label: 'Search-a-licious API',
              endpoint: `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
                rawQuery
              )}&page_size=${cleanSize}&page=${cleanPage}`,
              mode: 'sal',
            },
            {
              label: 'RU Open Food Facts Search API',
              endpoint: `https://ru.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
                rawQuery
              )}&search_simple=1&action=process&json=1&page=${cleanPage}&page_size=${cleanSize}&fields=${fields}`,
              mode: 'cgi',
            },
          ]
        : [
            {
              label: 'Open Food Facts Search API',
              endpoint: `${normalizedOrigin}/cgi/search.pl?search_terms=${encodeURIComponent(
                rawQuery
              )}&search_simple=1&action=process&json=1&page=${cleanPage}&page_size=${cleanSize}&fields=${fields}`,
              mode: 'cgi',
            },
            {
              label: 'Search-a-licious API',
              endpoint: `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
                rawQuery
              )}&page_size=${cleanSize}&page=${cleanPage}`,
              mode: 'sal',
            },
          ];

    let lastErrMsg = 'Open Food Facts API временно недоступен.';
    let lastHttp = 0;

    for (const c of candidates) {
      try {
        const resp = await fetch(c.endpoint, { headers: { Accept: 'application/json' } });
        lastHttp = resp.status;
        const text = (await resp.text()).trim();
        if (!resp.ok || !text || text.startsWith('<')) {
          lastErrMsg = `${c.label}: HTTP ${resp.status}`;
          continue;
        }
        const data = JSON.parse(text) as {
          products?: Array<Record<string, unknown>>;
          hits?: Array<Record<string, unknown>>;
          count?: number;
        };
        const rawList =
          c.mode === 'sal'
            ? Array.isArray(data.hits)
              ? data.hits
              : []
            : Array.isArray(data.products)
            ? data.products
            : [];
        const mapped = rawList
          .map((item, idx) => mapOffItemDirect(item, 'https://ru.openfoodfacts.org', idx))
          .filter((x): x is Record<string, unknown> => x !== null);
        const total = Number(data.count || mapped.length);
        if (mapped.length === 0) {
          return {
            ok: true,
            statusCode: 'no_results',
            httpStatus: resp.status,
            rawItems: [],
            processedCount: 0,
            errorCount: 0,
            totalAvailable: 0,
            message: `Open Food Facts (${c.label}): по запросу «${rawQuery}» товары не найдены.`,
          };
        }
        return {
          ok: true,
          statusCode: 'connected',
          httpStatus: resp.status,
          rawItems: mapped,
          processedCount: rawList.length,
          errorCount: 0,
          totalAvailable: total,
          message: `Подключено (${c.label}). Получено ${mapped.length} товаров (доступно: ${total}).`,
        };
      } catch (err) {
        lastErrMsg = err instanceof Error ? err.message : lastErrMsg;
      }
    }

    return {
      ok: false,
      statusCode: 'connection_error',
      httpStatus: lastHttp,
      rawItems: [],
      processedCount: 0,
      errorCount: 1,
      totalAvailable: 0,
      message: lastErrMsg,
    };
  }

  if (type === 'csv_feed') {
    const cleanUrl = url.trim().replace(/\s+/g, '');
    if (!cleanUrl) {
      return {
        ok: false,
        statusCode: 'setup_required',
        httpStatus: 0,
        rawItems: [],
        processedCount: 0,
        errorCount: 1,
        totalAvailable: 0,
        message: 'Укажите ссылку на CSV или открытую Google Таблицу.',
      };
    }
    let fetchUrl = cleanUrl;
    const gsheetMatch = cleanUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (gsheetMatch) {
      const gidMatch = cleanUrl.match(/[?#&]gid=(\d+)/);
      fetchUrl = `https://docs.google.com/spreadsheets/d/${gsheetMatch[1]}/gviz/tq?tqx=out:csv&gid=${
        gidMatch ? gidMatch[1] : '0'
      }`;
    }
    try {
      const res = await fetch(fetchUrl);
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          statusCode: 'auth_error',
          httpStatus: res.status,
          rawItems: [],
          processedCount: 0,
          errorCount: 1,
          totalAvailable: 0,
          message: 'Нет доступа к таблице/CSV: предоставьте доступ по ссылке («Читатель»).',
        };
      }
      const text = await res.text();
      if (!res.ok || !text.trim() || text.trim().startsWith('<')) {
        return {
          ok: false,
          statusCode: 'format_error',
          httpStatus: res.status,
          rawItems: [],
          processedCount: 0,
          errorCount: 1,
          totalAvailable: 0,
          message: `CSV-источник не вернул табличных данных (HTTP ${res.status}).`,
        };
      }
      const rows = parseClientCsvLines(text);
      const rawItems: Array<Record<string, unknown>> = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const entries = Object.entries(row);
        const findVal = (keys: string[]) => {
          const hit = entries.find(([k]) => keys.some((sub) => k.toLowerCase().includes(sub)));
          return hit ? hit[1] : '';
        };
        const name = findVal(['product', 'name', 'название', 'товар', 'наименование']) || entries[0]?.[1] || '';
        if (!name) continue;
        const parsedQty = parseClientUnitText(
          findVal(['вес', 'объем', 'объём', 'weight', 'volume', 'quantity', 'фасовка']) || name
        );
        rawItems.push({
          id: findVal(['id', 'sku', 'артикул']) || `csv-${i + 1}`,
          barcode: findVal(['barcode', 'штрихкод']) || undefined,
          name,
          brand: findVal(['brand', 'бренд', 'производитель']),
          category: findVal(['category', 'категория']) || 'Внешний CSV-источник',
          ingredients: findVal(['состав', 'ingredient', 'описание', 'description']),
          price: parseClientNum(findVal(['price', 'цена'])),
          packageSize: parsedQty.size,
          packageUnit: parsedQty.unit,
          stores: findVal(['store', 'магазин', 'источник']),
          rating: parseClientNum(findVal(['rating', 'рейтинг'])),
          sourceUrl: findVal(['url', 'link', 'ссылка']) || cleanUrl,
        });
      }
      return {
        ok: true,
        statusCode: rawItems.length > 0 ? 'connected' : 'no_results',
        httpStatus: res.status,
        rawItems,
        processedCount: rows.length,
        errorCount: 0,
        totalAvailable: rows.length,
        message:
          rawItems.length > 0
            ? `CSV-источник подключён. Загружено записей: ${rawItems.length}.`
            : 'CSV прочитан, но товарные строки не найдены.',
      };
    } catch {
      return {
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        rawItems: [],
        processedCount: 0,
        errorCount: 1,
        totalAvailable: 0,
        message:
          'Сервер API не запущен в статическом предпросмотре, а внешний источник запретил прямой CORS-запрос или требует доступа по ссылке.',
      };
    }
  }

  if (type === 'json_feed') {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      return {
        ok: false,
        statusCode: 'setup_required',
        httpStatus: 0,
        rawItems: [],
        processedCount: 0,
        errorCount: 1,
        totalAvailable: 0,
        message: 'Укажите URL JSON API каталога.',
      };
    }
    try {
      const res = await fetch(cleanUrl, { headers: { Accept: 'application/json' } });
      const text = (await res.text()).trim();
      if (!res.ok || !text || text.startsWith('<')) {
        return {
          ok: false,
          statusCode: 'format_error',
          httpStatus: res.status,
          rawItems: [],
          processedCount: 0,
          errorCount: 1,
          totalAvailable: 0,
          message: `JSON API вернул HTTP ${res.status} без корректного JSON.`,
        };
      }
      const json = JSON.parse(text) as unknown;
      const rawList = Array.isArray(json)
        ? json
        : json && typeof json === 'object'
        ? (json as Record<string, unknown>).products ||
          (json as Record<string, unknown>).items ||
          (json as Record<string, unknown>).data
        : null;
      if (!Array.isArray(rawList)) {
        return {
          ok: false,
          statusCode: 'format_error',
          httpStatus: res.status,
          rawItems: [],
          processedCount: 0,
          errorCount: 1,
          totalAvailable: 0,
          message: 'JSON-ответ не содержит массив товаров (products / items / data).',
        };
      }
      const rawItems = rawList
        .slice(0, 200)
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((r, i) => {
          const name = String(r.name || r.product_name || r.title || '').trim();
          const parsedQty = parseClientUnitText(r.quantity || r.weight || r.volume || name);
          return {
            id: String(r.id || r.sku || `json-${i + 1}`),
            barcode: typeof r.barcode === 'string' ? r.barcode : undefined,
            name,
            brand: String(r.brand || r.manufacturer || '').trim(),
            category: String(r.category || r.group || 'Внешний JSON-каталог').trim(),
            ingredients: String(r.ingredients || r.composition || r.description || '').trim(),
            price: parseClientNum(r.price),
            packageSize: parseClientNum(r.packageSize) ?? parsedQty.size,
            packageUnit: parsedQty.unit,
            stores: String(r.stores || r.shop || '').trim(),
            rating: parseClientNum(r.rating),
            sourceUrl: String(r.url || r.link || cleanUrl).trim(),
          };
        })
        .filter((r) => String(r.name || '').length > 0);
      return {
        ok: true,
        statusCode: rawItems.length > 0 ? 'connected' : 'no_results',
        httpStatus: res.status,
        rawItems,
        processedCount: rawList.length,
        errorCount: 0,
        totalAvailable: rawList.length,
        message: `JSON-каталог подключён. Загружено записей: ${rawItems.length}.`,
      };
    } catch {
      return {
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        rawItems: [],
        processedCount: 0,
        errorCount: 1,
        totalAvailable: 0,
        message:
          'Сервер API не запущен в статическом предпросмотре, а указанный JSON-адрес не поддерживает прямой CORS-доступ из браузера.',
      };
    }
  }

  if (type === 'search_api') {
    return {
      ok: false,
      statusCode: 'setup_required',
      httpStatus: 0,
      rawItems: [],
      processedCount: 0,
      errorCount: 1,
      totalAvailable: 0,
      message:
        'Google Custom Search API требует серверной среды (/api/external/sync) и ключей GOOGLE_SEARCH_API_KEY + GOOGLE_SEARCH_CX.',
    };
  }

  return {
    ok: false,
    statusCode: 'connection_error',
    httpStatus: 0,
    rawItems: [],
    processedCount: 0,
    errorCount: 1,
    totalAvailable: 0,
    message:
      'Прямое чтение HTML-сайтов из браузера ограничено политикой CORS. Для HTML-каталогов требуется активный серверный маршрут /api/external/sync.',
  };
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
      apiUnavailable: true,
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
      apiUnavailable: res.status === 404 || res.status === 405 || res.status === 501,
      message: `Не удалось прочитать ответ сервера (HTTP ${res.status}).`,
    };
  }

  const trimmed = rawText.trim();
  const isRouteMissing = res.status === 404 || res.status === 405 || res.status === 501;

  if (!trimmed) {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: 'format_error',
      apiUnavailable: isRouteMissing || res.status >= 400,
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
      apiUnavailable: true,
      message: `Сервер вернул HTML-страницу вместо JSON (HTTP ${res.status}). Проверьте маршрут API и настройки прокси.`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      httpStatus: res.status,
      statusCode: res.ok ? 'connected' : res.status === 401 || res.status === 403 ? 'auth_error' : 'connection_error',
      apiUnavailable: false,
      data: parsed,
      message: res.ok ? 'OK' : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: res.status,
      statusCode: 'format_error',
      apiUnavailable: isRouteMissing,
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
  if (res.ok && res.data?.capabilities) {
    return res.data.capabilities;
  }
  if (res.apiUnavailable) {
    return {
      openFoodFacts: true,
      perekrestokAdapter: false,
      jsonFeed: true,
      csvFeed: true,
      htmlCatalogJsonLd: false,
      googleCustomSearchConfigured: false,
    };
  }
  return null;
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

  if (!res.data && res.apiUnavailable) {
    const fallback = await runDirectBrowserSourceFallback(
      source.type,
      source.url,
      source.query,
      5,
      1
    );
    return {
      ok: fallback.ok,
      statusCode: fallback.ok ? 'available' : fallback.statusCode,
      httpStatus: fallback.httpStatus,
      sampleCount: fallback.rawItems.length,
      processedCount: fallback.processedCount,
      errorCount: fallback.errorCount,
      message: fallback.ok
        ? `Доступен (HTTP ${fallback.httpStatus}). Найдено пробных позиций: ${fallback.rawItems.length}. Нажмите «Обновить данные» для загрузки.`
        : fallback.message,
    };
  }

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

  if (!res.data && res.apiUnavailable) {
    const fallback = await runDirectBrowserSourceFallback(
      source.type,
      source.url,
      customQuery ?? source.query,
      30,
      page
    );
    const items = fallback.rawItems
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
          nowIso
        )
      )
      .filter((item) => item.name.trim().length > 0);
    return {
      ok: fallback.ok,
      statusCode: fallback.statusCode,
      httpStatus: fallback.httpStatus,
      items,
      processedCount: fallback.processedCount,
      errorCount: fallback.errorCount,
      totalAvailable: fallback.totalAvailable,
      fetchedAt: nowIso,
      message: fallback.message,
    };
  }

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

  if (!res.data && res.apiUnavailable) {
    const nowIso = new Date().toISOString();
    const collected: ExternalProductRecord[] = [];
    const logs: ExternalSourceCheckLog[] = [];

    await Promise.all(
      activeSources.map(async (src) => {
        if (src.type === 'openfoodfacts') {
          const seenKeys = new Set<string>();
          let hadSuccess = false;
          let lastErrStatus: ExternalSourceStatus = 'connection_error';
          let lastErrMsg = '';
          let foundCount = 0;

          for (const q of queries) {
            const fb = await runDirectBrowserSourceFallback('openfoodfacts', src.url, q, 20, 1);
            if (fb.ok) {
              hadSuccess = true;
              fb.rawItems.forEach((rawItem, idx) => {
                const rec = mapRawItemToRecord(
                  rawItem,
                  idx,
                  {
                    sourceId: src.id,
                    sourceName: src.name,
                    sourceType: src.type,
                    url: src.url,
                  },
                  nowIso
                );
                const key = rec.barcode || rec.id;
                if (!seenKeys.has(key) && rec.name.trim()) {
                  seenKeys.add(key);
                  collected.push(rec);
                  foundCount += 1;
                }
              });
            } else {
              lastErrStatus = fb.statusCode;
              lastErrMsg = fb.message;
            }
          }

          logs.push({
            sourceId: src.id,
            sourceName: src.name,
            url: src.url,
            status: hadSuccess ? 'ok' : 'error',
            statusCode: hadSuccess ? (foundCount > 0 ? 'connected' : 'no_results') : lastErrStatus,
            message: hadSuccess
              ? foundCount > 0
                ? `Проверены запросы (${queries.length}): найдено ${foundCount} позиций.`
                : 'Запрос выполнен, товары не найдены.'
              : lastErrMsg || 'Источник недоступен.',
            foundCount,
          });
          return;
        }

        const fb = await runDirectBrowserSourceFallback(src.type, src.url, queries[0], 30, 1);
        fb.rawItems.forEach((rawItem, idx) => {
          const rec = mapRawItemToRecord(
            rawItem,
            idx,
            {
              sourceId: src.id,
              sourceName: src.name,
              sourceType: src.type,
              url: src.url,
            },
            nowIso
          );
          if (rec.name.trim()) collected.push(rec);
        });
        logs.push({
          sourceId: src.id,
          sourceName: src.name,
          url: src.url,
          status: fb.ok ? 'ok' : 'error',
          statusCode: fb.statusCode,
          message: fb.message,
          foundCount: fb.rawItems.length,
        });
      })
    );

    return { results: collected, logs };
  }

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
