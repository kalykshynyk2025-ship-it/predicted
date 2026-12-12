import 'dotenv/config';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const USER_AGENT = 'VkusLab/2.0 (product-analytics-platform)';

type ExternalSourceType =
  | 'openfoodfacts'
  | 'json_feed'
  | 'csv_feed'
  | 'html_catalog'
  | 'search_api';

interface ParsedExternalItem {
  id: string;
  name: string;
  brand: string;
  category: string;
  ingredients: string;
  price: number | null;
  packageSize: number | null;
  packageUnit: 'г' | 'мл' | 'шт' | 'кг' | 'л' | null;
  stores: string;
  rating: number | null;
  nutritionGrade?: string;
  sourceUrl: string;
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

async function fetchWithTimeout(url: string, accept = 'application/json,text/html,text/csv,*/*') {
  const safe = await assertSafeExternalUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(safe.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOpenFoodFacts(
  baseUrl: string,
  query: string,
  pageSize = 30
): Promise<{ ok: boolean; status: number; items: ParsedExternalItem[]; message: string }> {
  const safeBase = baseUrl.trim() || 'https://world.openfoodfacts.org';
  const baseObj = await assertSafeExternalUrl(safeBase);
  const fields =
    'code,product_name,product_name_ru,generic_name_ru,brands,categories,ingredients_text,ingredients_text_ru,quantity,stores,nutriscore_grade';
  const endpoint = `${baseObj.origin}/cgi/search.pl?search_terms=${encodeURIComponent(
    query.trim() || 'колбаса'
  )}&search_simple=1&action=process&json=1&page_size=${Math.min(
    40,
    Math.max(5, pageSize)
  )}&fields=${fields}`;

  const res = await fetchWithTimeout(endpoint, 'application/json');
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      items: [],
      message: `Источник вернул HTTP ${res.status}`,
    };
  }

  const data = (await res.json()) as { products?: Array<Record<string, unknown>>; count?: number };
  const rawProducts = Array.isArray(data.products) ? data.products : [];
  const items: ParsedExternalItem[] = [];

  for (const p of rawProducts) {
    const name = String(p.product_name_ru || p.product_name || p.generic_name_ru || '').trim();
    if (!name) continue;
    const code = String(p.code || p._id || '').trim();
    const qtyRaw = p.quantity || name;
    const parsedQty = parseUnitText(qtyRaw);
    const categories = String(p.categories || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const category = categories[categories.length - 1] || categories[0] || 'Продукты питания';

    items.push({
      id: code || `off-${items.length + 1}`,
      name,
      brand: String(p.brands || '').trim(),
      category,
      ingredients: String(p.ingredients_text_ru || p.ingredients_text || '').trim(),
      price: null,
      packageSize: parsedQty.size,
      packageUnit: parsedQty.unit,
      stores: String(p.stores || '').trim(),
      rating: null,
      nutritionGrade: typeof p.nutriscore_grade === 'string' ? p.nutriscore_grade.toUpperCase() : undefined,
      sourceUrl: code ? `${baseObj.origin}/product/${encodeURIComponent(code)}` : baseObj.origin,
    });
  }

  return {
    ok: true,
    status: res.status,
    items,
    message: `Подключено. Получено ${items.length} позиций (доступно в базе: ${Number(data.count || items.length)}).`,
  };
}

async function fetchJsonFeed(url: string): Promise<{
  ok: boolean;
  status: number;
  items: ParsedExternalItem[];
  message: string;
}> {
  const res = await fetchWithTimeout(url, 'application/json');
  if (!res.ok) {
    return { ok: false, status: res.status, items: [], message: `HTTP ${res.status}` };
  }
  const json = (await res.json()) as unknown;
  const list: Array<Record<string, unknown>> = Array.isArray(json)
    ? (json as Array<Record<string, unknown>>)
    : json && typeof json === 'object'
    ? ((json as Record<string, unknown>).products ||
        (json as Record<string, unknown>).items ||
        (json as Record<string, unknown>).data ||
        []) as Array<Record<string, unknown>>
    : [];

  if (!Array.isArray(list)) {
    return {
      ok: false,
      status: res.status,
      items: [],
      message: 'JSON-ответ не содержит массив товаров (products/items/data).',
    };
  }

  const items: ParsedExternalItem[] = [];
  for (let i = 0; i < Math.min(list.length, 200); i++) {
    const r = list[i];
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name || r.product_name || r.title || '').trim();
    if (!name) continue;
    const parsedQty = parseUnitText(r.quantity || r.weight || r.volume || name);
    items.push({
      id: String(r.id || r.sku || `json-${i + 1}`),
      name,
      brand: String(r.brand || r.manufacturer || '').trim(),
      category: String(r.category || r.group || 'Внешний каталог').trim(),
      ingredients: String(r.ingredients || r.composition || r.description || '').trim(),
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
    status: res.status,
    items,
    message: `JSON-каталог доступен. Считано записей: ${items.length}.`,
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
  const delim =
    (sample.match(/;/g) || []).length > (sample.match(/,/g) || []).length ? ';' : ',';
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

async function fetchCsvFeed(url: string): Promise<{
  ok: boolean;
  status: number;
  items: ParsedExternalItem[];
  message: string;
}> {
  let fetchUrl = url.trim();
  const gsheetMatch = fetchUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (gsheetMatch) {
    const gidMatch = fetchUrl.match(/[?#&]gid=(\d+)/);
    fetchUrl = `https://docs.google.com/spreadsheets/d/${gsheetMatch[1]}/export?format=csv&gid=${
      gidMatch ? gidMatch[1] : '0'
    }`;
  }

  const res = await fetchWithTimeout(fetchUrl, 'text/csv,text/plain');
  if (!res.ok) {
    return { ok: false, status: res.status, items: [], message: `HTTP ${res.status}` };
  }
  const text = await res.text();
  const rows = parseCsvLines(text);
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
    status: res.status,
    items,
    message: `CSV-источник подключён. Загружено записей: ${items.length}.`,
  };
}

function extractJsonLdProducts(html: string, pageUrl: string): ParsedExternalItem[] {
  const items: ParsedExternalItem[] = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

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
      items.push({
        id: String(obj.sku || obj.gtin13 || `ld-${items.length + 1}`),
        name: obj.name.trim(),
        brand: brandName.trim(),
        category: String(obj.category || 'Каталог магазина/производителя').trim(),
        ingredients: String(obj.description || '').trim(),
        price: offers ? parseNum(offers.price || offers.lowPrice) : null,
        packageSize: qty.size,
        packageUnit: qty.unit,
        stores: new URL(pageUrl).hostname,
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
    // Fallback to OpenGraph / product meta tags on single product page
    const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const priceMatch = html.match(
      /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i
    );
    const descMatch = html.match(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i
    );
    if (titleMatch?.[1]) {
      const name = titleMatch[1].trim();
      const qty = parseUnitText(name);
      items.push({
        id: `og-${Date.now()}`,
        name,
        brand: new URL(pageUrl).hostname,
        category: 'Страница товара',
        ingredients: descMatch?.[1]?.trim() || '',
        price: priceMatch?.[1] ? parseNum(priceMatch[1]) : null,
        packageSize: qty.size,
        packageUnit: qty.unit,
        stores: new URL(pageUrl).hostname,
        rating: null,
        sourceUrl: pageUrl,
      });
    }
  }

  return items;
}

async function fetchHtmlCatalog(url: string): Promise<{
  ok: boolean;
  status: number;
  items: ParsedExternalItem[];
  message: string;
}> {
  const res = await fetchWithTimeout(url, 'text/html,application/xhtml+xml');
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      items: [],
      message: `Сайт вернул HTTP ${res.status}. Проверьте доступность адреса.`,
    };
  }
  const html = await res.text();
  const items = extractJsonLdProducts(html, url);
  if (items.length === 0) {
    return {
      ok: false,
      status: res.status,
      items: [],
      message:
        'Страница открылась, но не содержит структурированной разметки товаров (JSON-LD Product / OpenGraph).',
    };
  }
  return {
    ok: true,
    status: res.status,
    items,
    message: `Страница прочитана. Извлечено товарных карточек: ${items.length}.`,
  };
}

async function fetchGoogleCustomSearch(
  query: string
): Promise<{ ok: boolean; status: number; items: ParsedExternalItem[]; message: string }> {
  const apiKey = process.env.GOOGLE_SEARCH_API_KEY?.trim();
  const cx = process.env.GOOGLE_SEARCH_CX?.trim();
  if (!apiKey || !cx) {
    return {
      ok: false,
      status: 400,
      items: [],
      message:
        'Для веб-поиска на сервере не настроены ключи GOOGLE_SEARCH_API_KEY и GOOGLE_SEARCH_CX.',
    };
  }

  const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(
    apiKey
  )}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=10&hl=ru`;
  const res = await fetchWithTimeout(url, 'application/json');
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      items: [],
      message: `Google Custom Search API вернул HTTP ${res.status}`,
    };
  }
  const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
  const raw = Array.isArray(data.items) ? data.items : [];
  const items: ParsedExternalItem[] = raw.map((r, idx) => {
    const title = String(r.title || '').trim();
    const snippet = String(r.snippet || '').trim();
    const qty = parseUnitText(`${title} ${snippet}`);
    const priceMatch = snippet.match(/(\d[\d\s]{1,7})\s*(?:₽|руб\.?)/i);
    return {
      id: `gcs-${idx + 1}`,
      name: title,
      brand: String(r.displayLink || '').trim(),
      category: 'Веб-поиск',
      ingredients: snippet,
      price: priceMatch ? parseNum(priceMatch[1]) : null,
      packageSize: qty.size,
      packageUnit: qty.unit,
      stores: String(r.displayLink || '').trim(),
      rating: null,
      sourceUrl: String(r.link || '').trim(),
    };
  });

  return {
    ok: true,
    status: res.status,
    items,
    message: `Google Search API: получено результатов ${items.length}.`,
  };
}

async function runSourceFetch(
  type: ExternalSourceType,
  url: string,
  query: string,
  pageSize = 30
) {
  if (type === 'openfoodfacts') return fetchOpenFoodFacts(url, query, pageSize);
  if (type === 'json_feed') return fetchJsonFeed(url);
  if (type === 'csv_feed') return fetchCsvFeed(url);
  if (type === 'html_catalog') return fetchHtmlCatalog(url);
  if (type === 'search_api') return fetchGoogleCustomSearch(query);
  throw new Error('Неподдерживаемый тип внешнего источника.');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'VkusLab API',
      capabilities: {
        openFoodFacts: true,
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
    const body = req.body as { type?: ExternalSourceType; url?: string; query?: string };
    if (!body?.type) {
      res.status(400).json({ ok: false, message: 'Не указан тип внешнего источника.' });
      return;
    }
    try {
      const result = await runSourceFetch(body.type, body.url || '', body.query || '', 5);
      res.status(result.ok ? 200 : 502).json({
        ok: result.ok,
        status: result.status,
        sampleCount: result.items.length,
        message: result.message,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        status: 0,
        sampleCount: 0,
        message: err instanceof Error ? err.message : 'Ошибка проверки внешнего источника.',
      });
    }
  });

  app.post('/api/external/sync', async (req, res) => {
    const body = req.body as {
      type?: ExternalSourceType;
      url?: string;
      query?: string;
      limit?: number;
    };
    if (!body?.type) {
      res.status(400).json({ ok: false, items: [], message: 'Не указан тип источника.' });
      return;
    }
    try {
      const result = await runSourceFetch(
        body.type,
        body.url || '',
        body.query || '',
        body.limit || 40
      );
      res.status(result.ok ? 200 : 502).json({
        ok: result.ok,
        status: result.status,
        items: result.items,
        fetchedAt: new Date().toISOString(),
        message: result.message,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        status: 0,
        items: [],
        fetchedAt: new Date().toISOString(),
        message: err instanceof Error ? err.message : 'Не удалось получить данные из источника.',
      });
    }
  });

  app.post('/api/external/search', async (req, res) => {
    const body = req.body as {
      queries?: string[];
      sources?: Array<{ id: string; name: string; type: ExternalSourceType; url: string }>;
    };
    const queries = Array.isArray(body?.queries)
      ? body.queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
      : [];
    const sources = Array.isArray(body?.sources) ? body.sources.slice(0, 6) : [];

    if (queries.length === 0 || sources.length === 0) {
      res.json({ ok: true, results: [], logs: [] });
      return;
    }

    const logs: Array<{
      sourceId: string;
      sourceName: string;
      url: string;
      status: 'ok' | 'error';
      message: string;
      foundCount: number;
    }> = [];
    const collected: Array<ParsedExternalItem & { sourceId: string; sourceName: string; sourceType: ExternalSourceType }> = [];

    for (const src of sources) {
      if (src.type === 'openfoodfacts' || src.type === 'search_api') {
        const seenIds = new Set<string>();
        let hadSuccess = false;
        let lastErrorMsg = '';
        let srcCount = 0;

        for (const q of queries) {
          try {
            const r = await runSourceFetch(src.type, src.url, q, 20);
            if (r.ok) {
              hadSuccess = true;
              for (const item of r.items) {
                if (seenIds.has(item.id)) continue;
                seenIds.add(item.id);
                collected.push({
                  ...item,
                  sourceId: src.id,
                  sourceName: src.name,
                  sourceType: src.type,
                });
                srcCount += 1;
              }
            } else {
              lastErrorMsg = r.message;
            }
          } catch (err) {
            lastErrorMsg = err instanceof Error ? err.message : 'Ошибка запроса';
          }
        }

        logs.push({
          sourceId: src.id,
          sourceName: src.name,
          url: src.url,
          status: hadSuccess ? 'ok' : 'error',
          message: hadSuccess
            ? `Проверены запросы (${queries.length}): найдено ${srcCount} позиций.`
            : lastErrorMsg || 'Источник недоступен.',
          foundCount: srcCount,
        });
      } else {
        try {
          const r = await runSourceFetch(src.type, src.url, queries[0], 40);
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
            message: r.message,
            foundCount: r.items.length,
          });
        } catch (err) {
          logs.push({
            sourceId: src.id,
            sourceName: src.name,
            url: src.url,
            status: 'error',
            message: err instanceof Error ? err.message : 'Ошибка подключения',
            foundCount: 0,
          });
        }
      }
    }

    res.json({
      ok: true,
      fetchedAt: new Date().toISOString(),
      results: collected,
      logs,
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
    console.log(`VkusLab server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
