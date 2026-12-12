import 'dotenv/config';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const USER_AGENT = 'VkusLab/2.0 (+https://vkuslab.app; support@vkuslab.app)';

type ExternalSourceType =
  | 'openfoodfacts'
  | 'perekrestok'
  | 'json_feed'
  | 'csv_feed'
  | 'html_catalog'
  | 'search_api';

type ExternalSourceStatus =
  | 'idle'
  | 'available'
  | 'connected'
  | 'auth_error'
  | 'connection_error'
  | 'format_error'
  | 'no_results'
  | 'rate_limited'
  | 'setup_required';

interface ParsedExternalItem {
  id: string;
  barcode?: string;
  name: string;
  brand: string;
  category: string;
  ingredients: string;
  nutrition?: string;
  imageUrl?: string;
  price: number | null;
  packageSize: number | null;
  packageUnit: 'г' | 'мл' | 'шт' | 'кг' | 'л' | null;
  stores: string;
  rating: number | null;
  nutritionGrade?: string;
  sourceUrl: string;
}

interface AdapterFetchResult {
  ok: boolean;
  statusCode: ExternalSourceStatus;
  httpStatus: number;
  items: ParsedExternalItem[];
  processedCount: number;
  errorCount: number;
  message: string;
  totalAvailable?: number;
}

interface SafeHttpResponse {
  received: boolean;
  httpStatus: number;
  contentType: string;
  text: string;
  finalUrl: string;
  errorStatusCode?: ExternalSourceStatus;
  errorMessage?: string;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (!net.isIP(ip)) return true;
  if (ip === '::1' || ip === '0.0.0.0' || ip === '127.0.0.1') return true;
  if (ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('169.254.')) return true;
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1] || '0');
    if (second >= 16 && second <= 31) return true;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(lower.replace('::ffff:', ''));
  }
  return false;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный URL внешнего источника.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Разрешены только адреса http:// или https://.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Локальные и внутренние сетевые адреса запрещены.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Подключение к приватным IP-адресам запрещено.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0 || records.some((r) => isPrivateOrBlockedIp(r.address))) {
      throw new Error('Целевой хост разрешается во внутренний или недопустимый IP-адрес.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('IP-адрес')) {
      throw err;
    }
    throw new Error(`Не удалось разрешить доменное имя «${host}».`);
  }

  return parsed;
}

function sanitizeImageUrl(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    // ignore invalid url
  }
  return undefined;
}

function parseUnitText(raw: unknown): {
  size: number | null;
  unit: 'г' | 'мл' | 'шт' | 'кг' | 'л' | null;
} {
  const s = String(raw ?? '').trim();
  if (!s) return { size: null, unit: null };
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(кг|мл|шт|гр|г|л|kg|ml|g|l|pcs)(?=$|[\s.,;)/])/i);
  if (!m) return { size: null, unit: null };
  const size = Number(m[1].replace(',', '.'));
  const uRaw = m[2].toLowerCase();
  let unit: 'г' | 'мл' | 'шт' | 'кг' | 'л' | null = null;
  if (uRaw === 'г' || uRaw === 'гр' || uRaw === 'g') unit = 'г';
  else if (uRaw === 'кг' || uRaw === 'kg') unit = 'кг';
  else if (uRaw === 'мл' || uRaw === 'ml') unit = 'мл';
  else if (uRaw === 'л' || uRaw === 'l') unit = 'л';
  else if (uRaw === 'шт' || uRaw === 'pcs') unit = 'шт';
  return { size: Number.isFinite(size) && size > 0 ? size : null, unit };
}

function parseNum(raw: unknown): number | null {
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

/**
 * Unified external HTTP request handler.
 * Checks:
 * 1) Response received
 * 2) HTTP status code
 * 3) Content-Type header
 * 4) Non-empty body
 * 5) Safe redirect destination validation
 */
async function safeExternalHttpGet(
  url: string,
  accept = 'application/json,text/html,text/csv,*/*',
  timeoutMs = 15000,
  extraHeaders: Record<string, string> = {}
): Promise<SafeHttpResponse> {
  let safe: URL;
  try {
    safe = await assertSafeExternalUrl(url);
  } catch (err) {
    return {
      received: false,
      httpStatus: 0,
      contentType: '',
      text: '',
      finalUrl: url,
      errorStatusCode: 'connection_error',
      errorMessage: err instanceof Error ? err.message : 'Недопустимый URL источника.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(safe.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
        ...extraHeaders,
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    const finalUrl = res.url || safe.toString();
    if (finalUrl !== safe.toString()) {
      await assertSafeExternalUrl(finalUrl);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();

    return {
      received: true,
      httpStatus: res.status,
      contentType,
      text,
      finalUrl,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Превышен таймаут ожидания (${Math.round(timeoutMs / 1000)} сек.) при обращении к ${safe.hostname}.`
        : err instanceof Error
        ? `Ошибка сети при подключении к ${safe.hostname}: ${err.message}`
        : `Не удалось подключиться к ${safe.hostname}.`;
    return {
      received: false,
      httpStatus: 0,
      contentType: '',
      text: '',
      finalUrl: safe.toString(),
      errorStatusCode: 'connection_error',
      errorMessage: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Unified safe JSON body parser.
 * Never runs JSON.parse blindly on empty responses or HTML error/login/WAF pages.
 */
function safeParseJsonResponse<T = unknown>(
  resp: SafeHttpResponse
): {
  ok: boolean;
  data?: T;
  statusCode: ExternalSourceStatus;
  message: string;
} {
  if (!resp.received) {
    return {
      ok: false,
      statusCode: resp.errorStatusCode || 'connection_error',
      message: resp.errorMessage || 'Сервер не ответил.',
    };
  }

  const trimmed = resp.text.trim();
  const isHtml =
    resp.contentType.includes('text/html') ||
    resp.contentType.includes('application/xhtml') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<');

  if (resp.httpStatus === 401) {
    return {
      ok: false,
      statusCode: 'auth_error',
      message: 'Ошибка авторизации (HTTP 401): требуется действующий API-ключ или токен доступа.',
    };
  }

  if (resp.httpStatus === 429) {
    return {
      ok: false,
      statusCode: 'rate_limited',
      message: 'Ограничение запросов (HTTP 429): превышен лимит API внешнего источника.',
    };
  }

  if (!trimmed) {
    return {
      ok: false,
      statusCode: resp.httpStatus >= 400 ? 'connection_error' : 'format_error',
      message:
        resp.httpStatus >= 400
          ? `Сервер вернул HTTP ${resp.httpStatus} с пустым телом ответа.`
          : 'Сервер вернул пустой ответ (0 байт) вместо JSON.',
    };
  }

  if (isHtml) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const htmlTitle = titleMatch?.[1]?.trim() || '';
    if (resp.httpStatus === 403) {
      return {
        ok: false,
        statusCode: 'connection_error',
        message: `Доступ к источнику ограничен (HTTP 403 / защита от автоматических запросов${
          htmlTitle ? `: «${htmlTitle}»` : ''
        }).`,
      };
    }
    return {
      ok: false,
      statusCode: 'format_error',
      message: `Источник вернул HTML-страницу вместо JSON API${
        htmlTitle ? ` («${htmlTitle}»)` : ''
      }.`,
    };
  }

  let parsed: T;
  try {
    parsed = JSON.parse(trimmed) as T;
  } catch (err) {
    return {
      ok: false,
      statusCode: 'format_error',
      message: `Некорректный JSON-ответ (HTTP ${resp.httpStatus}, Content-Type: ${
        resp.contentType || 'не указан'
      }): ${err instanceof Error ? err.message : 'ошибка разбора'}.`,
    };
  }

  if (resp.httpStatus < 200 || resp.httpStatus >= 300) {
    return {
      ok: false,
      data: parsed,
      statusCode: resp.httpStatus === 403 ? 'auth_error' : 'connection_error',
      message: `API вернул HTTP ${resp.httpStatus}.`,
    };
  }

  return {
    ok: true,
    data: parsed,
    statusCode: 'connected',
    message: 'OK',
  };
}

function formatOpenFoodFactsNutrition(nutriments: unknown): string | undefined {
  if (!nutriments || typeof nutriments !== 'object') return undefined;
  const n = nutriments as Record<string, unknown>;
  const kcal = parseNum(n['energy-kcal_100g'] ?? n['energy-kcal']);
  const proteins = parseNum(n.proteins_100g ?? n.proteins);
  const fat = parseNum(n.fat_100g ?? n.fat);
  const carbs = parseNum(n.carbohydrates_100g ?? n.carbohydrates);

  const fmt = (nVal: number) => Number(nVal.toFixed(1));
  const parts: string[] = [];
  if (kcal !== null) parts.push(`${Math.round(kcal)} ккал`);
  if (proteins !== null) parts.push(`Б: ${fmt(proteins)} г`);
  if (fat !== null) parts.push(`Ж: ${fmt(fat)} г`);
  if (carbs !== null) parts.push(`У: ${fmt(carbs)} г`);
  return parts.length > 0 ? `${parts.join(', ')} (на 100 г)` : undefined;
}

function mapOpenFoodFactsProduct(
  p: Record<string, unknown>,
  defaultHostOrigin: string,
  index: number
): ParsedExternalItem | null {
  const name = String(p.product_name_ru || p.product_name || p.generic_name_ru || '').trim();
  if (!name) return null;

  const code = String(p.code || p._id || '').trim();
  const explicitQty = parseNum(p.product_quantity);
  const parsedQty = parseUnitText(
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
    nutrition: formatOpenFoodFactsNutrition(p.nutriments),
    imageUrl: sanitizeImageUrl(p.image_front_small_url || p.image_url || p.image_small_url),
    price: null,
    packageSize: parsedQty.size,
    packageUnit: parsedQty.unit,
    stores: Array.isArray(p.stores_tags)
      ? p.stores_tags.join(', ')
      : String(p.stores || '').trim(),
    rating: null,
    nutritionGrade:
      typeof p.nutriscore_grade === 'string' && p.nutriscore_grade !== 'unknown'
        ? p.nutriscore_grade.toUpperCase()
        : undefined,
    sourceUrl,
  };
}

/**
 * Adapter 1: Open Food Facts API (documented search.openfoodfacts.org, /cgi/search.pl, /api/v2/product/{barcode}.json)
 */
async function openFoodFactsAdapter(
  baseUrl: string,
  query: string,
  pageSize = 25,
  page = 1
): Promise<AdapterFetchResult> {
  const rawQuery = query.trim() || 'мармелад';
  const cleanSize = Math.min(40, Math.max(5, pageSize));
  const cleanPage = Math.max(1, page);
  const fields =
    'code,product_name,product_name_ru,generic_name_ru,brands,categories,ingredients_text,ingredients_text_ru,quantity,product_quantity,product_quantity_unit,stores,nutriscore_grade,nutriments,image_front_small_url,image_url';

  let parsedInputUrl: URL | null = null;
  try {
    parsedInputUrl = await assertSafeExternalUrl(baseUrl.trim() || 'https://ru.openfoodfacts.org');
  } catch (err) {
    return {
      ok: false,
      statusCode: 'connection_error',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: err instanceof Error ? err.message : 'Некорректный URL Open Food Facts.',
    };
  }

  const normalizedOrigin = parsedInputUrl.hostname.includes('openfoodfacts.org')
    ? parsedInputUrl.origin
    : 'https://ru.openfoodfacts.org';

  // Direct barcode lookup via documented v2 Product API
  if (/^\d{8,14}$/.test(rawQuery)) {
    const barcodeUrl = `${normalizedOrigin}/api/v2/product/${encodeURIComponent(
      rawQuery
    )}.json?fields=${fields}`;
    const resp = await safeExternalHttpGet(barcodeUrl, 'application/json', 12000);
    const jsonRes = safeParseJsonResponse<{ status?: number; product?: Record<string, unknown> }>(resp);
    if (!jsonRes.ok) {
      return {
        ok: false,
        statusCode: jsonRes.statusCode,
        httpStatus: resp.httpStatus,
        items: [],
        processedCount: 0,
        errorCount: 1,
        message: jsonRes.message,
      };
    }
    if (jsonRes.data?.status === 1 && jsonRes.data.product) {
      const mapped = mapOpenFoodFactsProduct(jsonRes.data.product, normalizedOrigin, 0);
      if (mapped) {
        return {
          ok: true,
          statusCode: 'connected',
          httpStatus: resp.httpStatus,
          items: [mapped],
          processedCount: 1,
          errorCount: 0,
          message: `Товар по штрихкоду ${rawQuery} найден в Open Food Facts.`,
          totalAvailable: 1,
        };
      }
    }
    return {
      ok: true,
      statusCode: 'no_results',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 0,
      message: `Штрихкод ${rawQuery} не найден в базе Open Food Facts.`,
      totalAvailable: 0,
    };
  }

  // Try documented regional Russian CGI search & Search-a-licious API (avoids world.openfoodfacts.org login HTML gate)
  const candidateUrls: Array<{ label: string; url: string; mode: 'cgi' | 'sal' }> = [];

  if (normalizedOrigin === 'https://world.openfoodfacts.org') {
    candidateUrls.push(
      {
        label: 'Search-a-licious API',
        url: `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
          rawQuery
        )}&page_size=${cleanSize}&page=${cleanPage}`,
        mode: 'sal',
      },
      {
        label: 'RU Open Food Facts Search API',
        url: `https://ru.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
          rawQuery
        )}&search_simple=1&action=process&json=1&page=${cleanPage}&page_size=${cleanSize}&fields=${fields}`,
        mode: 'cgi',
      }
    );
  } else {
    candidateUrls.push(
      {
        label: 'Open Food Facts Search API',
        url: `${normalizedOrigin}/cgi/search.pl?search_terms=${encodeURIComponent(
          rawQuery
        )}&search_simple=1&action=process&json=1&page=${cleanPage}&page_size=${cleanSize}&fields=${fields}`,
        mode: 'cgi',
      },
      {
        label: 'Search-a-licious API',
        url: `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
          rawQuery
        )}&page_size=${cleanSize}&page=${cleanPage}`,
        mode: 'sal',
      }
    );
  }

  let lastError: AdapterFetchResult | null = null;

  for (const endpoint of candidateUrls) {
    const resp = await safeExternalHttpGet(endpoint.url, 'application/json', 15000);
    const parsed = safeParseJsonResponse<{
      products?: Array<Record<string, unknown>>;
      hits?: Array<Record<string, unknown>>;
      count?: number;
    }>(resp);

    if (!parsed.ok || !parsed.data) {
      lastError = {
        ok: false,
        statusCode: parsed.statusCode,
        httpStatus: resp.httpStatus,
        items: [],
        processedCount: 0,
        errorCount: 1,
        message: `${endpoint.label}: ${parsed.message}`,
      };
      // Continue to secondary documented endpoint when primary hits HTML login gate or transient error
      continue;
    }

    const rawList =
      endpoint.mode === 'sal'
        ? Array.isArray(parsed.data.hits)
          ? parsed.data.hits
          : []
        : Array.isArray(parsed.data.products)
        ? parsed.data.products
        : [];

    const items: ParsedExternalItem[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const mapped = mapOpenFoodFactsProduct(rawList[i], 'https://ru.openfoodfacts.org', i);
      if (mapped) items.push(mapped);
    }

    const totalCount = Number(parsed.data.count || items.length);

    if (items.length === 0) {
      return {
        ok: true,
        statusCode: 'no_results',
        httpStatus: resp.httpStatus,
        items: [],
        processedCount: 0,
        errorCount: 0,
        message: `Open Food Facts (${endpoint.label}): по запросу «${rawQuery}» товары не найдены.`,
        totalAvailable: 0,
      };
    }

    return {
      ok: true,
      statusCode: 'connected',
      httpStatus: resp.httpStatus,
      items,
      processedCount: rawList.length,
      errorCount: 0,
      message: `Подключено (${endpoint.label}). Получено ${items.length} товаров (доступно в базе: ${totalCount}).`,
      totalAvailable: totalCount,
    };
  }

  return (
    lastError || {
      ok: false,
      statusCode: 'connection_error',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Open Food Facts API не ответил корректным JSON.',
    }
  );
}

/**
 * Adapter 2: Google Custom Search JSON API (https://www.googleapis.com/customsearch/v1)
 */
async function googleCustomSearchAdapter(
  query: string,
  maxResults = 10
): Promise<AdapterFetchResult> {
  const apiKey = process.env.GOOGLE_SEARCH_API_KEY?.trim();
  const cx = process.env.GOOGLE_SEARCH_CX?.trim();
  if (!apiKey || !cx) {
    return {
      ok: false,
      statusCode: 'setup_required',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message:
        'Требуется настройка: на сервере не заданы переменные окружения GOOGLE_SEARCH_API_KEY и GOOGLE_SEARCH_CX. Поиск через Google Custom Search API не выполнен.',
    };
  }

  const cleanQuery = query.trim() || 'продукты питания цена';
  const endpoint = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(
    apiKey
  )}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(cleanQuery)}&num=${Math.min(
    10,
    Math.max(1, maxResults)
  )}&hl=ru&gl=ru`;

  const resp = await safeExternalHttpGet(endpoint, 'application/json', 14000);
  const parsed = safeParseJsonResponse<{
    items?: Array<Record<string, unknown>>;
    searchInformation?: { totalResults?: string };
    error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
  }>(resp);

  if (!parsed.ok) {
    const apiErrMsg = parsed.data?.error?.message || '';
    const errReason = parsed.data?.error?.errors?.[0]?.reason || '';

    if (
      resp.httpStatus === 401 ||
      errReason === 'keyInvalid' ||
      errReason === 'badRequest' ||
      apiErrMsg.toLowerCase().includes('api key not valid')
    ) {
      return {
        ok: false,
        statusCode: 'auth_error',
        httpStatus: resp.httpStatus,
        items: [],
        processedCount: 0,
        errorCount: 1,
        message: 'Ошибка авторизации Google Custom Search API: неверный GOOGLE_SEARCH_API_KEY или GOOGLE_SEARCH_CX.',
      };
    }

    if (
      resp.httpStatus === 429 ||
      errReason === 'rateLimitExceeded' ||
      errReason === 'dailyLimitExceeded' ||
      errReason === 'userRateLimitExceeded'
    ) {
      return {
        ok: false,
        statusCode: 'rate_limited',
        httpStatus: resp.httpStatus,
        items: [],
        processedCount: 0,
        errorCount: 1,
        message: 'Ограничение запросов: исчерпана дневная или минутная квота Google Custom Search API.',
      };
    }

    return {
      ok: false,
      statusCode: parsed.statusCode,
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: apiErrMsg ? `Google API ошибка: ${apiErrMsg}` : parsed.message,
    };
  }

  const raw = Array.isArray(parsed.data?.items) ? parsed.data.items : [];
  if (raw.length === 0) {
    return {
      ok: true,
      statusCode: 'no_results',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 0,
      message: `Google Custom Search API: по запросу «${cleanQuery}» результаты не найдены.`,
      totalAvailable: 0,
    };
  }

  const items: ParsedExternalItem[] = raw.map((r, idx) => {
    const title = String(r.title || '').trim();
    const snippet = String(r.snippet || '').trim();
    const pagemap = (r.pagemap && typeof r.pagemap === 'object' ? r.pagemap : {}) as Record<
      string,
      Array<Record<string, unknown>>
    >;
    const offer = pagemap.offer?.[0];
    const productMeta = pagemap.product?.[0];
    const img = pagemap.cse_image?.[0]?.src || pagemap.cse_thumbnail?.[0]?.src;

    const qty = parseUnitText(`${title} ${snippet}`);
    const priceMatch = snippet.match(/(\d[\d\s]{1,7})\s*(?:₽|руб\.?)/i);
    const pagemapPrice = offer ? parseNum(offer.price) : null;

    return {
      id: `gcs-${idx + 1}-${encodeURIComponent(String(r.link || title)).slice(0, 18)}`,
      name: String(productMeta?.name || title),
      brand: String(productMeta?.brand || r.displayLink || '').trim(),
      category: String(productMeta?.category || 'Веб-поиск (Google Custom Search)').trim(),
      ingredients: snippet,
      imageUrl: sanitizeImageUrl(img),
      price: pagemapPrice ?? (priceMatch ? parseNum(priceMatch[1]) : null),
      packageSize: qty.size,
      packageUnit: qty.unit,
      stores: String(r.displayLink || '').trim(),
      rating: null,
      sourceUrl: String(r.link || '').trim(),
    };
  });

  return {
    ok: true,
    statusCode: 'connected',
    httpStatus: resp.httpStatus,
    items,
    processedCount: raw.length,
    errorCount: 0,
    message: `Google Custom Search API: получено ${items.length} результатов.`,
    totalAvailable: Number(parsed.data?.searchInformation?.totalResults || items.length),
  };
}

function extractJsonLdProducts(html: string, pageUrl: string): ParsedExternalItem[] {
  const items: ParsedExternalItem[] = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  let hostName = '';
  try {
    hostName = new URL(pageUrl).hostname;
  } catch {
    hostName = '';
  }

  const collectFromNode = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) collectFromNode(child);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj['@graph']) collectFromNode(obj['@graph']);
    if (obj['@type'] === 'ItemList' && Array.isArray(obj.itemListElement)) {
      collectFromNode(obj.itemListElement);
      return;
    }
    if (obj['@type'] === 'ListItem' && obj.item) {
      collectFromNode(obj.item);
      return;
    }
    const typeVal = String(obj['@type'] || '');
    if (typeVal.includes('Product') && typeof obj.name === 'string') {
      const offers = (Array.isArray(obj.offers) ? obj.offers[0] : obj.offers) as
        | Record<string, unknown>
        | undefined;
      const brandObj = obj.brand as Record<string, unknown> | string | undefined;
      const brandName =
        typeof brandObj === 'string'
          ? brandObj
          : brandObj && typeof brandObj.name === 'string'
          ? brandObj.name
          : '';
      const qty = parseUnitText(`${obj.weight || ''} ${obj.name}`);
      const imgRaw = Array.isArray(obj.image) ? obj.image[0] : obj.image;
      items.push({
        id: String(obj.sku || obj.gtin13 || `ld-${items.length + 1}`),
        barcode:
          typeof obj.gtin13 === 'string' && /^\d{8,14}$/.test(obj.gtin13) ? obj.gtin13 : undefined,
        name: obj.name.trim(),
        brand: brandName.trim(),
        category: String(obj.category || 'Каталог магазина/производителя').trim(),
        ingredients: String(obj.description || '').trim(),
        imageUrl: sanitizeImageUrl(imgRaw),
        price: offers ? parseNum(offers.price || offers.lowPrice) : null,
        packageSize: qty.size,
        packageUnit: qty.unit,
        stores: hostName,
        rating:
          obj.aggregateRating && typeof obj.aggregateRating === 'object'
            ? parseNum((obj.aggregateRating as Record<string, unknown>).ratingValue)
            : null,
        sourceUrl: String(obj.url || pageUrl),
      });
    }
  };

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      collectFromNode(parsed);
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  if (items.length === 0) {
    const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const priceMatch = html.match(
      /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i
    );
    const imgMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const descMatch = html.match(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i
    );
    // Only accept OpenGraph when price meta tag or explicit product signal is present — never treat generic homepages as products!
    if (titleMatch?.[1] && priceMatch?.[1]) {
      const name = titleMatch[1].trim();
      const qty = parseUnitText(name);
      items.push({
        id: `og-${Date.now()}`,
        name,
        brand: hostName,
        category: 'Страница товара',
        ingredients: descMatch?.[1]?.trim() || '',
        imageUrl: sanitizeImageUrl(imgMatch?.[1]),
        price: parseNum(priceMatch[1]),
        packageSize: qty.size,
        packageUnit: qty.unit,
        stores: hostName,
        rating: null,
        sourceUrl: pageUrl,
      });
    }
  }

  return items;
}

/**
 * Adapter 3: Перекрёсток (www.perekrestok.ru) dedicated adapter.
 * Checks real HTTP availability & schema.org/JSON-LD without bypassing CAPTCHA/WAF/auth.
 */
async function perekrestokAdapter(url: string, _query: string): Promise<AdapterFetchResult> {
  const targetUrl = url.trim() || 'https://www.perekrestok.ru/';
  const resp = await safeExternalHttpGet(
    targetUrl,
    'text/html,application/xhtml+xml,application/json',
    12000,
    { 'Accept-Language': 'ru-RU,ru;q=0.9' }
  );

  if (!resp.received) {
    return {
      ok: false,
      statusCode: resp.errorStatusCode || 'connection_error',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: resp.errorMessage || 'Сервер perekrestok.ru недоступен.',
    };
  }

  if (resp.httpStatus === 401 || resp.httpStatus === 403 || resp.httpStatus === 429) {
    return {
      ok: false,
      statusCode: resp.httpStatus === 429 ? 'rate_limited' : 'connection_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `Перекрёсток (perekrestok.ru) вернул HTTP ${resp.httpStatus} (ограничение доступа / защита сайта от автоматических запросов; открытый публичный API отсутствует).`,
    };
  }

  if (!resp.text.trim()) {
    return {
      ok: false,
      statusCode: 'format_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `perekrestok.ru вернул пустой ответ (HTTP ${resp.httpStatus}).`,
    };
  }

  const items = extractJsonLdProducts(resp.text, resp.finalUrl);
  if (items.length === 0) {
    return {
      ok: false,
      statusCode: 'format_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message:
        'Главная/указанная страница perekrestok.ru не содержит открытого JSON-LD каталога товаров или требует клиентского рендеринга / авторизации.',
    };
  }

  return {
    ok: true,
    statusCode: 'connected',
    httpStatus: resp.httpStatus,
    items,
    processedCount: items.length,
    errorCount: 0,
    message: `Перекрёсток: извлечено ${items.length} карточек товаров.`,
    totalAvailable: items.length,
  };
}

/**
 * Adapter 4: HTML Catalog (JSON-LD Product / ItemList / product OpenGraph)
 */
async function htmlCatalogAdapter(url: string): Promise<AdapterFetchResult> {
  if (!url.trim()) {
    return {
      ok: false,
      statusCode: 'setup_required',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Требуется настройка: укажите URL страницы каталога или карточки товара.',
    };
  }

  // Delegate Perekrestok domains to dedicated adapter
  try {
    if (new URL(url.trim()).hostname.includes('perekrestok.ru')) {
      return perekrestokAdapter(url, '');
    }
  } catch {
    // Let safeExternalHttpGet validate malformed URL
  }

  const resp = await safeExternalHttpGet(url, 'text/html,application/xhtml+xml', 14000, {
    'Accept-Language': 'ru-RU,ru;q=0.9',
  });

  if (!resp.received) {
    return {
      ok: false,
      statusCode: resp.errorStatusCode || 'connection_error',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: resp.errorMessage || 'Не удалось подключиться к сайту.',
    };
  }

  if (resp.httpStatus === 401) {
    return {
      ok: false,
      statusCode: 'auth_error',
      httpStatus: 401,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Сайт требует авторизации (HTTP 401).',
    };
  }
  if (resp.httpStatus === 403 || resp.httpStatus === 429) {
    return {
      ok: false,
      statusCode: resp.httpStatus === 429 ? 'rate_limited' : 'connection_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `Доступ к сайту ограничен (HTTP ${resp.httpStatus} / защита от автоматических запросов).`,
    };
  }
  if (resp.httpStatus < 200 || resp.httpStatus >= 300) {
    return {
      ok: false,
      statusCode: 'connection_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `Сайт вернул HTTP ${resp.httpStatus}.`,
    };
  }
  if (!resp.text.trim()) {
    return {
      ok: false,
      statusCode: 'format_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Сайт вернул пустой ответ (0 байт).',
    };
  }

  const items = extractJsonLdProducts(resp.text, resp.finalUrl);
  if (items.length === 0) {
    return {
      ok: false,
      statusCode: 'format_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message:
        'Страница открылась, но не содержит структурированной разметки товаров (JSON-LD Product / price meta) — не является каталогом или API товаров.',
    };
  }

  return {
    ok: true,
    statusCode: 'connected',
    httpStatus: resp.httpStatus,
    items,
    processedCount: items.length,
    errorCount: 0,
    message: `Каталог подключён. Извлечено товарных карточек: ${items.length}.`,
    totalAvailable: items.length,
  };
}

/**
 * Adapter 5: JSON Feed API
 */
async function jsonFeedAdapter(url: string): Promise<AdapterFetchResult> {
  if (!url.trim()) {
    return {
      ok: false,
      statusCode: 'setup_required',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Требуется настройка: укажите URL JSON API каталога.',
    };
  }

  const resp = await safeExternalHttpGet(url, 'application/json', 14000);
  const parsed = safeParseJsonResponse<unknown>(resp);
  if (!parsed.ok) {
    return {
      ok: false,
      statusCode: parsed.statusCode,
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: parsed.message,
    };
  }

  const json = parsed.data;
  const rawList: unknown = Array.isArray(json)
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
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Ошибка формата: JSON-ответ не содержит массив товаров (products / items / data).',
    };
  }

  const items: ParsedExternalItem[] = [];
  for (let i = 0; i < Math.min(rawList.length, 200); i++) {
    const r = rawList[i] as Record<string, unknown>;
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name || r.product_name || r.title || '').trim();
    if (!name) continue;
    const parsedQty = parseUnitText(r.quantity || r.weight || r.volume || name);
    items.push({
      id: String(r.id || r.sku || `json-${i + 1}`),
      barcode: typeof r.barcode === 'string' ? r.barcode : undefined,
      name,
      brand: String(r.brand || r.manufacturer || '').trim(),
      category: String(r.category || r.group || 'Внешний JSON-каталог').trim(),
      ingredients: String(r.ingredients || r.composition || r.description || '').trim(),
      nutrition: typeof r.nutrition === 'string' ? r.nutrition : undefined,
      imageUrl: sanitizeImageUrl(r.imageUrl || r.image),
      price: parseNum(r.price),
      packageSize: parseNum(r.packageSize) ?? parsedQty.size,
      packageUnit: parsedQty.unit,
      stores: String(r.stores || r.shop || '').trim(),
      rating: parseNum(r.rating),
      sourceUrl: String(r.url || r.link || url).trim(),
    });
  }

  return {
    ok: true,
    statusCode: items.length > 0 ? 'connected' : 'no_results',
    httpStatus: resp.httpStatus,
    items,
    processedCount: rawList.length,
    errorCount: 0,
    message:
      items.length > 0
        ? `JSON-каталог доступен. Получено записей: ${items.length}.`
        : 'JSON-ответ корректен, но товары отсутствуют.',
    totalAvailable: rawList.length,
  };
}

function parseCsvLines(text: string): Array<Record<string, string>> {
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
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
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
 * Adapter 6: CSV / Google Sheets Feed
 */
async function csvFeedAdapter(url: string): Promise<AdapterFetchResult> {
  if (!url.trim()) {
    return {
      ok: false,
      statusCode: 'setup_required',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: 'Требуется настройка: укажите ссылку на CSV или открытую Google Таблицу.',
    };
  }

  let fetchUrl = url.trim();
  const gsheetMatch = fetchUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (gsheetMatch) {
    const gidMatch = fetchUrl.match(/[?#&]gid=(\d+)/);
    fetchUrl = `https://docs.google.com/spreadsheets/d/${gsheetMatch[1]}/export?format=csv&gid=${
      gidMatch ? gidMatch[1] : '0'
    }`;
  }

  const resp = await safeExternalHttpGet(fetchUrl, 'text/csv,text/plain', 14000);
  if (!resp.received) {
    return {
      ok: false,
      statusCode: resp.errorStatusCode || 'connection_error',
      httpStatus: 0,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: resp.errorMessage || 'Не удалось загрузить CSV.',
    };
  }
  if (resp.httpStatus === 401 || resp.httpStatus === 403) {
    return {
      ok: false,
      statusCode: 'auth_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `Доступ к таблице/CSV запрещён (HTTP ${resp.httpStatus}). Откройте доступ «Все, у кого есть ссылка — Читатель».`,
    };
  }
  if (resp.httpStatus < 200 || resp.httpStatus >= 300) {
    return {
      ok: false,
      statusCode: 'connection_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: `Сервер вернул HTTP ${resp.httpStatus}.`,
    };
  }
  const trimmed = resp.text.trim();
  if (!trimmed || resp.contentType.includes('text/html') || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    return {
      ok: false,
      statusCode: trimmed ? 'auth_error' : 'format_error',
      httpStatus: resp.httpStatus,
      items: [],
      processedCount: 0,
      errorCount: 1,
      message: trimmed
        ? 'Вместо CSV возвращена HTML-страница (возможно, таблица закрыта от публичного чтения).'
        : 'Сервер вернул пустой CSV-файл.',
    };
  }

  const rows = parseCsvLines(resp.text);
  const items: ParsedExternalItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const entries = Object.entries(row);
    const findVal = (keys: string[]) => {
      const hit = entries.find(([k]) => keys.some((sub) => k.toLowerCase().includes(sub)));
      return hit ? hit[1] : '';
    };
    const name = findVal(['product', 'name', 'название', 'товар', 'наименование']) || entries[0]?.[1] || '';
    if (!name) continue;
    const rawQty = findVal(['вес', 'объем', 'объём', 'weight', 'volume', 'quantity', 'фасовка']) || name;
    const parsedQty = parseUnitText(rawQty);
    items.push({
      id: findVal(['id', 'sku', 'артикул']) || `csv-${i + 1}`,
      barcode: findVal(['barcode', 'штрихкод']) || undefined,
      name,
      brand: findVal(['brand', 'бренд', 'производитель']),
      category: findVal(['category', 'категория']) || 'Внешний CSV-источник',
      ingredients: findVal(['состав', 'ingredient', 'описание', 'description']),
      price: parseNum(findVal(['price', 'цена'])),
      packageSize: parsedQty.size,
      packageUnit: parsedQty.unit,
      stores: findVal(['store', 'магазин', 'источник']),
      rating: parseNum(findVal(['rating', 'рейтинг'])),
      sourceUrl: findVal(['url', 'link', 'ссылка']) || url,
    });
  }

  return {
    ok: true,
    statusCode: items.length > 0 ? 'connected' : 'no_results',
    httpStatus: resp.httpStatus,
    items,
    processedCount: rows.length,
    errorCount: 0,
    message:
      items.length > 0
        ? `CSV-источник подключён. Загружено записей: ${items.length}.`
        : 'CSV прочитан, но товарные строки не найдены.',
    totalAvailable: rows.length,
  };
}

async function runSourceAdapter(
  type: ExternalSourceType,
  url: string,
  query: string,
  pageSize = 25,
  page = 1
): Promise<AdapterFetchResult> {
  if (type === 'openfoodfacts') return openFoodFactsAdapter(url, query, pageSize, page);
  if (type === 'perekrestok') return perekrestokAdapter(url, query);
  if (type === 'json_feed') return jsonFeedAdapter(url);
  if (type === 'csv_feed') return csvFeedAdapter(url);
  if (type === 'html_catalog') return htmlCatalogAdapter(url);
  if (type === 'search_api') return googleCustomSearchAdapter(query, Math.min(10, pageSize));
  return {
    ok: false,
    statusCode: 'format_error',
    httpStatus: 0,
    items: [],
    processedCount: 0,
    errorCount: 1,
    message: 'Неподдерживаемый тип внешнего источника.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Handle malformed JSON request bodies without crashing or returning HTML 500
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
        res.status(400).json({
          ok: false,
          statusCode: 'format_error',
          message: 'Некорректный JSON в теле запроса к серверу.',
        });
        return;
      }
      next(err);
    }
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'ВкусЛаб API',
      capabilities: {
        openFoodFacts: true,
        perekrestokAdapter: true,
        jsonFeed: true,
        csvFeed: true,
        htmlCatalogJsonLd: true,
        googleCustomSearchConfigured: Boolean(
          process.env.GOOGLE_SEARCH_API_KEY?.trim() && process.env.GOOGLE_SEARCH_CX?.trim()
        ),
      },
    });
  });

  app.post('/api/external/test', async (req, res) => {
    const body = (req.body || {}) as { type?: ExternalSourceType; url?: string; query?: string };
    if (!body.type) {
      res.status(400).json({
        ok: false,
        statusCode: 'setup_required',
        httpStatus: 400,
        sampleCount: 0,
        message: 'Не указан тип внешнего источника.',
      });
      return;
    }

    try {
      const result = await runSourceAdapter(body.type, body.url || '', body.query || '', 5, 1);
      // Respond HTTP 200 JSON even on upstream error so client always gets rich structured diagnostics (never HTTP 502 HTML!)
      res.status(200).json({
        ok: result.ok,
        statusCode: result.ok ? 'available' : result.statusCode,
        httpStatus: result.httpStatus,
        sampleCount: result.items.length,
        processedCount: result.processedCount,
        errorCount: result.errorCount,
        message: result.ok
          ? `Доступен (HTTP ${result.httpStatus}). Проверка прошла успешно, найдено пробных позиций: ${result.items.length}. Нажмите «Обновить данные» для загрузки.`
          : result.message,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        sampleCount: 0,
        processedCount: 0,
        errorCount: 1,
        message: err instanceof Error ? err.message : 'Ошибка проверки внешнего источника.',
      });
    }
  });

  app.post('/api/external/sync', async (req, res) => {
    const body = (req.body || {}) as {
      type?: ExternalSourceType;
      url?: string;
      query?: string;
      limit?: number;
      page?: number;
    };
    if (!body.type) {
      res.status(400).json({
        ok: false,
        statusCode: 'setup_required',
        items: [],
        processedCount: 0,
        errorCount: 1,
        fetchedAt: new Date().toISOString(),
        message: 'Не указан тип внешнего источника.',
      });
      return;
    }

    try {
      const result = await runSourceAdapter(
        body.type,
        body.url || '',
        body.query || '',
        body.limit || 30,
        body.page || 1
      );
      res.status(200).json({
        ok: result.ok,
        statusCode: result.statusCode,
        httpStatus: result.httpStatus,
        items: result.items,
        processedCount: result.processedCount,
        errorCount: result.errorCount,
        totalAvailable: result.totalAvailable ?? result.items.length,
        fetchedAt: new Date().toISOString(),
        message: result.message,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        items: [],
        processedCount: 0,
        errorCount: 1,
        fetchedAt: new Date().toISOString(),
        message: err instanceof Error ? err.message : 'Не удалось получить данные из источника.',
      });
    }
  });

  app.post('/api/external/search', async (req, res) => {
    const body = (req.body || {}) as {
      queries?: string[];
      sources?: Array<{ id: string; name: string; type: ExternalSourceType; url: string }>;
    };
    const queries = Array.isArray(body.queries)
      ? body.queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
      : [];
    const sources = Array.isArray(body.sources) ? body.sources.slice(0, 8) : [];

    if (queries.length === 0 || sources.length === 0) {
      res.json({ ok: true, fetchedAt: new Date().toISOString(), results: [], logs: [] });
      return;
    }

    const logs: Array<{
      sourceId: string;
      sourceName: string;
      url: string;
      status: 'ok' | 'error';
      statusCode: ExternalSourceStatus;
      message: string;
      foundCount: number;
    }> = [];
    const collected: Array<
      ParsedExternalItem & { sourceId: string; sourceName: string; sourceType: ExternalSourceType }
    > = [];

    // Execute every source independently in parallel so one unavailable source never stops the others
    await Promise.allSettled(
      sources.map(async (src) => {
        if (src.type === 'openfoodfacts' || src.type === 'search_api') {
          const seenIds = new Set<string>();
          let hadSuccess = false;
          let lastErrorStatus: ExternalSourceStatus = 'connection_error';
          let lastErrorMsg = '';
          let srcCount = 0;

          for (const q of queries) {
            try {
              const r = await runSourceAdapter(src.type, src.url, q, 20, 1);
              if (r.ok) {
                hadSuccess = true;
                for (const item of r.items) {
                  const key = item.barcode || item.id;
                  if (seenIds.has(key)) continue;
                  seenIds.add(key);
                  collected.push({
                    ...item,
                    sourceId: src.id,
                    sourceName: src.name,
                    sourceType: src.type,
                  });
                  srcCount += 1;
                }
              } else {
                lastErrorStatus = r.statusCode;
                lastErrorMsg = r.message;
                // Stop retrying setup/auth/rate-limit errors across extra queries for same key
                if (
                  r.statusCode === 'setup_required' ||
                  r.statusCode === 'auth_error' ||
                  r.statusCode === 'rate_limited'
                ) {
                  break;
                }
              }
            } catch (err) {
              lastErrorStatus = 'connection_error';
              lastErrorMsg = err instanceof Error ? err.message : 'Ошибка запроса';
            }
          }

          logs.push({
            sourceId: src.id,
            sourceName: src.name,
            url: src.type === 'search_api' ? 'https://www.googleapis.com/customsearch/v1' : src.url,
            status: hadSuccess ? 'ok' : 'error',
            statusCode: hadSuccess
              ? srcCount > 0
                ? 'connected'
                : 'no_results'
              : lastErrorStatus,
            message: hadSuccess
              ? srcCount > 0
                ? `Проверены запросы (${queries.length}): найдено ${srcCount} позиций.`
                : 'Запрос выполнен, товары не найдены.'
              : lastErrorMsg || 'Источник недоступен.',
            foundCount: srcCount,
          });
          return;
        }

        // Fixed feed / site adapters
        try {
          const r = await runSourceAdapter(src.type, src.url, queries[0], 40, 1);
          if (r.ok) {
            for (const item of r.items) {
              collected.push({
                ...item,
                sourceId: src.id,
                sourceName: src.name,
                sourceType: src.type,
              });
            }
          }
          logs.push({
            sourceId: src.id,
            sourceName: src.name,
            url: src.url,
            status: r.ok ? 'ok' : 'error',
            statusCode: r.statusCode,
            message: r.message,
            foundCount: r.items.length,
          });
        } catch (err) {
          logs.push({
            sourceId: src.id,
            sourceName: src.name,
            url: src.url,
            status: 'error',
            statusCode: 'connection_error',
            message: err instanceof Error ? err.message : 'Ошибка подключения',
            foundCount: 0,
          });
        }
      })
    );

    res.json({
      ok: true,
      fetchedAt: new Date().toISOString(),
      results: collected,
      logs,
    });
  });

  // Real Google Sheets downloader (supports full multi-sheet XLSX + CSV fallback + honest access checks)
  app.post('/api/google-sheets/fetch', async (req, res) => {
    const body = (req.body || {}) as { url?: string };
    const rawUrl = String(body.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({
        ok: false,
        statusCode: 'format_error',
        httpStatus: 400,
        message: 'Укажите ссылку на Google Таблицу.',
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = await assertSafeExternalUrl(rawUrl);
    } catch (err) {
      res.status(200).json({
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        message: err instanceof Error ? err.message : 'Некорректная ссылка на Google Таблицу.',
      });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (host !== 'docs.google.com' && host !== 'sheets.googleapis.com') {
      res.status(200).json({
        ok: false,
        statusCode: 'format_error',
        httpStatus: 0,
        message: 'Ожидается ссылка на Google Таблицу формата https://docs.google.com/spreadsheets/d/...',
      });
      return;
    }

    const idMatch = parsedUrl.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch) {
      res.status(200).json({
        ok: false,
        statusCode: 'format_error',
        httpStatus: 0,
        message: 'Не удалось распознать идентификатор Google Таблицы в ссылке.',
      });
      return;
    }

    const spreadsheetId = idMatch[1];
    const gidMatch = rawUrl.match(/[?#&]gid=(\d+)/);
    const gid = gidMatch ? gidMatch[1] : '0';

    const accessDeniedMsg =
      'Нет доступа к Google Таблице: таблица закрыта. Предоставьте доступ по ссылке («Все, у кого есть ссылка — Читатель») или настройте авторизацию Google.';

    const fetchWithTimeout = async (target: string, timeoutMs = 25000) => {
      await assertSafeExternalUrl(target);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(target, {
          method: 'GET',
          headers: { 'User-Agent': USER_AGENT },
          redirect: 'follow',
          signal: controller.signal,
        });
        if (resp.url && resp.url !== target) {
          await assertSafeExternalUrl(resp.url);
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        return {
          status: resp.status,
          finalUrl: resp.url || target,
          contentType: (resp.headers.get('content-type') || '').toLowerCase(),
          buf,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      // 1. Try full workbook (.xlsx) so ALL sheets (Sheet1, Sheet2, etc.) are read accurately
      const xlsxUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`;
      const xlsxResp = await fetchWithTimeout(xlsxUrl, 25000);

      if (
        xlsxResp.status === 401 ||
        xlsxResp.status === 403 ||
        xlsxResp.finalUrl.includes('accounts.google.com')
      ) {
        res.status(200).json({
          ok: false,
          statusCode: 'auth_error',
          httpStatus: xlsxResp.status,
          message: accessDeniedMsg,
        });
        return;
      }

      if (xlsxResp.status === 404) {
        res.status(200).json({
          ok: false,
          statusCode: 'connection_error',
          httpStatus: 404,
          message: 'Google Таблица не найдена (HTTP 404). Проверьте корректность ссылки.',
        });
        return;
      }

      const isZip =
        xlsxResp.buf.length > 4 &&
        xlsxResp.buf[0] === 0x50 &&
        xlsxResp.buf[1] === 0x4b;

      if (xlsxResp.status >= 200 && xlsxResp.status < 300 && isZip) {
        res.status(200).json({
          ok: true,
          format: 'xlsx',
          spreadsheetId,
          gid,
          byteLength: xlsxResp.buf.length,
          base64Content: xlsxResp.buf.toString('base64'),
          message: 'Google Таблица успешно загружена (XLSX, все листы).',
        });
        return;
      }

      if (xlsxResp.contentType.includes('text/html')) {
        const htmlSample = xlsxResp.buf.subarray(0, 1024).toString('utf8').toLowerCase();
        if (
          htmlSample.includes('servicelogin') ||
          htmlSample.includes('accounts.google.com') ||
          htmlSample.includes('request access') ||
          htmlSample.includes('запросить доступ')
        ) {
          res.status(200).json({
            ok: false,
            statusCode: 'auth_error',
            httpStatus: xlsxResp.status,
            message: accessDeniedMsg,
          });
          return;
        }
      }

      // 2. Fallback to CSV endpoints
      const csvUrls = [
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`,
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}`,
      ];

      let lastStatus = xlsxResp.status;
      for (const csvUrl of csvUrls) {
        const csvResp = await fetchWithTimeout(csvUrl, 20000);
        lastStatus = csvResp.status;
        if (
          csvResp.status === 401 ||
          csvResp.status === 403 ||
          csvResp.finalUrl.includes('accounts.google.com')
        ) {
          res.status(200).json({
            ok: false,
            statusCode: 'auth_error',
            httpStatus: csvResp.status,
            message: accessDeniedMsg,
          });
          return;
        }
        if (csvResp.status >= 200 && csvResp.status < 300) {
          const text = csvResp.buf.toString('utf8');
          const trimmed = text.trim().toLowerCase();
          if (trimmed && !trimmed.startsWith('<!doctype html') && !trimmed.startsWith('<html')) {
            res.status(200).json({
              ok: true,
              format: 'csv',
              spreadsheetId,
              gid,
              byteLength: csvResp.buf.length,
              textContent: text,
              message: 'Google Таблица загружена (CSV).',
            });
            return;
          }
          if (trimmed.includes('servicelogin') || trimmed.includes('accounts.google.com')) {
            res.status(200).json({
              ok: false,
              statusCode: 'auth_error',
              httpStatus: csvResp.status,
              message: accessDeniedMsg,
            });
            return;
          }
        }
      }

      res.status(200).json({
        ok: false,
        statusCode: lastStatus === 401 || lastStatus === 403 ? 'auth_error' : 'connection_error',
        httpStatus: lastStatus,
        message:
          lastStatus === 401 || lastStatus === 403
            ? accessDeniedMsg
            : `Не удалось считать Google Таблицу (HTTP ${lastStatus}). Проверьте доступ по ссылке или настройте авторизацию Google.`,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(200).json({
        ok: false,
        statusCode: 'connection_error',
        httpStatus: 0,
        message: isAbort
          ? 'Превышено время ожидания загрузки Google Таблицы.'
          : err instanceof Error
          ? err.message
          : 'Сетевая ошибка при чтении Google Таблицы.',
      });
    }
  });

  // Catch-all for unknown /api routes returning JSON (never HTML fallback!)
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      ok: false,
      statusCode: 'format_error',
      message: 'API-маршрут не найден.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ВкусЛаб server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
