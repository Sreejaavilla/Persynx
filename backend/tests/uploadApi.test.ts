import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { signAccessToken } from '../src/auth/auth.js';

const BENCHMARK_DIR = path.resolve(__dirname, '../../benchmark');
const authorization = `Bearer ${signAccessToken('upload-test-user')}`;
const otherUserAuthorization = `Bearer ${signAccessToken('upload-test-other-user')}`;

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

  it('POST /upload parses clean Excel benchmark and returns expected JSON contract', async () => {
    const res = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', path.join(BENCHMARK_DIR, 'benchmark_products.xlsx'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.filename).toBe('benchmark_products.xlsx');
    expect(res.body.file_type).toBe('excel');
    expect(res.body.total_items).toBe(25);
    expect(res.body.valid_items).toBe(25);
    expect(res.body.items).toHaveLength(25);
    expect(res.body.mapping_suggestions.part_number.suggested_column).toBe('Part Number');
    expect(res.body.file_id).toBeTruthy();

    const clearRes = await request(app)
      .delete(`/upload/${res.body.file_id}`)
      .set('Authorization', authorization);
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.cleared).toBe(true);
  });

  it('POST /upload parses benchmark PDF', async () => {
    const res = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', path.join(BENCHMARK_DIR, 'benchmark_products.pdf'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.file_type).toBe('pdf');
    expect(res.body.total_items).toBe(25);
    expect(res.body.valid_items).toBe(25);

    await request(app)
      .delete(`/upload/${res.body.file_id}`)
      .set('Authorization', authorization);
  });

  it('POST /upload prevents unsafe path traversal and generates unique filenames', async () => {
    const buf = makeExcelBuffer([
      ['Part Number', 'Product Name'],
      ['6205-2RS1', 'Ball Bearing'],
    ]);

    const res = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', buf, {
        filename: '../../evil/../../catalog.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(res.status).toBe(200);
    expect(res.body.filename).toBe('catalog.xlsx');
    const savedFiles = fs.readdirSync(tempUploadDir);
    expect(savedFiles.some((f) => f.includes('catalog.xlsx') && !f.includes('..'))).toBe(true);

    await request(app)
      .delete(`/upload/${res.body.file_id}`)
      .set('Authorization', authorization);
  });

  it('returns 422 on missing required columns and allows manual remap via POST /upload/:fileId/remap', async () => {
    const buf = makeExcelBuffer([
      ['Code_X', 'Title_Y', 'Maker_Z'],
      ['LC1D25M7', 'TeSys D Contactor', 'Schneider Electric'],
    ]);

    const initialRes = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', buf, {
        filename: 'unmapped.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(initialRes.status).toBe(422);
    expect(initialRes.body.code).toBe('MISSING_REQUIRED_COLUMNS');
    expect(initialRes.body.available_columns).toEqual(['Code_X', 'Title_Y', 'Maker_Z']);
    expect(initialRes.body.file_id).toBeTruthy();

    const remapRes = await request(app)
      .post(`/upload/${initialRes.body.file_id}/remap`)
      .set('Authorization', authorization)
      .send({
        column_mapping: {
          part_number: 'Code_X',
          product_name: 'Title_Y',
          manufacturer: 'Maker_Z',
        },
      });

    expect(remapRes.status).toBe(200);
    expect(remapRes.body.valid_items).toBe(1);
    expect(remapRes.body.items[0]).toMatchObject({
      part_number: 'LC1D25M7',
      product_name: 'TeSys D Contactor',
      manufacturer: 'Schneider Electric',
    });

    await request(app)
      .delete(`/upload/${initialRes.body.file_id}`)
      .set('Authorization', authorization);
  });

  it('rejects wrong file formats and spoofed magic bytes with 400 and cleans up temp file', async () => {
    const beforeCount = fs.readdirSync(tempUploadDir).length;

    const txtRes = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', Buffer.from('hello world'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(txtRes.status).toBe(400);
    expect(txtRes.body.code).toBe('UNSUPPORTED_FILE_TYPE');

    const spoofedRes = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', Buffer.from('not really an excel zip'), {
        filename: 'spoofed.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(spoofedRes.status).toBe(400);
    expect(spoofedRes.body.code).toBe('INVALID_FILE_CONTENT');

    const afterCount = fs.readdirSync(tempUploadDir).length;
    expect(afterCount).toBe(beforeCount);
  });

  it('rejects empty 0-byte uploads and oversized files (413)', async () => {
    const emptyRes = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', Buffer.alloc(0), {
        filename: 'empty.pdf',
        contentType: 'application/pdf',
      });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('EMPTY_FILE');

    const oversizedBuf = Buffer.alloc(600 * 1024, 0x41);
    const bigRes = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', oversizedBuf, {
        filename: 'too_big.pdf',
        contentType: 'application/pdf',
      });
    expect(bigRes.status).toBe(413);
    expect(bigRes.body.code).toBe('FILE_TOO_LARGE');
  });

  it('rejects uploads without an access token', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('file', Buffer.from('not uploaded'), {
        filename: 'catalog.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated remap and delete requests', async () => {
    const buffer = makeExcelBuffer([
      ['Code_X', 'Title_Y', 'Maker_Z'],
      ['LC1D25M7', 'TeSys D Contactor', 'Schneider Electric'],
    ]);
    const upload = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', buffer, {
        filename: 'unmapped.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(upload.status).toBe(422);

    const remap = await request(app)
      .post(`/upload/${upload.body.file_id}/remap`)
      .send({ column_mapping: { part_number: 'Code_X' } });
    const deletion = await request(app).delete(`/upload/${upload.body.file_id}`);

    expect(remap.status).toBe(401);
    expect(deletion.status).toBe(401);

    const ownerDelete = await request(app)
      .delete(`/upload/${upload.body.file_id}`)
      .set('Authorization', authorization);
    expect(ownerDelete.body.cleared).toBe(true);
  });

  it('prevents another authenticated user from remapping or deleting an upload', async () => {
    const buffer = makeExcelBuffer([
      ['Code_X', 'Title_Y', 'Maker_Z'],
      ['LC1D25M7', 'TeSys D Contactor', 'Schneider Electric'],
    ]);
    const upload = await request(app)
      .post('/upload')
      .set('Authorization', authorization)
      .attach('file', buffer, {
        filename: 'unmapped.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(upload.status).toBe(422);

    const otherUserRemap = await request(app)
      .post(`/upload/${upload.body.file_id}/remap`)
      .set('Authorization', otherUserAuthorization)
      .send({ column_mapping: { part_number: 'Code_X' } });
    const otherUserDelete = await request(app)
      .delete(`/upload/${upload.body.file_id}`)
      .set('Authorization', otherUserAuthorization);

    expect(otherUserRemap.status).toBe(404);
    expect(otherUserDelete.status).toBe(200);
    expect(otherUserDelete.body.cleared).toBe(false);

    const ownerRemap = await request(app)
      .post(`/upload/${upload.body.file_id}/remap`)
      .set('Authorization', authorization)
      .send({
        column_mapping: {
          part_number: 'Code_X',
          product_name: 'Title_Y',
          manufacturer: 'Maker_Z',
        },
      });
    expect(ownerRemap.status).toBe(200);

    const ownerDelete = await request(app)
      .delete(`/upload/${upload.body.file_id}`)
      .set('Authorization', authorization);
    expect(ownerDelete.body.cleared).toBe(true);
  });
});
