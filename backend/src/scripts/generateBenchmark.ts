import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';
import { BENCHMARK_PRODUCTS } from './benchmarkData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARK_DIR = path.resolve(__dirname, '../../../benchmark');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function generateCleanExcel(outputPath: string) {
  const rows = [
    ['Part Number', 'Product Name', 'Manufacturer', 'Size'],
    ...BENCHMARK_PRODUCTS.map((p) => [
      p.part_number,
      p.product_name,
      p.manufacturer,
      p.size,
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 24 }, { wch: 46 }, { wch: 20 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, outputPath);
}

function generateMessyExcel(outputPath: string) {
  // Messy spreadsheet with:
  // - Merged title & subtitle banners
  // - Blank rows before headers and scattered inside the table
  // - Merged group headers above the real headers
  // - Alternative / inconsistent header names with trailing spaces
  // - Extra irrelevant columns (Warehouse Bin, Stock Status, Currency, Notes)
  // - Inconsistent spacing and formatting inside cells
  const aoa: (string | number | null)[][] = [
    ['PERSYNX INDUSTRIAL PROCUREMENT EXPORT - Q4 2026', null, null, null, null, null, null, null],
    ['Generated from Legacy Warehouse Spreadsheet (Unverified Export)', null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    ['Catalog Identification', null, 'Supplier & Spec', null, 'Internal ERP Metadata', null, null, null],
    [
      '  SKU / Item Code ',
      'Description  ',
      'Brand',
      'Dimensions / Spec',
      'Warehouse Bin',
      'Stock Status',
      'Currency',
      'Internal Notes',
    ],
    [null, null, null, null, null, null, null, null],
  ];

  const stockStatuses = ['In Stock', 'Low Stock', 'Reorder', 'In Stock'];
  const bins = ['A-12-03', 'B-04-11', 'C-19-02', 'D-01-08'];

  BENCHMARK_PRODUCTS.forEach((p, idx) => {
    // Insert scattered blank rows every 6 items
    if (idx > 0 && idx % 6 === 0) {
      aoa.push([null, null, null, null, null, null, null, null]);
    }
    // Insert a whitespace-only row once
    if (idx === 14) {
      aoa.push(['   ', ' ', '', '  ', '', '', '', '']);
    }

    const messyPart = idx % 3 === 0 ? `  ${p.part_number} ` : p.part_number;
    const messyName = idx % 4 === 0 ? ` ${p.product_name}  ` : p.product_name;
    const messyMfg = idx % 5 === 0 ? ` ${p.manufacturer} ` : p.manufacturer;
    const messySize = idx % 2 === 0 ? `  ${p.size} ` : p.size;

    aoa.push([
      messyPart,
      messyName,
      messyMfg,
      messySize,
      bins[idx % bins.length],
      stockStatuses[idx % stockStatuses.length],
      'USD',
      idx % 3 === 0 ? 'Verify lead time' : '',
    ]);
  });

  // Trailing blank rows
  aoa.push([null, null, null, null, null, null, null, null]);
  aoa.push(['', '', '', '', '', '', '', '']);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Add merged header cells
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }, // A1:H1 Title banner
    { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } }, // A2:H2 Subtitle banner
    { s: { r: 3, c: 0 }, e: { r: 3, c: 1 } }, // A4:B4 Catalog Identification
    { s: { r: 3, c: 2 }, e: { r: 3, c: 3 } }, // C4:D4 Supplier & Spec
    { s: { r: 3, c: 4 }, e: { r: 3, c: 7 } }, // E4:H4 Internal ERP Metadata
  ];

  ws['!cols'] = [
    { wch: 26 },
    { wch: 48 },
    { wch: 22 },
    { wch: 30 },
    { wch: 16 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Legacy_Export');
  XLSX.writeFile(wb, outputPath);
}

function generatePdf(outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: 'landscape',
      margin: 40,
      bufferPages: true,
    });

    const stream = fs.createWriteStream(outputPath);
    stream.on('finish', () => resolve());
    stream.on('error', reject);
    doc.pipe(stream);

    const colX = {
      part: 40,
      name: 195,
      mfg: 435,
      size: 555,
    };
    const colW = {
      part: 145,
      name: 230,
      mfg: 110,
      size: 195,
    };

    const drawHeader = (pageTitleSuffix = '') => {
      doc
        .font('Helvetica-Bold')
        .fontSize(15)
        .fillColor('#0f172a')
        .text(`PERSYNX INDUSTRIAL PRODUCT CATALOG${pageTitleSuffix}`, 40, 36);
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#475569')
        .text(
          'Benchmark Procurement Specification Sheet — Synthetic Representative MRO & Automation Dataset',
          40,
          56
        );

      const headerY = 82;
      doc.rect(40, headerY, 712, 22).fill('#1e293b');
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#ffffff');
      doc.text('Part Number', colX.part + 6, headerY + 6, { width: colW.part });
      doc.text('Product Name', colX.name + 6, headerY + 6, { width: colW.name });
      doc.text('Manufacturer', colX.mfg + 6, headerY + 6, { width: colW.mfg });
      doc.text('Size / Specification', colX.size + 6, headerY + 6, { width: colW.size });

      return headerY + 28;
    };

    let y = drawHeader('');

    BENCHMARK_PRODUCTS.forEach((item, index) => {
      doc.font('Helvetica').fontSize(9);
      const nameHeight = doc.heightOfString(item.product_name, { width: colW.name - 8 });
      const sizeHeight = doc.heightOfString(item.size, { width: colW.size - 8 });
      const rowHeight = Math.max(20, nameHeight + 8, sizeHeight + 8);

      if (y + rowHeight > 540) {
        doc.addPage({ size: 'LETTER', layout: 'landscape', margin: 40 });
        y = drawHeader(' (Continued)');
      }

      if (index % 2 === 0) {
        doc.rect(40, y - 3, 712, rowHeight).fill('#f8fafc');
      }

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
      doc.text(item.part_number, colX.part + 6, y + 2, { width: colW.part - 8 });

      doc.fillColor('#1e293b').font('Helvetica').fontSize(9);
      doc.text(item.product_name, colX.name + 6, y + 2, { width: colW.name - 8 });
      doc.text(item.manufacturer, colX.mfg + 6, y + 2, { width: colW.mfg - 8 });
      doc.text(item.size, colX.size + 6, y + 2, { width: colW.size - 8 });

      y += rowHeight + 2;
    });

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text(
          `Persynx Benchmark Dataset | Page ${i + 1} of ${range.count}`,
          40,
          556,
          { align: 'right', width: 712, lineBreak: false }
        );
    }

    doc.end();
  });
}

async function main() {
  ensureDir(BENCHMARK_DIR);

  const cleanExcelPath = path.join(BENCHMARK_DIR, 'benchmark_products.xlsx');
  const messyExcelPath = path.join(BENCHMARK_DIR, 'benchmark_products_messy.xlsx');
  const pdfPath = path.join(BENCHMARK_DIR, 'benchmark_products.pdf');
  const groundTruthPath = path.join(BENCHMARK_DIR, 'ground_truth.json');

  generateCleanExcel(cleanExcelPath);
  generateMessyExcel(messyExcelPath);
  await generatePdf(pdfPath);
  fs.writeFileSync(groundTruthPath, JSON.stringify(BENCHMARK_PRODUCTS, null, 2), 'utf8');

  console.log(`Generated ${BENCHMARK_PRODUCTS.length} benchmark products:`);
  console.log(`- ${cleanExcelPath}`);
  console.log(`- ${messyExcelPath}`);
  console.log(`- ${pdfPath}`);
  console.log(`- ${groundTruthPath}`);
}

main().catch((err) => {
  console.error('Failed to generate benchmark files:', err);
  process.exit(1);
});
