import * as XLSX from 'xlsx';
import { normalizeMeasureUnit, parseQuantityAndUnit } from './units';
import type {
  AbcTier,
  ColumnSchemaInfo,
  DatasetFunnelStats,
  InferredColumnType,
  Season,
  SkuRecord,
} from '../types/launch';

export type CanonicalColumnKey =
  | 'id'
  | 'name'
  | 'category'
  | 'group'
  | 'way'
  | 'price'
  | 'costPrice'
  | 'revenue'
  | 'r30'
  | 'r60'
  | 'quantity'
  | 'q30'
  | 'q60'
  | 'marginAmt'
  | 'marginRate'
  | 'stores'
  | 'rating'
  | 'reviews'
  | 'season'
  | 'date'
  | 'firstSaleDate'
  | 'window90Closed'
  | 'abc'
  | 'target'
  | 'packageSize'
  | 'packageUnit'
  | 'ingredients'
  | 'description';

export type ColumnMapping = Partial<Record<CanonicalColumnKey, string>>;
export type MappingConfidence = Partial<Record<CanonicalColumnKey, 'high' | 'medium' | 'low'>>;

export interface SheetQualityAudit {
  headerRowIndex: number;
  rowCount: number;
  colCount: number;
  recognizedFieldsCount: number;
  unrecognizedFields: string[];
  lowConfidenceFields: Array<{ key: CanonicalColumnKey; column: string; reason: string }>;
  emptyCellsCount: number;
  duplicateCount: number;
  duplicateRuleLabel: string;
  formatErrorsCount: number;
}

export interface ParsedSheetTable {
  sheetName: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
  schema: ColumnSchemaInfo[];
  detectedMapping: ColumnMapping;
  confidence: MappingConfidence;
  audit: SheetQualityAudit;
}

export interface ParsedWorkbookEntry {
  id: string;
  fileName: string;
  fileSize: number;
  sourceType: 'file' | 'gsheet';
  sheets: ParsedSheetTable[];
  selectedSheetName: string;
}

export const SCHEMA_FIELD_META: Array<{
  key: CanonicalColumnKey;
  label: string;
  expectedType: 'text' | 'number' | 'date' | 'boolean';
  requiredForHistory?: boolean;
}> = [
  { key: 'name', label: 'Название товара (product_name)', expectedType: 'text', requiredForHistory: true },
  { key: 'category', label: 'Категория (category)', expectedType: 'text', requiredForHistory: true },
  { key: 'group', label: 'Товарная группа (group)', expectedType: 'text' },
  { key: 'way', label: 'Направление / путь (way)', expectedType: 'text' },
  { key: 'id', label: 'ID / Артикул SKU (id)', expectedType: 'number' },
  { key: 'price', label: 'Цена продажи / розничная (price)', expectedType: 'number' },
  { key: 'costPrice', label: 'Себестоимость (cost_price)', expectedType: 'number' },
  { key: 'revenue', label: 'Выручка 90 дн. / общая (revenue)', expectedType: 'number' },
  { key: 'r30', label: 'Выручка 30 дн. (revenue_30)', expectedType: 'number' },
  { key: 'r60', label: 'Выручка 60 дн. (revenue_60)', expectedType: 'number' },
  { key: 'quantity', label: 'Количество продаж (quantity)', expectedType: 'number' },
  { key: 'q30', label: 'Количество 30 дн. (quantity_30)', expectedType: 'number' },
  { key: 'q60', label: 'Количество 60 дн. (quantity_60)', expectedType: 'number' },
  { key: 'marginAmt', label: 'Валовая маржа, ₽ (margin_amt)', expectedType: 'number' },
  { key: 'marginRate', label: 'Маржинальность, % (margin_rate)', expectedType: 'number' },
  { key: 'stores', label: 'Магазины / ТТ (store_count)', expectedType: 'number' },
  { key: 'rating', label: 'Рейтинг покупателей (rating)', expectedType: 'number' },
  { key: 'reviews', label: 'Количество отзывов (reviews)', expectedType: 'number' },
  { key: 'season', label: 'Сезон запуска (season)', expectedType: 'text' },
  { key: 'date', label: 'Дата заведения / периода (date)', expectedType: 'date' },
  { key: 'firstSaleDate', label: 'Дата первой продажи (first_sale_dt)', expectedType: 'date' },
  { key: 'window90Closed', label: 'Окно 90 дн. закрыто', expectedType: 'boolean' },
  { key: 'abc', label: 'Класс ABC', expectedType: 'text' },
  { key: 'target', label: 'Успех / прирост 61–90 (0/1)', expectedType: 'boolean' },
  { key: 'packageSize', label: 'Вес / объём упаковки', expectedType: 'number' },
  { key: 'packageUnit', label: 'Единица измерения (г/мл/шт/кг/л)', expectedType: 'text' },
  { key: 'ingredients', label: 'Состав / ингредиенты', expectedType: 'text' },
  { key: 'description', label: 'Описание / концепция', expectedType: 'text' },
];

const COLUMN_SYNONYMS: Record<CanonicalColumnKey, string[]> = {
  id: ['id', 'sku', 'sku_id', 'product_id', 'article', 'art', 'артикул', 'код товара', 'код'],
  name: [
    'product_name',
    'sku_name',
    'name',
    'title',
    'item_name',
    'название товара',
    'товар',
    'наименование',
    'название',
    'новинка',
    'продукт',
  ],
  category: ['sku_category_name', 'category', 'cat', 'категория', 'категория товара', 'товарная категория', 'группа товаров'],
  group: ['sku_group_name', 'product_group', 'group', 'subgroup', 'товарная группа', 'группа', 'подкатегория'],
  way: ['sku_way', 'way', 'direction', 'path', 'путь', 'направление', 'направление / путь'],
  price: [
    'price',
    'sale_price_90',
    'sale_price',
    'shelf_price_90',
    'shelf_price',
    'retail_price',
    'цена',
    'розничная цена',
    'цена продажи',
    'цена полки',
  ],
  costPrice: ['cost_price', 'cost', 'себестоимость', 'закупочная цена', 'себестоимость единицы'],
  revenue: [
    'revenue',
    'revenue_90',
    'total_revenue',
    'sales_rub',
    'выручка',
    'выручка 90',
    'выручка 90 дн',
    'продажи в рублях',
    'оборот',
  ],
  r30: ['revenue_30', 'r30', 'rev_30', 'выручка 30', 'выручка за 30'],
  r60: ['revenue_60', 'r60', 'rev_60', 'выручка 60', 'выручка за 60'],
  quantity: [
    'quantity',
    'quantity_90',
    'qty',
    'sales_qty',
    'units',
    'количество',
    'количество продаж',
    'продажи в штуках',
    'штуки',
  ],
  q30: ['quantity_30', 'q30', 'qty_30', 'количество 30'],
  q60: ['quantity_60', 'q60', 'qty_60', 'количество 60'],
  marginAmt: ['margin_amt_90', 'margin_amt', 'gross_margin', 'margin_rub', 'маржа', 'валовая маржа', 'прибыль'],
  marginRate: ['margin_rate_90', 'margin_rate', 'margin_pct', 'маржинальность', 'доля маржи', 'рентабельность'],
  stores: [
    'store_count',
    'store_cnt_90',
    'store_cnt',
    'stores',
    'shops',
    'магазины',
    'количество торговых точек',
    'торговых точек',
    'точек',
    'охват',
  ],
  rating: ['rating_avg_90', 'rating_avg', 'rating', 'score', 'рейтинг', 'оценка'],
  reviews: ['review_cnt_90', 'review_cnt', 'reviews', 'отзывы', 'количество отзывов'],
  season: ['season', 'establishment_season', 'сезон', 'сезон запуска', 'сезон заведения'],
  date: ['date', 'establishment_dt', 'period', 'launch_date', 'дата', 'дата заведения', 'период'],
  firstSaleDate: ['first_sale_dt', 'first_sale_date', 'первая продажа', 'дата первой продажи'],
  window90Closed: ['window_90_closed', 'closed_90', 'окно 90', 'окно 90 закрыто'],
  abc: ['abc', 'abc_tier', 'abc_class', 'класс abc'],
  target: ['target', 'success', 'прирост', 'прирост 61-90', 'успешный запуск', 'статус'],
  packageSize: ['weight', 'volume', 'net_weight', 'pack_size', 'package_size', 'вес', 'масса', 'объем', 'объём', 'фасовка', 'граммовка'],
  packageUnit: ['unit', 'measure_unit', 'uom', 'единица', 'единица измерения', 'ед изм', 'ед'],
  ingredients: ['ingredients', 'composition', 'состав', 'ингредиенты'],
  description: ['description', 'concept', 'notes', 'описание', 'уникальность', 'комментарий'],
};

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[()[\]{}.,:;₽%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isDateLikeValue(val: unknown): boolean {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return true;
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s) return false;
  return /^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{2}\.\d{2}\.\d{4}/.test(s) || /^\d{4}\/\d{2}\/\d{2}/.test(s);
}

function isBooleanLikeValue(val: unknown): boolean {
  if (typeof val === 'boolean') return true;
  if (typeof val !== 'string') return false;
  const s = val.trim().toLowerCase();
  return ['true', 'false', 'да', 'нет', 'yes', 'no', 'истина', 'ложь'].includes(s);
}

function isNumericLikeValue(val: unknown): boolean {
  if (typeof val === 'number') return Number.isFinite(val);
  if (typeof val !== 'string') return false;
  const s = val.trim().replace(/\s+/g, '').replace(/,/g, '.').replace(/₽|%|руб\.?/gi, '');
  if (!s || /^[-.]+$/.test(s)) return false;
  return /^-?\d+(\.\d+)?$/.test(s);
}

export function inferColumnSchemas(
  headers: string[],
  rows: Array<Record<string, unknown>>
): ColumnSchemaInfo[] {
  const totalCount = rows.length;
  return headers.map((name) => {
    const nonEmpty: unknown[] = [];
    for (const r of rows) {
      const v = r[name];
      if (v !== '' && v !== null && v !== undefined) {
        nonEmpty.push(v);
      }
    }

    let type: InferredColumnType = 'empty';
    if (nonEmpty.length > 0) {
      const sampleSlice = nonEmpty.slice(0, 80);
      const numHits = sampleSlice.filter(isNumericLikeValue).length;
      const dateHits = sampleSlice.filter(isDateLikeValue).length;
      const boolHits = sampleSlice.filter(isBooleanLikeValue).length;

      if (boolHits / sampleSlice.length >= 0.75) type = 'boolean';
      else if (dateHits / sampleSlice.length >= 0.75) type = 'date';
      else if (numHits / sampleSlice.length >= 0.75) type = 'number';
      else type = 'string';
    }

    const samples = nonEmpty
      .slice(0, 3)
      .map((v) => String(v).trim())
      .filter(Boolean);

    return {
      name,
      type,
      nonEmptyCount: nonEmpty.length,
      emptyCount: totalCount - nonEmpty.length,
      totalCount,
      samples,
    };
  });
}

export function detectMappingWithConfidence(
  headers: string[],
  schema: ColumnSchemaInfo[]
): { mapping: ColumnMapping; confidence: MappingConfidence } {
  const mapping: ColumnMapping = {};
  const confidence: MappingConfidence = {};
  const usedHeaders = new Set<string>();
  const schemaMap = new Map(schema.map((s) => [s.name, s]));
  const normalizedHeaders = headers.map((raw) => ({ raw, norm: normalizeHeader(raw) }));

  const assignIfValid = (
    field: (typeof SCHEMA_FIELD_META)[number],
    candidateRaw: string,
    baseConfidence: 'high' | 'medium'
  ) => {
    let conf: 'high' | 'medium' | 'low' = baseConfidence;
    const colInfo = schemaMap.get(candidateRaw);
    if (colInfo && colInfo.type !== 'empty') {
      if (field.expectedType === 'number' && colInfo.type === 'string') {
        conf = 'low';
      }
      if (field.expectedType === 'text' && colInfo.type === 'number' && field.key === 'name') {
        conf = 'low';
      }
    }
    mapping[field.key] = candidateRaw;
    confidence[field.key] = conf;
    usedHeaders.add(candidateRaw);
  };

  // Pass 1: Exact synonym matches across all fields first
  for (const field of SCHEMA_FIELD_META) {
    const synonyms = COLUMN_SYNONYMS[field.key].map(normalizeHeader);
    const candidate = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && synonyms.includes(h.norm)
    );
    if (candidate) {
      assignIfValid(field, candidate.raw, 'high');
    }
  }

  // Pass 2: Partial matches only for still-unmapped fields
  for (const field of SCHEMA_FIELD_META) {
    if (mapping[field.key]) continue;
    const synonyms = COLUMN_SYNONYMS[field.key].map(normalizeHeader);
    const candidate = normalizedHeaders.find(
      (h) =>
        !usedHeaders.has(h.raw) &&
        synonyms.some((syn) => syn.length >= 3 && (h.norm.includes(syn) || syn.includes(h.norm)))
    );
    if (candidate) {
      assignIfValid(field, candidate.raw, 'medium');
    }
  }

  return { mapping, confidence };
}

export function computeSheetAudit(
  headerRowIndex: number,
  headers: string[],
  rows: Array<Record<string, unknown>>,
  schema: ColumnSchemaInfo[],
  mapping: ColumnMapping,
  confidence: MappingConfidence
): SheetQualityAudit {
  const mappedHeaders = new Set(Object.values(mapping).filter((v): v is string => Boolean(v)));
  const unrecognizedFields = headers.filter((h) => !mappedHeaders.has(h));
  const emptyCellsCount = schema.reduce((sum, col) => sum + col.emptyCount, 0);

  const lowConfidenceFields: SheetQualityAudit['lowConfidenceFields'] = [];
  for (const meta of SCHEMA_FIELD_META) {
    const col = mapping[meta.key];
    const conf = confidence[meta.key];
    if (col && conf === 'low') {
      lowConfidenceFields.push({
        key: meta.key,
        column: col,
        reason: `Тип содержимого не полностью совпадает с ожидаемым (${meta.expectedType})`,
      });
    }
  }

  // Format error count: non-numeric cells in numeric-mapped columns
  let formatErrorsCount = 0;
  for (const meta of SCHEMA_FIELD_META) {
    if (meta.expectedType !== 'number') continue;
    const col = mapping[meta.key];
    if (!col) continue;
    for (const r of rows) {
      const v = r[col];
      if (v !== '' && v !== null && v !== undefined && !isNumericLikeValue(v)) {
        formatErrorsCount += 1;
      }
    }
  }

  // Duplicate check using id if mapped, else name+date
  const seen = new Set<string>();
  let duplicateCount = 0;
  const useId = Boolean(mapping.id);
  const duplicateRuleLabel = useId
    ? `по полю ID («${mapping.id}»)`
    : mapping.name
    ? `по названию («${mapping.name}») и дате`
    : 'по содержимому строки';

  for (const r of rows) {
    const key = useId
      ? String(r[mapping.id!] ?? '').trim()
      : `${String(mapping.name ? r[mapping.name] : '').trim().toLowerCase()}|${String(
          mapping.date ? r[mapping.date] : ''
        ).trim()}`;
    if (!key) continue;
    if (seen.has(key)) duplicateCount += 1;
    else seen.add(key);
  }

  return {
    headerRowIndex,
    rowCount: rows.length,
    colCount: headers.length,
    recognizedFieldsCount: mappedHeaders.size,
    unrecognizedFields,
    lowConfidenceFields,
    emptyCellsCount,
    duplicateCount,
    duplicateRuleLabel,
    formatErrorsCount,
  };
}

function matrixToObjects(matrix: unknown[][]): {
  headerRowIndex: number;
  headers: string[];
  rows: Array<Record<string, unknown>>;
} {
  if (matrix.length === 0) {
    return { headerRowIndex: 0, headers: [], rows: [] };
  }

  // Detect header row among first 10 rows: pick row with max non-empty string cells followed by data
  let bestRowIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(10, matrix.length);
  for (let i = 0; i < scanLimit; i += 1) {
    const row = matrix[i] || [];
    const nonEmpty = row.filter((c) => String(c ?? '').trim().length > 0);
    const stringCells = nonEmpty.filter((c) => typeof c === 'string' && !isNumericLikeValue(c));
    const score = stringCells.length * 2 + nonEmpty.length;
    if (score > bestScore && nonEmpty.length >= 2) {
      bestScore = score;
      bestRowIdx = i;
    }
  }

  const rawHeaders = (matrix[bestRowIdx] || []).map((cell, idx) => {
    const text = String(cell ?? '').trim();
    return text || `Колонка_${idx + 1}`;
  });

  // Deduplicate header names if spreadsheet has repeated column headers
  const headerCounts = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const cnt = (headerCounts.get(h) || 0) + 1;
    headerCounts.set(h, cnt);
    return cnt === 1 ? h : `${h} (${cnt})`;
  });

  const rows: Array<Record<string, unknown>> = [];
  for (let r = bestRowIdx + 1; r < matrix.length; r += 1) {
    const rowArr = matrix[r] || [];
    const hasContent = rowArr.some((c) => String(c ?? '').trim().length > 0);
    if (!hasContent) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = rowArr[cIdx] ?? '';
    });
    rows.push(obj);
  }

  return { headerRowIndex: bestRowIdx, headers, rows };
}

function buildParsedSheets(workbook: XLSX.WorkBook): ParsedSheetTable[] {
  const sheets: ParsedSheetTable[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    const { headerRowIndex, headers, rows } = matrixToObjects(matrix);
    if (rows.length === 0 || headers.length === 0) continue;

    const schema = inferColumnSchemas(headers, rows);
    const { mapping, confidence } = detectMappingWithConfidence(headers, schema);
    const audit = computeSheetAudit(headerRowIndex, headers, rows, schema, mapping, confidence);

    sheets.push({
      sheetName,
      headers,
      rows,
      schema,
      detectedMapping: mapping,
      confidence,
      audit,
    });
  }
  return sheets;
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1251').decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8.replace(/^\uFEFF/, '');
}

function readSpreadsheetBuffer(fileName: string, buffer: ArrayBuffer): XLSX.WorkBook {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = decodeTextBuffer(buffer);
    const sampleLines = text.split(/\r?\n/).slice(0, 5).join('\n');
    const semiCount = (sampleLines.match(/;/g) || []).length;
    const tabCount = (sampleLines.match(/\t/g) || []).length;
    const commaCount = (sampleLines.match(/,/g) || []).length;
    const fs = tabCount >= semiCount && tabCount > commaCount ? '\t' : semiCount >= commaCount ? ';' : ',';
    return XLSX.read(text, { type: 'string', cellDates: true, FS: fs });
  }
  return XLSX.read(buffer, { type: 'array', cellDates: true });
}

export async function parseMultipleSpreadsheetFiles(files: File[]): Promise<ParsedWorkbookEntry[]> {
  const entries: ParsedWorkbookEntry[] = [];
  for (const file of files) {
    const buffer = await file.arrayBuffer();
    const workbook = readSpreadsheetBuffer(file.name, buffer);
    const sheets = buildParsedSheets(workbook);
    if (sheets.length === 0) {
      throw new Error(`Файл «${file.name}» не содержит заполненных листов или строк с данными.`);
    }
    entries.push({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: file.name,
      fileSize: file.size,
      sourceType: 'file',
      sheets,
      selectedSheetName: sheets[0].sheetName,
    });
  }
  return entries;
}

export function extractGoogleSheetInfo(rawUrl: string): { id: string; gid: string; cleanUrl: string } | null {
  const cleanUrl = rawUrl.trim().replace(/\s+/g, '');
  const idMatch = cleanUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) return null;
  const gidMatch = cleanUrl.match(/[?#&]gid=(\d+)/);
  return { id: idMatch[1], gid: gidMatch ? gidMatch[1] : '0', cleanUrl };
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function fetchGoogleSheetDirectCors(
  info: { id: string; gid: string; cleanUrl: string },
  displayName?: string
): Promise<ParsedWorkbookEntry> {
  const accessDeniedMsg =
    'Нет доступа к Google Таблице: таблица закрыта. Предоставьте доступ по ссылке («Все, у кого есть ссылка — Читатель») или настройте авторизацию Google.';

  const xlsxUrl = `https://docs.google.com/spreadsheets/d/${info.id}/export?format=xlsx`;
  let lastHttpStatus = 0;

  try {
    const xlsxRes = await fetch(xlsxUrl, { method: 'GET', redirect: 'follow' });
    lastHttpStatus = xlsxRes.status;

    if (
      xlsxRes.status === 401 ||
      xlsxRes.status === 403 ||
      (xlsxRes.url && xlsxRes.url.includes('accounts.google.com'))
    ) {
      throw new Error(accessDeniedMsg);
    }
    if (xlsxRes.status === 404) {
      throw new Error('Google Таблица не найдена (HTTP 404). Проверьте корректность ссылки.');
    }

    const buf = new Uint8Array(await xlsxRes.arrayBuffer());
    const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;

    if (xlsxRes.ok && isZip) {
      const workbook = XLSX.read(buf, { type: 'array', cellDates: true });
      const sheets = buildParsedSheets(workbook);
      if (sheets.length === 0) {
        throw new Error('В выбранной Google Таблице нет листов с заполненными строками.');
      }
      return {
        id: `gsheet-${info.id}-${Date.now()}`,
        fileName: displayName?.trim() || `Google Таблица (${info.id.slice(0, 8)}…)`,
        fileSize: buf.byteLength,
        sourceType: 'gsheet',
        sheets,
        selectedSheetName: sheets[0].sheetName,
      };
    }

    const ct = (xlsxRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      const textHead = new TextDecoder('utf-8').decode(buf.slice(0, 1024)).toLowerCase();
      if (
        textHead.includes('servicelogin') ||
        textHead.includes('accounts.google.com') ||
        textHead.includes('request access') ||
        textHead.includes('запросить доступ')
      ) {
        throw new Error(accessDeniedMsg);
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Нет доступа') ||
        err.message.includes('не найдена') ||
        err.message.includes('нет листов'))
    ) {
      throw err;
    }
  }

  const csvUrls = [
    `https://docs.google.com/spreadsheets/d/${info.id}/gviz/tq?tqx=out:csv&gid=${info.gid}`,
    `https://docs.google.com/spreadsheets/d/${info.id}/export?format=csv&gid=${info.gid}`,
  ];

  for (const csvUrl of csvUrls) {
    try {
      const csvRes = await fetch(csvUrl, { method: 'GET', redirect: 'follow' });
      lastHttpStatus = csvRes.status;
      if (
        csvRes.status === 401 ||
        csvRes.status === 403 ||
        (csvRes.url && csvRes.url.includes('accounts.google.com'))
      ) {
        throw new Error(accessDeniedMsg);
      }
      if (csvRes.ok) {
        const text = await csvRes.text();
        const trimmed = text.trim();
        const lower = trimmed.toLowerCase();
        if (
          trimmed &&
          !lower.startsWith('<!doctype') &&
          !lower.startsWith('<html') &&
          !lower.includes('servicelogin')
        ) {
          const workbook = XLSX.read(text, { type: 'string', cellDates: true });
          const sheets = buildParsedSheets(workbook);
          if (sheets.length === 0) {
            throw new Error('В выбранной Google Таблице нет заполненных строк.');
          }
          return {
            id: `gsheet-${info.id}-${Date.now()}`,
            fileName: displayName?.trim() || `Google Таблица (${info.id.slice(0, 8)}…)`,
            fileSize: text.length,
            sourceType: 'gsheet',
            sheets,
            selectedSheetName: sheets[0].sheetName,
          };
        }
        if (lower.includes('servicelogin') || lower.includes('accounts.google.com')) {
          throw new Error(accessDeniedMsg);
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('Нет доступа') || err.message.includes('нет заполненных'))
      ) {
        throw err;
      }
    }
  }

  if (lastHttpStatus === 401 || lastHttpStatus === 403 || lastHttpStatus === 0) {
    throw new Error(accessDeniedMsg);
  }
  throw new Error(
    `Не удалось загрузить Google Таблицу (HTTP ${lastHttpStatus}). Проверьте доступ по ссылке («Все, у кого есть ссылка — Читатель») или настройте авторизацию Google.`
  );
}

export async function fetchGoogleSheetEntry(
  rawUrl: string,
  displayName?: string
): Promise<ParsedWorkbookEntry> {
  const info = extractGoogleSheetInfo(rawUrl);
  if (!info) {
    throw new Error('Некорректная ссылка. Нужна ссылка вида https://docs.google.com/spreadsheets/d/...');
  }

  let res: Response | null = null;
  let shouldFallbackToDirectCors = false;
  let rawText = '';

  try {
    res = await fetch('/api/google-sheets/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: info.cleanUrl }),
    });

    rawText = await res.text();
    const trimmed = rawText.trim();
    const isHtml =
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<html');

    if (
      res.status === 404 ||
      res.status === 405 ||
      res.status === 501 ||
      (!trimmed && res.status >= 400) ||
      isHtml
    ) {
      shouldFallbackToDirectCors = true;
    }
  } catch {
    shouldFallbackToDirectCors = true;
  }

  if (shouldFallbackToDirectCors || !res) {
    return fetchGoogleSheetDirectCors(info, displayName);
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return fetchGoogleSheetDirectCors(info, displayName);
  }

  let payload: {
    ok?: boolean;
    statusCode?: string;
    format?: 'xlsx' | 'csv';
    byteLength?: number;
    base64Content?: string;
    textContent?: string;
    message?: string;
  };
  try {
    payload = JSON.parse(trimmed) as typeof payload;
  } catch {
    return fetchGoogleSheetDirectCors(info, displayName);
  }

  if (!payload.ok) {
    throw new Error(
      payload.message ||
        'Нет доступа к Google Таблице: таблица закрыта. Необходимо предоставить доступ по ссылке или настроить авторизацию Google.'
    );
  }

  let workbook: XLSX.WorkBook;
  if (payload.format === 'xlsx' && payload.base64Content) {
    const bytes = decodeBase64ToUint8Array(payload.base64Content);
    workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  } else if (payload.textContent) {
    workbook = XLSX.read(payload.textContent, { type: 'string', cellDates: true });
  } else {
    throw new Error('Google Таблица не вернула содержимого.');
  }

  const sheets = buildParsedSheets(workbook);
  if (sheets.length === 0) {
    throw new Error('В выбранной Google Таблице нет листов с заполненными строками.');
  }

  return {
    id: `gsheet-${info.id}-${Date.now()}`,
    fileName: displayName?.trim() || `Google Таблица (${info.id.slice(0, 8)}…)`,
    fileSize: payload.byteLength || payload.textContent?.length || 0,
    sourceType: 'gsheet',
    sheets,
    selectedSheetName: sheets[0].sheetName,
  };
}

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val !== 'string') return 0;
  const cleaned = val.replace(/\s+/g, '').replace(/,/g, '.').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function toDateString(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val ?? '').trim();
  if (!s) return '';
  const ruMatch = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (ruMatch) return `${ruMatch[3]}-${ruMatch[2]}-${ruMatch[1]}`;
  return s.slice(0, 10);
}

function toBooleanFlag(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'да' || s === 'yes' || s === 'истина';
  }
  return false;
}

function normalizeSeason(val: unknown): Season {
  const s = String(val || '').trim().toLowerCase();
  if (s.includes('зим') || s === 'winter') return 'зима';
  if (s.includes('вес') || s === 'spring') return 'весна';
  if (s.includes('осень') || s === 'autumn' || s === 'fall') return 'осень';
  return 'лето';
}

export function normalizeSheetToRecords(
  rawRows: Array<Record<string, unknown>>,
  mapping: ColumnMapping,
  sourceLabel = 'Загруженная таблица'
): { records: SkuRecord[]; funnel: DatasetFunnelStats } {
  let startedSales = 0;
  const records: SkuRecord[] = [];
  const seenKeys = new Set<string>();

  rawRows.forEach((row, idx) => {
    const rawName = mapping.name ? row[mapping.name] : Object.values(row)[0];
    const name = String(rawName ?? '').trim();
    if (!name) return;

    const category = String(mapping.category ? row[mapping.category] : '').trim() || 'Без категории';
    const group = String(mapping.group ? row[mapping.group] : '').trim() || category;
    const way = String(mapping.way ? row[mapping.way] : '').trim() || 'Не указано';

    const price = Math.max(0, mapping.price ? toNumber(row[mapping.price]) : 0);
    const costRaw = mapping.costPrice ? toNumber(row[mapping.costPrice]) : 0;

    let revenue = Math.max(0, mapping.revenue ? toNumber(row[mapping.revenue]) : 0);
    let quantity = mapping.quantity ? Math.max(0, Math.round(toNumber(row[mapping.quantity]))) : 0;

    if (revenue === 0 && quantity > 0 && price > 0) {
      revenue = quantity * price;
    }
    if (quantity === 0 && revenue > 0 && price > 0) {
      quantity = Math.round(revenue / price);
    }

    const r30 = Math.max(0, mapping.r30 ? toNumber(row[mapping.r30]) : revenue > 0 ? revenue * 0.34 : 0);
    const r60 = Math.max(0, mapping.r60 ? toNumber(row[mapping.r60]) : revenue > 0 ? revenue * 0.68 : 0);
    const q30 = mapping.q30 ? Math.max(0, Math.round(toNumber(row[mapping.q30]))) : Math.round(quantity * 0.34);
    const q60 = mapping.q60 ? Math.max(0, Math.round(toNumber(row[mapping.q60]))) : Math.round(quantity * 0.68);

    const hasFirstSale = mapping.firstSaleDate
      ? String(row[mapping.firstSaleDate] ?? '').trim().length > 0
      : revenue > 0 || quantity > 0 || r30 > 0;
    if (hasFirstSale) startedSales += 1;

    const window90Closed = mapping.window90Closed ? toBooleanFlag(row[mapping.window90Closed]) : true;
    if (mapping.window90Closed && !window90Closed) return;

    let margin = mapping.marginAmt ? toNumber(row[mapping.marginAmt]) : 0;
    let rate = mapping.marginRate ? toNumber(row[mapping.marginRate]) : 0;
    if (rate > 1.5 || (mapping.marginRate && Math.abs(rate) > 1)) {
      rate /= 100;
    }

    if (!mapping.marginAmt && mapping.marginRate && revenue > 0) {
      margin = revenue * rate;
    } else if (!mapping.marginRate && mapping.marginAmt && revenue > 0) {
      rate = margin / revenue;
    } else if (!mapping.marginAmt && !mapping.marginRate && price > 0 && costRaw > 0) {
      rate = (price - costRaw) / price;
      margin = revenue * rate;
    }

    const costPrice =
      costRaw > 0 ? costRaw : price > 0 && rate !== 0 ? Math.max(0, price * (1 - rate)) : null;

    const stores = Math.max(1, Math.round(mapping.stores ? toNumber(row[mapping.stores]) : 1));
    const ratingVal = mapping.rating ? toNumber(row[mapping.rating]) : 0;
    const reviews = Math.max(0, Math.round(mapping.reviews ? toNumber(row[mapping.reviews]) : 0));

    let target: 0 | 1 = 0;
    if (mapping.target) {
      const rawT = String(row[mapping.target] ?? '').trim().toLowerCase();
      target = rawT === '1' || rawT === 'да' || rawT === 'есть' || rawT === 'true' ? 1 : 0;
    } else if (mapping.r60) {
      const qtyGrowth = mapping.q60 ? quantity - q60 > 0 : true;
      target = revenue - r60 > 0.01 && qtyGrowth ? 1 : 0;
    } else {
      target = revenue > 0 ? 1 : 0;
    }

    const rawAbc = mapping.abc ? String(row[mapping.abc] ?? '').trim().toUpperCase() : '';
    const abc: AbcTier = rawAbc === 'A' || rawAbc === 'B' || rawAbc === 'C' ? rawAbc : 'C';

    const parsedDate =
      toDateString(mapping.firstSaleDate ? row[mapping.firstSaleDate] : '') ||
      toDateString(mapping.date ? row[mapping.date] : '') ||
      new Date().toISOString().slice(0, 10);

    const parsedId = Math.round(mapping.id ? toNumber(row[mapping.id]) : 900000 + idx) || 900000 + idx;
    const dedupKey = mapping.id ? `id:${parsedId}` : `nd:${name.toLowerCase()}|${parsedDate}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    const explicitUnit = mapping.packageUnit ? normalizeMeasureUnit(row[mapping.packageUnit]) : null;
    const explicitSize = mapping.packageSize
      ? parseQuantityAndUnit(row[mapping.packageSize], explicitUnit)
      : { size: null, unit: explicitUnit };
    const fromName =
      explicitSize.size === null || !explicitSize.unit
        ? parseQuantityAndUnit(name, explicitSize.unit)
        : explicitSize;

    const packageSize = explicitSize.size ?? fromName.size;
    const packageUnit = explicitSize.unit ?? fromName.unit;

    records.push({
      id: parsedId,
      name,
      category,
      group,
      way,
      season: normalizeSeason(mapping.season ? row[mapping.season] : 'лето'),
      month: Number(parsedDate.slice(5, 7)) || 1,
      date: parsedDate,
      firstSaleDate: parsedDate,
      window90Closed: true,
      revenue,
      r30,
      r60,
      quantity,
      q30,
      q60,
      margin,
      rate,
      costPrice,
      stores,
      price,
      packageSize,
      packageUnit,
      ingredients: mapping.ingredients ? String(row[mapping.ingredients] ?? '').trim() : undefined,
      rating: ratingVal > 0 && ratingVal <= 5 ? ratingVal : null,
      ratings: reviews * 8,
      reviews,
      target,
      abc,
      description: mapping.description ? String(row[mapping.description] ?? '').trim() : undefined,
      dataOrigin: 'internal',
      sourceName: sourceLabel,
    });
  });

  // Compute ABC Pareto dynamically when ABC column is absent
  if (!mapping.abc && records.length > 0) {
    const totalRev = records.reduce((s, r) => s + Math.max(0, r.revenue), 0);
    if (totalRev > 0) {
      const sortedIdx = records
        .map((r, i) => ({ i, rev: Math.max(0, r.revenue) }))
        .sort((a, b) => b.rev - a.rev);
      let cum = 0;
      for (const item of sortedIdx) {
        cum += item.rev;
        const share = cum / totalRev;
        records[item.i].abc = share <= 0.8 ? 'A' : share <= 0.95 ? 'B' : 'C';
      }
    }
  }

  // If no r60 column existed, refine heuristic target against category median revenue
  if (!mapping.target && !mapping.r60 && records.length > 0) {
    const byCat = new Map<string, number[]>();
    for (const r of records) {
      const arr = byCat.get(r.category) || [];
      arr.push(r.revenue);
      byCat.set(r.category, arr);
    }
    const medians = new Map<string, number>();
    for (const [c, vals] of byCat.entries()) {
      const s = [...vals].sort((a, b) => a - b);
      medians.set(c, s[Math.floor(s.length / 2)] || 0);
    }
    for (const r of records) {
      r.target = r.revenue >= (medians.get(r.category) || 0) && r.revenue > 0 ? 1 : 0;
    }
  }

  return {
    records,
    funnel: {
      totalUploaded: rawRows.length,
      startedSales,
      matureClosed: records.length,
      positiveGrowth: records.filter((r) => r.target === 1).length,
    },
  };
}

export function exportRowsToXlsx(filename: string, rows: Array<Record<string, unknown>>, sheetName = 'Данные') {
  const sheet = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, sheetName);
  XLSX.writeFile(wb, filename);
}

export function downloadSampleTemplate(type: 'historical' | 'new_products') {
  if (type === 'historical') {
    const sample = [
      {
        sku_id: '',
        product_name: '',
        category: '',
        group: '',
        weight: '',
        unit: 'г',
        ingredients: '',
        price: '',
        cost_price: '',
        revenue_30: '',
        revenue_60: '',
        revenue_90: '',
        quantity_90: '',
        margin_amt_90: '',
        margin_rate_90: '',
        store_cnt_90: '',
        rating_avg_90: '',
        review_cnt_90: '',
        season: 'лето',
        first_sale_dt: '2026-06-01',
      },
    ];
    exportRowsToXlsx('vkuslab_shablon_baza.xlsx', sample, 'История_SKU');
  } else {
    const sample = [
      {
        product_name: '',
        category: '',
        group: '',
        weight: '',
        unit: 'г',
        ingredients: '',
        price: '',
        cost_price: '',
        stores: '',
        season: 'лето',
        description: '',
      },
    ];
    exportRowsToXlsx('vkuslab_shablon_novinki.xlsx', sample, 'Новинки');
  }
}
