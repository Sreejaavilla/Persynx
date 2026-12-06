import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const BENCHMARK_DIR = path.resolve(__dirname, '../../benchmark');
const FIXTURES_DIR = path.resolve(__dirname, './fixtures');

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'persynx-upload-test-'));
}

function makeExcelBuffer(aoa: unknown[][]): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('File Upload API', () => {
  let tempUploadDir: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    tempUploadDir = makeTempDir();
    app = createApp({
      uploadDir: tempUploadDir,
      maxFileSizeBytes: 500 * 1024, // 500 KB for upload size restriction test
    });
  });

  afterAll(() => {
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  it('POST /upload parses clean Excel benchmark and returns expected JSON contract and Day 5 preview fields', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('file', path.join(BENCHMARK_DIR, 'benchmark_products.xlsx'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.filename).toBe('benchmark_products.xlsx');
    expect(res.body.file_type).toBe('excel');
    expect(res.body.total_items).toBe(28);
    expect(res.body.valid_items).toBe(28);
    expect(res.body.items).toHaveLength(28);
    expect(res.body.preview).toHaveLength(10);
    expect(res.body.preview).toEqual(res.body.items.slice(0, 10));
    expect(res.body.preview_rows).toHaveLength(28);
    expect(res.body.detected_header_row).toBe(1);
    expect(res.body.mapping_suggestions.part_number.suggested_column).toBe('Part Number');
    expect(Array.isArray(res.body.warnings)).toBe(true);
    expect(res.body.file_id).toBeTruthy();

    // Ensure removed duplicate camelCase aliases are not emitted
    for (const removedKey of ['originalFileName', 'fileType', 'totalItems', 'mappingSuggestion']) {
      expect(Object.hasOwn(res.body, removedKey)).toBe(false);
    }

    const clearRes = await request(app).delete(`/upload/${res.body.file_id}`);
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.cleared).toBe(true);
  });

  it('POST /upload parses benchmark PDF and returns consistent ParsedItem shape with Excel', async () => {
    const excelRes = await request(app)
      .post('/upload')
      .attach('file', path.join(BENCHMARK_DIR, 'benchmark_products.xlsx'));
    const pdfRes = await request(app)
      .post('/upload')
      .attach('file', path.join(BENCHMARK_DIR, 'benchmark_products.pdf'));

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.success).toBe(true);
    expect(pdfRes.body.file_type).toBe('pdf');
    expect(pdfRes.body.filename).toBe('benchmark_products.pdf');
    expect(pdfRes.body.total_items).toBe(28);
    expect(pdfRes.body.valid_items).toBe(28);
    expect(pdfRes.body.preview).toHaveLength(10);
    expect(pdfRes.body.preview).toEqual(pdfRes.body.items.slice(0, 10));
    expect(pdfRes.body.preview_rows).toHaveLength(28);
    expect(pdfRes.body.mapping_suggestions).toEqual({});

    // Verify identical ParsedItem keys and consistent snake_case response properties between Excel & PDF
    const contractKeys = [
      'items',
      'preview',
      'preview_rows',
      'total_items',
      'warnings',
      'file_type',
      'filename',
      'mapping_suggestions',
    ];
    for (const key of contractKeys) {
      expect(Object.hasOwn(excelRes.body, key)).toBe(true);
      expect(Object.hasOwn(pdfRes.body, key)).toBe(true);
    }
    expect(Object.keys(excelRes.body.items[0]).sort()).toEqual(
      Object.keys(pdfRes.body.items[0]).sort()
    );

    await request(app).delete(`/upload/${excelRes.body.file_id}`);
    await request(app).delete(`/upload/${pdfRes.body.file_id}`);
  });

  it('POST /upload prevents unsafe path traversal and generates unique filenames', async () => {
    const buf = makeExcelBuffer([
      ['Part Number', 'Product Name'],
      ['6205-2RS1', 'Ball Bearing'],
    ]);

    const res = await request(app)
      .post('/upload')
      .attach('file', buf, {
        filename: '../../evil/../../catalog.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(res.status).toBe(200);
    expect(res.body.filename).toBe('catalog.xlsx');
    const savedFiles = fs.readdirSync(tempUploadDir);
    expect(savedFiles.some((f) => f.includes('catalog.xlsx') && !f.includes('..'))).toBe(true);

    await request(app).delete(`/upload/${res.body.file_id}`);
  });

  it('returns 422 on missing required columns and allows manual remap via POST /upload/:fileId/remap', async () => {
    const buf = makeExcelBuffer([
      ['Code_X', 'Title_Y', 'Maker_Z'],
      ['LC1D25M7', 'TeSys D Contactor', 'Schneider Electric'],
    ]);

    const initialRes = await request(app)
      .post('/upload')
      .attach('file', buf, {
        filename: 'unmapped.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(initialRes.status).toBe(422);
    expect(initialRes.body.code).toBe('MISSING_REQUIRED_COLUMNS');
    expect(initialRes.body.available_columns).toEqual(['Code_X', 'Title_Y', 'Maker_Z']);
    expect(initialRes.body.missing_fields).toEqual(['part_number']);
    expect(initialRes.body.detected_header_row).toBe(1);
    expect(initialRes.body.mapping_suggestions).toBeDefined();
    expect(initialRes.body.file_id).toBeTruthy();

    const remapRes = await request(app)
      .post(`/upload/${initialRes.body.file_id}/remap`)
      .send({
        column_mapping: {
          part_number: 'Code_X',
          product_name: 'Title_Y',
          manufacturer: 'Maker_Z',
        },
      });

    expect(remapRes.status).toBe(200);
    expect(remapRes.body.valid_items).toBe(1);
    expect(remapRes.body.total_items).toBe(1);
    expect(remapRes.body.preview).toHaveLength(1);
    expect(remapRes.body.filename).toBe('unmapped.xlsx');
    expect(remapRes.body.items[0]).toMatchObject({
      part_number: 'LC1D25M7',
      product_name: 'TeSys D Contactor',
      manufacturer: 'Schneider Electric',
    });

    await request(app).delete(`/upload/${initialRes.body.file_id}`);
  });

  it('rejects wrong file types/MIME with 415 and spoofed magic bytes with 400 and cleans up temp file', async () => {
    const beforeCount = fs.readdirSync(tempUploadDir).length;

    const txtRes = await request(app)
      .post('/upload')
      .attach('file', Buffer.from('hello world'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(txtRes.status).toBe(415);
    expect(txtRes.body.code).toBe('UNSUPPORTED_FILE_TYPE');

    const badMimeRes = await request(app)
      .post('/upload')
      .attach('file', Buffer.from('PK\x03\x04fake'), {
        filename: 'wrong_mime.xlsx',
        contentType: 'text/plain',
      });
    expect(badMimeRes.status).toBe(415);
    expect(badMimeRes.body.code).toBe('INVALID_MIME_TYPE');

    const spoofedRes = await request(app)
      .post('/upload')
      .attach('file', Buffer.from('not really an excel zip'), {
        filename: 'spoofed.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(spoofedRes.status).toBe(400);
    expect(spoofedRes.body.code).toBe('INVALID_FILE_CONTENT');

    const afterCount = fs.readdirSync(tempUploadDir).length;
    expect(afterCount).toBe(beforeCount);
  });

  it('rejects missing file (400), empty 0-byte uploads (400), and oversized files (413)', async () => {
    const missingRes = await request(app).post('/upload');
    expect(missingRes.status).toBe(400);
    expect(missingRes.body.code).toBe('NO_FILE');

    const emptyRes = await request(app)
      .post('/upload')
      .attach('file', Buffer.alloc(0), {
        filename: 'empty.pdf',
        contentType: 'application/pdf',
      });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('EMPTY_FILE');

    const oversizedBuf = Buffer.alloc(600 * 1024, 0x41);
    const bigRes = await request(app)
      .post('/upload')
      .attach('file', oversizedBuf, {
        filename: 'too_big.pdf',
        contentType: 'application/pdf',
      });
    expect(bigRes.status).toBe(413);
    expect(bigRes.body.code).toBe('FILE_TOO_LARGE');
  });

  it('DELETE /upload/:fileId deletes the uploaded file and a subsequent request returns 404', async () => {
    const buf = makeExcelBuffer([
      ['Part Number', 'Product Name'],
      ['6205-2RSH', 'Deep Groove Ball Bearing'],
    ]);

    const uploadRes = await request(app)
      .post('/upload')
      .attach('file', buf, {
        filename: 'to_delete.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(uploadRes.status).toBe(200);
    const fileId = uploadRes.body.file_id as string;
    expect(fileId).toBeTruthy();

    const storedBeforeDelete = fs
      .readdirSync(tempUploadDir)
      .filter((name) => name.includes('to_delete.xlsx'));
    expect(storedBeforeDelete).toHaveLength(1);

    const deleteRes = await request(app).delete(`/upload/${fileId}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.success).toBe(true);
    expect(deleteRes.body.cleared).toBe(true);

    const storedAfterDelete = fs
      .readdirSync(tempUploadDir)
      .filter((name) => name.includes('to_delete.xlsx'));
    expect(storedAfterDelete).toHaveLength(0);

    const subsequentRes = await request(app)
      .post(`/upload/${fileId}/remap`)
      .send({ column_mapping: { part_number: 'Part Number', product_name: 'Product Name' } });

    expect(subsequentRes.status).toBe(404);
    expect(subsequentRes.body.success).toBe(false);
    expect(subsequentRes.body.code).toBe('UPLOAD_NOT_FOUND');
  });

  it('POST /upload returns 200 for a genuine valid .xls test fixture', async () => {
    const xlsPath = path.join(FIXTURES_DIR, 'valid_products.xls');
    const rawHeader = fs.readFileSync(xlsPath).subarray(0, 4);
    expect(rawHeader).toEqual(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));

    const res = await request(app)
      .post('/upload')
      .attach('file', xlsPath, {
        contentType: 'application/vnd.ms-excel',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.filename).toBe('valid_products.xls');
    expect(res.body.file_type).toBe('excel');
    expect(res.body.total_items).toBe(2);
    expect(res.body.valid_items).toBe(2);
    expect(res.body.items[0]).toMatchObject({
      part_number: '6205-2RSH',
      product_name: 'Deep Groove Ball Bearing',
      manufacturer: 'SKF',
      size: '25x52x15 mm',
    });

    await request(app).delete(`/upload/${res.body.file_id}`);
  });

  it('cleans up uploaded files older than 1 hour before new uploads without removing active uploads or .gitkeep', async () => {
    const staleFile = path.join(tempUploadDir, '1700000000000-stale-orphaned.xlsx');
    const gitkeepFile = path.join(tempUploadDir, '.gitkeep');
    fs.writeFileSync(staleFile, 'stale');
    fs.writeFileSync(gitkeepFile, '');

    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(staleFile, twoHoursAgo, twoHoursAgo);
    fs.utimesSync(gitkeepFile, twoHoursAgo, twoHoursAgo);

    const activeBuf = makeExcelBuffer([
      ['Part Number', 'Product Name'],
      ['3205 A', 'Angular Contact Ball Bearing'],
    ]);

    const activeUpload = await request(app)
      .post('/upload')
      .attach('file', activeBuf, {
        filename: 'active_session.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(activeUpload.status).toBe(200);
    expect(fs.existsSync(staleFile)).toBe(false);
    expect(fs.existsSync(gitkeepFile)).toBe(true);
    expect(
      fs.readdirSync(tempUploadDir).some((name) => name.includes('active_session.xlsx'))
    ).toBe(true);

    await request(app).delete(`/upload/${activeUpload.body.file_id}`);
  });
});
