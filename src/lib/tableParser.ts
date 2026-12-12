import * as XLSX from 'xlsx';
import type { AbcTier, LaunchInput, Season, SkuRecord } from '../types/launch';

export interface ParsedSheetTable {
  headers: string[];
  rows: Array<Record<string, unknown>>;
  sheetName: string;
}

export type CanonicalColumnKey =
  | 'id'
  | 'name'
  | 'category'
  | 'group'
  | 'way'
  | 'season'
  | 'date'
  | 'geo'
  | 'stores'
  | 'price'
  | 'revenue'
  | 'r30'
  | 'r60'
  | 'margin'
  | 'rate'
  | 'rating'
  | 'reviews'
  | 'target'
  | 'abc'
  | 'conceptNote';

export type ColumnMapping = Partial<Record<CanonicalColumnKey, string>>;

const COLUMN_ALIASES: Record<CanonicalColumnKey, string[]> = {
  id: ['id', 'sku', 'product_id', 'art', 'артикул', 'код'],
  name: ['name', 'product_name', 'title', 'sku_name', 'название', 'товар', 'новинка', 'наименование'],
  category: ['category', 'cat', 'категория', 'товарная категория'],
  group: ['group', 'product_group', 'группа', 'товарная группа'],
  way: ['way', 'direction', 'путь', 'направление', 'направление / путь'],
  season: ['season', 'establishment_season', 'сезон', 'сезон заведения', 'план сезон'],
  date: ['date', 'establishment_dt', 'first_sale_dt', 'дата', 'дата заведения'],
  geo: ['geo', 'region', 'geography', 'география', 'регион', 'регионы'],
  stores: ['stores', 'store_cnt_90', 'store_cnt', 'точки', 'точек', 'тт', 'охват', 'магазинов'],
  price: ['price', 'shelf_price_90', 'sale_price_90', 'retail_price', 'цена', 'розничная цена'],
  revenue: ['revenue', 'revenue_90', 'выручка', 'выручка 90', 'выручка 90 дн'],
  r30: ['r30', 'revenue_30', 'выручка 30'],
  r60: ['r60', 'revenue_60', 'выручка 60'],
  margin: ['margin', 'margin_amt_90', 'маржа', 'валовая маржа'],
  rate: ['rate', 'margin_rate_90', 'маржинальность', 'доля маржи'],
  rating: ['rating', 'rating_avg_90', 'рейтинг'],
  reviews: ['reviews', 'review_cnt_90', 'отзывы'],
  target: ['target', 'прирост', 'прирост 61-90', 'успех'],
  abc: ['abc', 'abc_tier', 'класс abc'],
  conceptNote: ['concept', 'description', 'описание', 'гипотеза', 'идея', 'уникальность'],
};

export function autoDetectMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalized = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase().replace(/ё/g, 'е') }));

  (Object.keys(COLUMN_ALIASES) as CanonicalColumnKey[]).forEach((key) => {
    const aliases = COLUMN_ALIASES[key];
    const exact = normalized.find((h) => aliases.includes(h.norm));
    if (exact) {
      mapping[key] = exact.raw;
      return;
    }
    const partial = normalized.find((h) => aliases.some((a) => h.norm.includes(a)));
    if (partial) {
      mapping[key] = partial.raw;
    }
  });

  return mapping;
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedSheetTable> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('В файле не найдено ни одного листа.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rows.length === 0) {
    throw new Error('Таблица пуста — проверьте, что в первом листе есть строки с данными.');
  }
  const headers = Object.keys(rows[0]);
  return { headers, rows, sheetName };
}

export function extractGoogleSheetInfo(rawUrl: string): { id: string; gid: string } | null {
  const trimmed = rawUrl.trim();
  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) return null;
  const gidMatch = trimmed.match(/[?#&]gid=(\d+)/);
  return { id: idMatch[1], gid: gidMatch ? gidMatch[1] : '0' };
}

export async function fetchGoogleSheetTable(rawUrl: string): Promise<ParsedSheetTable> {
  const info = extractGoogleSheetInfo(rawUrl);
  if (!info) {
    throw new Error('Некорректная ссылка. Нужна ссылка вида https://docs.google.com/spreadsheets/d/...');
  }

  const urls = [
    `https://docs.google.com/spreadsheets/d/${info.id}/export?format=csv&gid=${info.gid}`,
    `https://docs.google.com/spreadsheets/d/${info.id}/gviz/tq?tqx=out:csv&gid=${info.gid}`,
  ];

  let csvText = '';
  let lastStatus = 0;

  for (const url of urls) {
    try {
      const res = await fetch(url);
      lastStatus = res.status;
      if (res.ok) {
        const text = await res.text();
        if (text && !text.trim().startsWith('<!DOCTYPE html')) {
          csvText = text;
          break;
        }
      }
    } catch {
      // Try next endpoint
    }
  }

  if (!csvText) {
    throw new Error(
      lastStatus === 401 || lastStatus === 403
        ? 'Нет доступа к Google Таблице. Откройте доступ «Все, у кого есть ссылка — Читатель» и повторите.'
        : 'Не удалось загрузить Google Таблицу (проверьте доступ по ссылке или скачайте файл как .xlsx / .csv).'
    );
  }

  const workbook = XLSX.read(csvText, { type: 'string' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rows.length === 0) {
    throw new Error('В выбранной Google Таблице нет строк с данными.');
  }
  const headers = Object.keys(rows[0]);
  return { headers, rows, sheetName: 'Google Sheets' };
}

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val !== 'string') return 0;
  const cleaned = val.replace(/\s+/g, '').replace(/,/g, '.').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeSeason(val: unknown): Season {
  const s = String(val || '').trim().toLowerCase();
  if (s.includes('зим') || s === 'winter') return 'зима';
  if (s.includes('вес') || s === 'spring') return 'весна';
  if (s.includes('осень') || s === 'autumn' || s === 'fall') return 'осень';
  return 'лето';
}

export function buildHistoricalRecordsFromTable(
  rawRows: Array<Record<string, unknown>>,
  mapping: ColumnMapping
): SkuRecord[] {
  const parsed: SkuRecord[] = rawRows
    .map((row, idx) => {
      const name = String(mapping.name ? row[mapping.name] : '') || `Позиция #${idx + 1}`;
      const category = String(mapping.category ? row[mapping.category] : '').trim() || 'Прочее';
      const group = String(mapping.group ? row[mapping.group] : '').trim() || category;
      const way = String(mapping.way ? row[mapping.way] : '').trim() || 'Общее направление';
      const revenue = mapping.revenue ? toNumber(row[mapping.revenue]) : 0;
      const r30 = mapping.r30 ? toNumber(row[mapping.r30]) : revenue * 0.35;
      const r60 = mapping.r60 ? toNumber(row[mapping.r60]) : revenue * 0.7;
      const margin = mapping.margin ? toNumber(row[mapping.margin]) : revenue * 0.42;
      const rateRaw = mapping.rate ? toNumber(row[mapping.rate]) : revenue > 0 ? margin / revenue : 0;
      const rate = rateRaw > 1.5 ? rateRaw / 100 : rateRaw;
      const stores = Math.max(1, Math.round(mapping.stores ? toNumber(row[mapping.stores]) : 100));
      const price = Math.max(0, mapping.price ? toNumber(row[mapping.price]) : 150);
      const ratingRaw = mapping.rating ? toNumber(row[mapping.rating]) : 0;
      const reviews = Math.max(0, Math.round(mapping.reviews ? toNumber(row[mapping.reviews]) : 0));

      let target: 0 | 1 = revenue - r60 > 0.01 ? 1 : 0;
      if (mapping.target) {
        const rawT = String(row[mapping.target]).trim().toLowerCase();
        if (rawT === '1' || rawT === 'да' || rawT === 'есть' || rawT === 'true') target = 1;
        else if (rawT === '0' || rawT === 'нет' || rawT === 'false') target = 0;
      }

      const rawAbc = mapping.abc ? String(row[mapping.abc]).trim().toUpperCase() : '';
      const abc: AbcTier = rawAbc === 'A' || rawAbc === 'B' || rawAbc === 'C' ? rawAbc : 'C';

      return {
        id: Math.round(mapping.id ? toNumber(row[mapping.id]) : 900000 + idx) || 900000 + idx,
        name: name.trim(),
        category,
        group,
        way,
        season: normalizeSeason(mapping.season ? row[mapping.season] : 'лето'),
        month: 1,
        date: String(mapping.date ? row[mapping.date] : '').trim() || '2026-06-01',
        revenue,
        margin,
        rate,
        stores,
        price,
        rating: ratingRaw > 0 ? ratingRaw : null,
        ratings: reviews * 8,
        reviews,
        target,
        abc,
        r30,
        r60,
      };
    })
    .filter((r) => r.name.length > 0);

  // Recompute ABC pareto if column wasn't mapped
  if (!mapping.abc && parsed.length > 0) {
    const totalRev = parsed.reduce((s, r) => s + Math.max(0, r.revenue), 0);
    if (totalRev > 0) {
      const sortedIdx = parsed
        .map((r, i) => ({ i, rev: Math.max(0, r.revenue) }))
        .sort((a, b) => b.rev - a.rev);
      let cum = 0;
      for (const item of sortedIdx) {
        cum += item.rev;
        const share = cum / totalRev;
        parsed[item.i].abc = share <= 0.8 ? 'A' : share <= 0.95 ? 'B' : 'C';
      }
    }
  }

  return parsed;
}

export function buildNewProductIdeasFromTable(
  rawRows: Array<Record<string, unknown>>,
  mapping: ColumnMapping,
  existingCategories: string[]
): LaunchInput[] {
  return rawRows.map((row, idx) => {
    const name = String(mapping.name ? row[mapping.name] : '').trim() || `Придуманная новинка #${idx + 1}`;
    const cat = String(mapping.category ? row[mapping.category] : '').trim();
    const grp = String(mapping.group ? row[mapping.group] : '').trim();
    const way = String(mapping.way ? row[mapping.way] : '').trim();
    const knownCat = existingCategories.includes(cat);

    return {
      mode: knownCat ? 'existing' : 'novel',
      name,
      conceptNote: String(mapping.conceptNote ? row[mapping.conceptNote] : '').trim(),
      category: knownCat ? cat : '',
      group: knownCat ? grp : '',
      way: knownCat ? way : '',
      customCategoryName: knownCat ? '' : cat || 'Новая ниша',
      referenceCategory: knownCat ? cat : existingCategories[0] || '',
      season: normalizeSeason(mapping.season ? row[mapping.season] : 'лето'),
      geo: String(mapping.geo ? row[mapping.geo] : '').trim() || 'Москва и МО',
      stores: Math.max(1, Math.round(mapping.stores ? toNumber(row[mapping.stores]) : 120)) || 120,
      price: Math.max(0, mapping.price ? toNumber(row[mapping.price]) : 199) || 199,
      targetMarginRate: 45,
    };
  });
}

export function downloadNewProductsTemplate() {
  const sampleRows = [
    {
      name: 'Комбуча с облепихой и имбирём без сахара, 330 мл',
      concept: 'Функциональный ферментированный напиток на натуральном соке',
      category: 'Напитки',
      group: 'Лимонады в стекле, пэт',
      way: 'Путь Напитки',
      season: 'лето',
      geo: 'Москва и МО',
      stores: 200,
      price: 165,
    },
    {
      name: 'Творожный крем-мусс с фисташкой и матчей, 130 г',
      concept: 'Высокобелковый десерт без добавленного сахара',
      category: 'Молочная Продукция',
      group: 'Творог мягкий',
      way: 'Путь Молочный',
      season: 'весна',
      geo: 'Москва, СПб',
      stores: 450,
      price: 118,
    },
    {
      name: 'Умные патчи с электролитами для спорта, 10 шт',
      concept: 'Принципиально новая категория функциональных пластырей',
      category: 'Спортивное питание и функционал (новая ниша)',
      group: '',
      way: '',
      season: 'лето',
      geo: 'Флагманские ТТ Москвы',
      stores: 80,
      price: 390,
    },
  ];
  const sheet = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Новые_продукты');
  XLSX.writeFile(wb, 'shablon_novye_produkty_predskazatel.xlsx');
}
