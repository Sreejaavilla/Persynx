import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { ParsedItemSchema } from '@persynx/types';
import {
  cleanRow,
  detectHeaderRow,
  mapColumns,
  parseExcel,
  readSheet,
} from '../src/parsers/excelParser';
import { parsePdf } from '../src/parsers/pdfParser';
import {
  EmptyFileError,
  MalformedFileError,
  MissingColumnsError,
} from '../src/parsers/types';
import { validateParsedRecords } from '../src/parsers/validation';

const BENCHMARK_DIR = path.resolve(__dirname, '../../benchmark');
const REAL_WORLD_DIR = path.join(BENCHMARK_DIR, 'real-world');

interface GroundTruthItem {
  part_number: string;
  product_name: string;
  manufacturer: string;
  size?: string;
  source_row: number;
}

function loadGroundTruth(): GroundTruthItem[] {
  return JSON.parse(
    fs.readFileSync(path.join(BENCHMARK_DIR, 'ground_truth.json'), 'utf8')
  );
}

function makeExcelBuffer(aoa: unknown[][], bookType: XLSX.BookType = 'xlsx'): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'buffer', bookType }) as Buffer;
}

function makePdfBuffer(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    lines.forEach((line) => doc.text(line));
    doc.end();
  });
}

describe('Excel Parser', () => {
  it('parses messy benchmark_products_messy.xlsx first (merged headers, row-5 headers, blank rows, extra cols, whitespace)', async () => {
    const gt = loadGroundTruth();
    const res = await parseExcel(path.join(BENCHMARK_DIR, 'benchmark_products_messy.xlsx'));

    expect(res.total_items).toBe(28);
    expect(res.valid_items).toBe(28);
    expect(res.invalid_items).toBe(0);
    expect(res.detected_header_row).toBe(5);
    expect(res.available_columns).toEqual([
      'SKU',
      'Description',
      'Brand',
      'Dimensions',
      'Stock Status',
      'Warehouse Bin',
      'Notes',
    ]);

    gt.forEach((expected, idx) => {
      const actual = res.items[idx];
      expect(actual.part_number).toBe(expected.part_number);
      expect(actual.product_name).toBe(expected.product_name);
      expect(actual.manufacturer).toBe(expected.manufacturer);
      expect(actual.size).toBe(expected.size);
      expect(ParsedItemSchema.safeParse(actual).success).toBe(true);
    });

    expect(res.items.slice(gt.length).map((item) => item.part_number)).toEqual([
      '6205 2RSH',
      'NU205-ECP',
      'dsbc 50 100 ppva n3',
      '6ES72141AG400XB0',
    ]);
  });

  it('parses normal benchmark_products.xlsx (24 canonical products + 4 formatting variations = 28 rows)', async () => {
    const gt = loadGroundTruth();
    expect(gt).toHaveLength(24);
    expect(gt.filter((item) => item.size === undefined)).toHaveLength(3);

    const res = await parseExcel(path.join(BENCHMARK_DIR, 'benchmark_products.xlsx'));

    expect(res.file_type).toBe('excel');
    expect(res.total_items).toBe(28);
    expect(res.valid_items).toBe(28);
    expect(res.invalid_items).toBe(0);
    expect(res.validation_errors).toHaveLength(0);
    expect(res.detected_header_row).toBe(1);

    gt.forEach((expected, idx) => {
      const actual = res.items[idx];
      expect(actual.part_number).toBe(expected.part_number);
      expect(actual.product_name).toBe(expected.product_name);
      expect(actual.manufacturer).toBe(expected.manufacturer);
      expect(actual.size).toBe(expected.size);
      expect(actual.source_row).toBe(expected.source_row);
      expect(Object.keys(actual).sort()).toEqual(
        ['manufacturer', 'part_number', 'product_name', 'size', 'source_row'].sort()
      );
      expect(ParsedItemSchema.safeParse(actual).success).toBe(true);
    });

    expect(res.items.slice(gt.length).map((item) => ({
      part_number: item.part_number,
      source_row: item.source_row,
    }))).toEqual([
      { part_number: '6205 2RSH', source_row: 26 },
      { part_number: 'NU205-ECP', source_row: 27 },
      { part_number: 'dsbc 50 100 ppva n3', source_row: 28 },
      { part_number: '6ES72141AG400XB0', source_row: 29 },
    ]);
  });

  it('supports .xls (BIFF8) buffers and alternative column names', async () => {
    const buf = makeExcelBuffer(
      [
        ['Item Code', 'Description', 'Brand', 'Spec'],
        ['6205-2RS1', 'Deep Groove Ball Bearing', 'SKF', '25x52x15 mm'],
      ],
      'biff8'
    );
    const res = await parseExcel(buf);
    expect(res.valid_items).toBe(1);
    expect(res.items[0]).toMatchObject({
      part_number: '6205-2RS1',
      product_name: 'Deep Groove Ball Bearing',
      manufacturer: 'SKF',
      size: '25x52x15 mm',
      source_row: 2,
    });
  });

  it('skips blank rows and handles missing optional fields without inventing data', async () => {
    const buf = makeExcelBuffer([
      ['Part No', 'Product Name', 'Manufacturer', 'Size'],
      ['', '', '', ''],
      ['LC1D25M7', 'TeSys D Contactor', '', ''],
      ['   ', '   ', '   ', '   '],
      ['XB4BA31', 'Harmony Pushbutton', 'Schneider Electric', ''],
    ]);

    const res = await parseExcel(buf);
    expect(res.total_items).toBe(2);
    expect(res.valid_items).toBe(2);
    expect(res.items[0].manufacturer).toBeUndefined();
    expect(res.items[0].size).toBeUndefined();
    expect(res.items[1].manufacturer).toBe('Schneider Electric');
    expect(res.items[1].size).toBeUndefined();
    expect(res.preview_rows[0].validation_status).toBe('WARNING');
  });

  it('detects duplicate rows within the same Excel file', async () => {
    const buf = makeExcelBuffer([
      ['Part Number', 'Product Name', 'Manufacturer', 'Size'],
      ['6205-2RS1', 'Deep Groove Ball Bearing', 'SKF', '25x52x15 mm'],
      ['6205-2RS1', 'Deep Groove Ball Bearing Duplicate', 'SKF', '25x52x15 mm'],
    ]);

    const res = await parseExcel(buf);
    expect(res.valid_items).toBe(2);
    expect(res.warnings.some((w) => w.code === 'DUPLICATE_IN_FILE')).toBe(true);
  });

  it('throws EmptyFileError for 0-byte or blank Excel workbooks', async () => {
    await expect(parseExcel(Buffer.alloc(0))).rejects.toThrow(EmptyFileError);

    const blankBuf = makeExcelBuffer([['', ''], ['   ', '']]);
    await expect(parseExcel(blankBuf)).rejects.toThrow(EmptyFileError);

    const headerOnlyBuf = makeExcelBuffer([['Part Number', 'Product Name']]);
    await expect(parseExcel(headerOnlyBuf)).rejects.toThrow(EmptyFileError);
  });

  it('throws MissingColumnsError when required columns cannot be mapped, and succeeds with manualMapping', async () => {
    const buf = makeExcelBuffer([
      ['Col_Alpha', 'Col_Beta', 'Col_Gamma'],
      ['6205-2RS1', 'Ball Bearing', 'SKF'],
    ]);

    await expect(parseExcel(buf)).rejects.toThrow(MissingColumnsError);

    const remapped = await parseExcel(buf, {
      manualMapping: {
        part_number: 'Col_Alpha',
        product_name: 'Col_Beta',
        manufacturer: 'Col_Gamma',
      },
    });
    expect(remapped.valid_items).toBe(1);
    expect(remapped.items[0].part_number).toBe('6205-2RS1');
    expect(remapped.items[0].product_name).toBe('Ball Bearing');
    expect(remapped.items[0].manufacturer).toBe('SKF');
  });

  it('throws MalformedFileError on corrupt bytes', async () => {
    const corruptZip = Buffer.from('PK\x03\x04corrupt_zip_payload_12345', 'latin1');
    await expect(parseExcel(corruptZip)).rejects.toThrow(MalformedFileError);

    const binaryGarbage = Buffer.from([0x00, 0xff, 0x13, 0x7f, 0x00, 0xde, 0xad, 0xbe, 0xef]);
    await expect(parseExcel(binaryGarbage)).rejects.toThrow(MalformedFileError);
  });

  it('detects headers below banner rows within first 20 rows and throws when header is missing or beyond row 20', async () => {
    const belowBannerBuf = makeExcelBuffer([
      ['ACME WAREHOUSE EXPORT'],
      ['Generated 2026-12-05'],
      ['', '', '', ''],
      ['  Article Number ', 'Item', 'Make', 'Rating', 'Price', 'Stock Status', 'Notes'],
      ['3RT2026-1BB40', 'SIRIUS Power Contactor', 'Siemens', '25A / 11 kW', '199.00', 'In Stock', 'Verified'],
    ]);

    const res = await parseExcel(belowBannerBuf);
    expect(res.detected_header_row).toBe(4);
    expect(res.valid_items).toBe(1);
    expect(res.items[0]).toEqual({
      part_number: '3RT2026-1BB40',
      product_name: 'SIRIUS Power Contactor',
      manufacturer: 'Siemens',
      size: '25A / 11 kW',
      source_row: 5,
    });

    // Requires >= 2 recognized fields including part_number; single recognized field fails
    expect(() => detectHeaderRow([['Product Name', 'Notes', 'Price']])).toThrow(
      MissingColumnsError
    );

    // Header placed on row 21 (index 20) is outside the 20-row scan window
    const rowsPast20: unknown[][] = Array.from({ length: 20 }, (_, i) => [
      `Banner line ${i + 1}`,
    ]);
    rowsPast20.push(['Part Number', 'Product Name', 'Manufacturer', 'Size']);
    rowsPast20.push(['6205-2RSH', 'Ball Bearing', 'SKF', '25x52x15 mm']);
    expect(() => detectHeaderRow(rowsPast20)).toThrow(MissingColumnsError);
  });

  it('supports Vendor/Name/Spec aliases, numeric cells, space collapsing, and preserves part-number formatting', async () => {
    const buf = makeExcelBuffer([
      ['Part No', 'Name', 'Vendor', 'Spec', 'Price', 'Notes'],
      [2904600, '  QUINT4   Power   Supply  ', '  Phoenix   Contact ', 24, '250.00', 'Ignore me'],
      ['  6205 2RSH  ', 'Deep Groove Ball Bearing', 'SKF', '25x52x15 mm', '15.00', ''],
      ['  dsbc 50 100 ppva n3 ', 'ISO Cylinder', 'Festo', '50x100 mm', '120.00', ''],
    ]);

    const res = await parseExcel(buf);
    expect(res.valid_items).toBe(3);
    expect(res.items).toEqual([
      {
        part_number: '2904600',
        product_name: 'QUINT4 Power Supply',
        manufacturer: 'Phoenix Contact',
        size: '24',
        source_row: 2,
      },
      {
        part_number: '6205 2RSH',
        product_name: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        source_row: 3,
      },
      {
        part_number: 'dsbc 50 100 ppva n3',
        product_name: 'ISO Cylinder',
        manufacturer: 'Festo',
        size: '50x100 mm',
        source_row: 4,
      },
    ]);
  });

  it('skips rows missing part_number with row-specific warnings while keeping valid sibling rows', async () => {
    const buf = makeExcelBuffer([
      ['Part Number', 'Product Name', 'Manufacturer', 'Size'],
      ['6205-2RSH', 'Deep Groove Ball Bearing', 'SKF', '25x52x15 mm'],
      ['', 'Orphan Description Row', 'Siemens', '100 mm'],
      ['6EP1334-2BA20', '', 'Siemens', '70x125x120 mm'],
    ]);

    const res = await parseExcel(buf);
    expect(res.total_items).toBe(3);
    expect(res.valid_items).toBe(1);
    expect(res.invalid_items).toBe(2);
    expect(res.items).toEqual([
      {
        part_number: '6205-2RSH',
        product_name: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        source_row: 2,
      },
    ]);
    expect(res.warnings.some((w) => w.message.includes('Row 3 skipped: missing part number.'))).toBe(
      true
    );
    expect(
      res.warnings.some((w) => w.message.includes('Row 4 skipped: invalid ParsedItem data'))
    ).toBe(true);
  });

  it('exposes working readSheet, mapColumns, and cleanRow helpers', () => {
    const buf = makeExcelBuffer([
      ['SKU', 'Item', 'Vendor', 'Rating', 'Price'],
      [12345, '  Relay   Module ', '', '  ', 99],
    ]);

    const sheet = readSheet(buf);
    expect(sheet.aoa).toHaveLength(2);

    const header = detectHeaderRow(sheet.aoa, sheet.merges);
    expect(header.headerRowIndex).toBe(0);

    const mapped = mapColumns(header.availableColumns);
    expect(mapped.mapping).toEqual({
      part_number: 'SKU',
      product_name: 'Item',
      manufacturer: 'Vendor',
      size: 'Rating',
    });

    const cleaned = cleanRow(
      sheet.aoa[1],
      { partColIdx: 0, nameColIdx: 1, mfgColIdx: 2, sizeColIdx: 3 },
      2
    );
    expect(cleaned).toEqual({
      part_number: '12345',
      product_name: 'Relay Module',
      manufacturer: undefined,
      size: undefined,
      source_row: 2,
    });
    expect(cleanRow(['', '   ', null], { partColIdx: 0, nameColIdx: 1 }, 3)).toBeNull();
  });
});

describe('PDF Parser', () => {
  it('parses benchmark_products.pdf (24 canonical + 4 near-duplicate variants = 28 rows) and numeric source_row', async () => {
    const gt = loadGroundTruth();
    const res = await parsePdf(path.join(BENCHMARK_DIR, 'benchmark_products.pdf'));

    expect(res.file_type).toBe('pdf');
    expect(res.total_items).toBe(28);
    expect(res.valid_items).toBe(28);
    expect(res.invalid_items).toBe(0);

    gt.forEach((expected) => {
      const match = res.items.find((i) => i.part_number === expected.part_number);
      expect(match).toBeDefined();
      expect(match?.product_name).toBe(expected.product_name);
      expect(match?.manufacturer).toBe(expected.manufacturer);
      expect(match?.size).toBe(expected.size);
      expect(typeof match?.source_row).toBe('number');
    });

    res.items.forEach((item) => {
      expect(ParsedItemSchema.safeParse(item).success).toBe(true);
    });

    // Verify exact PDF page numbers (19 rows on page 1, 9 rows on page 2) and verbatim near-duplicates
    expect(res.items.slice(0, 19).every((item) => item.source_row === 1)).toBe(true);
    expect(res.items.slice(19).every((item) => item.source_row === 2)).toBe(true);
    expect(res.items.slice(24).map((item) => item.part_number)).toEqual([
      '6205 2RSH',
      'NU205-ECP',
      'dsbc 50 100 ppva n3',
      '6ES72141AG400XB0',
    ]);
  });

  it('parses real-world AutomationDirect CLICK analog I/O catalog PDF without fabricating fields or extracting prices as names', async () => {
    const pdfPath = path.join(REAL_WORLD_DIR, 'automationdirect_click_analog_io.pdf');
    const res = await parsePdf(pdfPath);

    expect(res.valid_items).toBeGreaterThan(15);
    expect(res.warnings.length).toBeGreaterThan(0);

    // Verify specific real catalog products extracted accurately
    const c004 = res.items.find((i) => i.part_number === 'C0-04AD-1');
    expect(c004).toBeDefined();
    expect(c004?.product_name).toBe('4-Channel Analog Current Input Module');
    expect(c004?.source_row).toBe(1);

    const screwdriver = res.items.find((i) => i.part_number === 'TW-SD-MSL-2');
    expect(screwdriver).toBeDefined();
    expect(screwdriver?.product_name).toBe('Insulated Slotted Screwdriver');
    expect(screwdriver?.manufacturer).toBeUndefined(); // Not stated in card, never invented
    expect(screwdriver?.source_row).toBe(11);

    const antenna = res.items.find((i) => i.part_number === 'SE-ANT250');
    expect(antenna).toBeDefined();
    expect(antenna?.product_name).toBe('Wi-Fi/Bluetooth Dome Antenna');
    expect(antenna?.source_row).toBe(11);

    // Ensure standard codes & prices were NOT extracted as products/names
    expect(res.items.some((i) => i.part_number === 'IEC60068-2-6')).toBe(false);
    expect(res.items.some((i) => i.part_number === 'EN61000-4-2')).toBe(false);
    expect(res.items.some((i) => /^\$\d+/.test(i.product_name))).toBe(false);
  });

  it('parses real-world AutomationDirect Productivity2000 P2-RS datasheet PDF', async () => {
    const pdfPath = path.join(REAL_WORLD_DIR, 'automationdirect_p2_io.pdf');
    const res = await parsePdf(pdfPath);

    expect(res.valid_items).toBeGreaterThan(0);
    const p2rs = res.items.find((i) => i.part_number === 'P2-RS' && i.source_row === 1);
    expect(p2rs).toBeDefined();
    expect(p2rs?.product_name).toBe('Remote Slave Module');
    expect(res.items.some((i) => i.part_number === 'Productivity2000')).toBe(false);
    expect(res.items.some((i) => i.part_number === 'RJ45')).toBe(false);
  });

  it('detects duplicate rows and emits warnings for unknown manufacturers in PDF', async () => {
    const pdfBuf = await makePdfBuffer([
      'Part Number | Product Name | Manufacturer | Size',
      '6205-2RS1 | Deep Groove Ball Bearing | SKF | 25x52x15 mm',
      '6205-2RS1 | Deep Groove Ball Bearing | SKF | 25x52x15 mm',
      'XYZ-9001 Industrial Control Valve 1/2 inch NPT',
    ]);

    const res = await parsePdf(pdfBuf);
    expect(res.valid_items).toBe(3);
    expect(res.warnings.some((w) => w.code === 'DUPLICATE_IN_FILE')).toBe(true);
    expect(
      res.warnings.some((w) => w.code === 'PDF_LOW_CONFIDENCE_MANUFACTURER')
    ).toBe(true);
    expect(res.items[2].manufacturer).toBeUndefined();
  });

  it('throws EmptyFileError for 0-byte or blank-text PDFs', async () => {
    await expect(parsePdf(Buffer.alloc(0))).rejects.toThrow(EmptyFileError);

    const blankPdf = await makePdfBuffer(['   ', '']);
    await expect(parsePdf(blankPdf)).rejects.toThrow(EmptyFileError);
  });

  it('splits pipe/multi-space columns, handles 3-column rows, and preserves space/comma SKUs', async () => {
    const pdfBuf = await makePdfBuffer([
      'ACME INDUSTRIAL CATALOG',
      'https://www.example.com/catalog',
      'Part Number | Product Name | Manufacturer | Size',
      '3205 A | Double Row Angular Contact Ball Bearing | SKF | 25x52x20.6 mm',
      'NU 205 ECP    Single Row Cylindrical Roller Bearing    SKF    25x52x15 mm',
      'dsbc 50 100 ppva n3 | ISO cylinder DSBC-50-100-PPVA-N3 | Festo',
      'PUN-H-8X1,25-SW    Plastic tubing PUN-H-8X1,25-SW    Festo    8 mm OD x 5.7 mm ID',
      'Page 1 of 1',
    ]);

    const res = await parsePdf(pdfBuf);
    expect(res.valid_items).toBe(4);
    expect(res.items).toEqual([
      {
        part_number: '3205 A',
        product_name: 'Double Row Angular Contact Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x20.6 mm',
        source_row: 1,
      },
      {
        part_number: 'NU 205 ECP',
        product_name: 'Single Row Cylindrical Roller Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        source_row: 1,
      },
      {
        part_number: 'dsbc 50 100 ppva n3',
        product_name: 'ISO cylinder DSBC-50-100-PPVA-N3',
        manufacturer: 'Festo',
        size: undefined,
        source_row: 1,
      },
      {
        part_number: 'PUN-H-8X1,25-SW',
        product_name: 'Plastic tubing PUN-H-8X1,25-SW',
        manufacturer: 'Festo',
        size: '8 mm OD x 5.7 mm ID',
        source_row: 1,
      },
    ]);
  });

  it('joins wrapped continuation lines to the preceding product and flags invalid rows with page and line numbers', async () => {
    const pdfBuf = await makePdfBuffer([
      'PERSYNX TEST CATALOG',
      '6EP1334-2BA20 | SITOP PSU100S Power Supply | Siemens',
      '24V DC / 10A, 70x125x120 mm',
      'Missing Part Number Contactor Siemens 25A / 11 kW',
      'www.siemens.com/sitop',
      '1 / 1',
    ]);

    const res = await parsePdf(pdfBuf);
    expect(res.valid_items).toBe(1);
    expect(res.invalid_items).toBe(1);
    expect(res.items[0]).toEqual({
      part_number: '6EP1334-2BA20',
      product_name: 'SITOP PSU100S Power Supply',
      manufacturer: 'Siemens',
      size: '24V DC / 10A, 70x125x120 mm',
      source_row: 1,
    });
    expect(res.warnings.some((w) => w.code === 'PDF_CONTINUATION_MERGED')).toBe(true);
    expect(
      res.warnings.some(
        (w) => w.code === 'PDF_MISSING_PART_NUMBER' && /page 1, line \d+/.test(w.message)
      )
    ).toBe(true);
  });

  it('throws MalformedFileError on invalid PDF bytes', async () => {
    await expect(parsePdf(Buffer.from('corrupt-bytes'))).rejects.toThrow(
      MalformedFileError
    );
    await expect(parsePdf(Buffer.from('%PDF-1.7\ncorrupted-body'))).rejects.toThrow(
      MalformedFileError
    );
  });
});

describe('Zod ParsedItem Validation', () => {
  it('flags invalid records missing required fields without failing valid siblings', () => {
    const result = validateParsedRecords([
      {
        part_number: '6205-2RS1',
        product_name: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        source_row: 2,
      },
      {
        part_number: '   ',
        product_name: 'Missing Part Number Row',
        manufacturer: 'Siemens',
        source_row: 3,
      },
      {
        part_number: '3RV2011-1JA10',
        product_name: '',
        manufacturer: 'Siemens',
        source_row: 4,
      },
    ]);

    expect(result.items).toHaveLength(1);
    expect(result.validation_errors).toHaveLength(2);
    expect(result.validation_errors[0]).toMatchObject({
      source_row: 3,
      field: 'part_number',
    });
    expect(result.validation_errors[1]).toMatchObject({
      source_row: 4,
      field: 'product_name',
    });
    expect(result.preview_rows[1].validation_status).toBe('INVALID');
    expect(result.preview_rows[2].validation_status).toBe('INVALID');
  });

  it('enforces exact 5-field ParsedItem contract via ParsedItemSchema', () => {
    const good = ParsedItemSchema.safeParse({
      part_number: '6205-2RS1',
      product_name: 'Deep Groove Ball Bearing',
      manufacturer: 'SKF',
      size: '25x52x15 mm',
      source_row: 2,
    });
    expect(good.success).toBe(true);

    const bad = ParsedItemSchema.safeParse({
      part_number: '',
      product_name: 'Test Valve',
    });
    expect(bad.success).toBe(false);
  });
});
