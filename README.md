# Persynx

Persynx is a web application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, and `.pdf`), parsing and validating product records with Zod, persisting authenticated batches in PostgreSQL, and classifying duplicate items against ERP product records (`EXACT`, `FUZZY`, `NONE`).

---

## Integrated Architecture & Team Ownership

Persynx combines three TypeScript npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`):

| Area | Owner | Modules / Scope |
|---|---|---|
| **Shared Contract** | Shared | `types/parsed-item.ts` (`ParsedItem`, `ParsedItemSchema` Zod 4 schema) |
| **Auth, DB, Batches & Duplicate Classification** | **Person A** | PostgreSQL 16 + Prisma 7 (`backend/prisma/`), JWT auth (`/api/v1/auth/*`), owner-scoped upload authorization (`backend/src/middleware/auth.ts`), batch persistence (`/api/v1/batches`, `/api/v1/batches/:id`), part-number normalization, duplicate classification (`EXACT` / `FUZZY` / `NONE`), 40 seeded mock ERP products (`backend/src/seeds/mockErpProducts.ts`), `AuthProvider` (`frontend/src/components/AuthProvider.tsx`) |
| **Parsers, Upload API, Benchmarks & Ingestion UI** | **Person B** | Excel & PDF parsers (`excelParser.ts`, `pdfParser.ts`), Multer magic-byte validation & 1-hour stale-file cleanup (`upload.ts`, `uploadRoutes.ts`), verified OEM benchmark & accuracy script (`benchmark/`), Next.js `/login` & protected `/upload` workspace, manual remapping (`422` + `Adjust Mapping`), explicit-confirmation batch workflow (`workflow.ts`, `batch.ts`), `ProductPreviewTable` & frontend Vitest suite |

---

## Repository Structure

```text
Persynx/
├── backend/                     # Express 5 API, Prisma 7 PostgreSQL layer, parsers & tests
│   ├── prisma/
│   │   ├── schema.prisma        # User, Batch, BatchItem, ErpProduct models
│   │   └── migrations/          # Committed Prisma migrations
│   ├── prisma.config.ts
│   ├── src/
│   │   ├── app.ts               # Integrated Express app (/health, /api/v1/auth, /api/v1/batches, /upload)
│   │   ├── server.ts            # Startup on PORT (5000 default)
│   │   ├── config/              # env.ts (Zod env validation), prisma.ts
│   │   ├── auth/                # Password hashing (bcryptjs) & JWT (HS256)
│   │   ├── middleware/          # auth.ts (Bearer auth), errorHandler.ts, upload.ts (Multer + cleanup)
│   │   ├── parsers/             # excelParser.ts, pdfParser.ts, types.ts, validation.ts
│   │   ├── routes/              # auth.routes.ts, batches.routes.ts, health.routes.ts, uploadRoutes.ts
│   │   ├── seeds/               # mockErpProducts.ts (40 mock ERP items), seedMockErpProducts.ts
│   │   ├── services/            # partNumberNormalization.ts, duplicateClassification.ts
│   │   └── scripts/             # benchmark generation, accuracy measurement, ERP seed CLI
│   └── tests/                   # authApi, batchesApi, duplicateClassification, erpSeed, normalization, parsers, uploadApi
├── frontend/                    # Next.js 15 + React 19 + Tailwind CSS 4 UI
│   ├── src/
│   │   ├── app/                 # /, /upload (protected), /login
│   │   ├── components/          # AuthProvider, AppHeader, FileDropzone, ColumnMappingPanel, ProductPreviewTable, WarningsAndErrorsPanel
│   │   └── lib/                 # api.ts (centralized Bearer/XHR client), batch.ts, workflow.ts, types.ts
│   └── tests/                   # apiAndBatch.test.ts, uploadWorkflow.test.ts
├── types/                       # Shared @persynx/types contract
├── benchmark/                   # 24 OEM-verified products + 4 formatting variants, real-world PDFs
├── Person_B/                    # Person B architecture docs & Day 1–6 progress reports
├── docs/                        # Real-world PDF parser testing notes
├── docker-compose.yml           # PostgreSQL 16 service
└── package.json                 # Workspace root scripts
```

---

## Tech Stack

- **Language & Workspaces:** TypeScript, Node.js (>= 20), npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`)
- **Backend & DB:** Express 5, PostgreSQL 16, Prisma 7 (`@prisma/adapter-pg`), Zod 4, Multer 2, SheetJS (`xlsx`), `pdf-parse`, `bcryptjs`, `jsonwebtoken`
- **Frontend:** Next.js 15, React 19, Tailwind CSS 4, `lucide-react`
- **Testing & Tooling:** Vitest, Supertest, `tsx`, `pdfkit`

---

## Setup, Environment & Database

Commands below run from the repository root (`Persynx/`):

### 1. Install dependencies and configure environment files

```powershell
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Create a root `.env` file for `docker-compose.yml` matching the credentials used in `backend\.env`:

```dotenv
POSTGRES_USER=<LOCAL_POSTGRES_USER>
POSTGRES_PASSWORD=<LOCAL_POSTGRES_PASSWORD>
POSTGRES_DB=<LOCAL_POSTGRES_DB>
POSTGRES_PORT=5434
```

Required environment variables:
- **`backend\.env`** (from `backend\.env.example`):
  - `NODE_ENV` (`development`)
  - `PORT` (`5000`)
  - `CORS_ORIGIN` (`http://localhost:3000`)
  - `UPLOAD_DIR` (`../uploads`)
  - `MAX_UPLOAD_SIZE_MB` (`10`)
  - `DATABASE_URL` (`postgresql://...` pointing to PostgreSQL on port `5434`)
  - `JWT_SECRET` (random secret, minimum 32 characters)
  - `JWT_EXPIRES_IN` (`15m`)
- **`frontend\.env.local`** (from `frontend\.env.example`):
  - `NEXT_PUBLIC_API_URL` (`http://localhost:5000`)
  - `NEXT_PUBLIC_AUTH_API_URL` (optional override; defaults to `NEXT_PUBLIC_API_URL`)

### 2. Start PostgreSQL, generate Prisma client, and apply migrations

```bash
docker compose up -d
npm run build:types
npm run prisma:generate
npm run prisma:migrate:deploy --workspace=backend
```

For local development when adding migrations, run `npm run prisma:migrate:dev --workspace=backend`. Do not use `prisma db push` in place of project migrations.

### 3. Seed mock ERP products

```bash
npm run seed:erp --workspace=backend
```

Inserts **40** deterministic mock ERP products (`backend/src/seeds/mockErpProducts.ts`) using `skipDuplicates: true` for safe re-runs.

### 4. Run backend and frontend

```bash
# Terminal 1 — Integrated Backend API (http://localhost:5000)
npm run dev:backend

# Terminal 2 — Next.js Frontend (http://localhost:3000)
npm run dev:frontend
```

Production build & start:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## Authentication & Token Model

- `POST /api/v1/auth/register` accepts `{ name, email, password (min 12) }` and returns `{ success: true, accessToken, user }`.
- `POST /api/v1/auth/login` accepts `{ email, password }` and returns `{ success: true, accessToken, user }`.
- `GET /api/v1/auth/me` requires `Authorization: Bearer <accessToken>` and returns the authenticated user profile.
- **In-memory `AuthProvider`**: The frontend stores `accessToken` and `user` solely in React `AuthProvider` state (no `localStorage`). Reloading the browser tab clears the in-memory session and redirects to `/login`. Any HTTP `401` response clears `AuthProvider` state and redirects to `/login`.
- Upload routes (`POST /upload`, `POST /upload/:fileId/remap`, `DELETE /upload/:fileId`) and batch routes (`POST /api/v1/batches`, `GET /api/v1/batches/:id`) all require `Authorization: Bearer <accessToken>` and enforce owner scoping (`ownerId` / `createdById`).

---

## Upload, Remapping, Explicit Batch Confirmation & Duplicate Detection

1. **Upload & Parse (`POST /upload` or `POST /api/v1/upload`):**
   - Accepts `.xlsx`, `.xls`, and `.pdf` up to 10 MB via Multer; validates extension & MIME (`415`), size limit (`413`), empty files and binary magic bytes (`400`), associates the active upload session with the authenticated `ownerId`, and runs 1-hour stale-file cleanup on router startup and before each upload.
   - Excel parses through `parseExcel`; PDF parses through `parsePdf` (`ParsedItemSchema` validated).
   - **No batch is created during upload, parsing, or preview rendering.**
2. **Manual Column Remapping (`POST /upload/:fileId/remap`):**
   - If required Excel columns (`part_number`, `product_name`) are missing, the API returns HTTP `422 MISSING_REQUIRED_COLUMNS` with `available_columns`, `missing_fields`, `detected_header_row`, and `mapping_suggestions`.
   - Operators can also click **Adjust Mapping** after a successful Excel parse and remap columns **as many times as needed** via `POST /upload/:fileId/remap` without re-uploading. Remapping updates only the parsed preview and **never creates a batch**.
3. **Explicit Batch Confirmation (`POST /api/v1/batches` -> `GET /api/v1/batches/:id`):**
   - Operators review all parsed items and click **Confirm & Create Batch**.
   - **250-item limit guard:** If valid parsed items exceed `250`, **Confirm & Create Batch** is disabled with an explicit warning and items are never truncated.
   - **Double-click & retry safety:** A synchronous single-flight lock + disabled loading button prevents duplicate submissions; one `Idempotency-Key` UUID is reused if retrying a failed batch request, preserving the parsed preview on failure.
4. **Duplicate Detection Display:**
   - Retrieved `BatchItem` records are matched back to preview rows by composite keys (`partNumber`, `sourceRow`, `productName`) via `frontend/src/lib/batch.ts` without assuming identical array ordering.
   - The preview table separates parser **Row Status** (`VALID` / `WARNING` / `INVALID`), processing **Item Status** (`PENDING`), and **Duplicate Detection** (`EXACT`, `FUZZY` + score, `NONE`, and `matchedErpId`).

### Example Successful `POST /upload` Response

```json
{
  "success": true,
  "file_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "filename": "benchmark_products.xlsx",
  "file_type": "excel",
  "total_items": 28,
  "valid_items": 28,
  "invalid_items": 0,
  "items": [
    {
      "part_number": "6205-2RSH",
      "product_name": "Deep groove ball bearing",
      "manufacturer": "SKF",
      "size": "25x52x15 mm",
      "source_row": 2
    }
  ],
  "preview": [
    {
      "part_number": "6205-2RSH",
      "product_name": "Deep groove ball bearing",
      "manufacturer": "SKF",
      "size": "25x52x15 mm",
      "source_row": 2
    }
  ],
  "preview_rows": [
    {
      "row_index": 1,
      "source_row": 2,
      "part_number": "6205-2RSH",
      "product_name": "Deep groove ball bearing",
      "manufacturer": "SKF",
      "size": "25x52x15 mm",
      "validation_status": "VALID",
      "validation_messages": []
    }
  ],
  "mapping_suggestions": {
    "part_number": { "suggested_column": "Part Number", "confidence": 1, "matched_alias": "part number" },
    "product_name": { "suggested_column": "Product Name", "confidence": 1, "matched_alias": "product name" },
    "manufacturer": { "suggested_column": "Manufacturer", "confidence": 1, "matched_alias": "manufacturer" },
    "size": { "suggested_column": "Size", "confidence": 1, "matched_alias": "size" }
  },
  "available_columns": ["Part Number", "Product Name", "Manufacturer", "Size"],
  "detected_header_row": 1,
  "warnings": [],
  "validation_errors": []
}
```

### Upload API Error Codes

| `code` | `status` | `when it happens` |
|---|---|---|
| `UNAUTHORIZED` | `401` | Missing, tampered, or expired `Authorization: Bearer` token on upload or batch endpoints. |
| `NO_FILE` | `400` | `POST /upload` receives no file in the `file` form field. |
| `EMPTY_FILE` | `400` | Uploaded file is 0 bytes, or an Excel sheet / scanned PDF has no extractable text or rows. |
| `UNSUPPORTED_FILE_TYPE` | `415` | Uploaded file extension is not `.xlsx`, `.xls`, or `.pdf`. |
| `INVALID_FILE_CONTENT` | `400` | Binary magic bytes do not match the declared `.xlsx`, `.xls`, or `.pdf` extension. |
| `FILE_TOO_LARGE` | `413` | Uploaded file exceeds `MAX_UPLOAD_SIZE_MB` (`10 MB` default). |
| `MISSING_REQUIRED_COLUMNS` | `422` | Excel required columns (`part_number` or `product_name`) could not be auto-mapped (`available_columns` and `file_id` returned for remapping). |
| `UPLOAD_NOT_FOUND` | `404` | `POST /upload/:fileId/remap` references an unknown, deleted, cross-user, expired, or restart-cleared `file_id`. |

---

## Benchmarks, Tests & Verification

```bash
# Typecheck shared types, backend, and frontend
npm run typecheck --workspace=backend
npm run typecheck --workspace=frontend

# Build workspaces
npm run build:types
npm run build:backend
npm run build:frontend

# Run complete backend and frontend test suites
npm test
npm run test --workspace=frontend

# Measure benchmark accuracy against benchmark/ground_truth.json
npm run measure:accuracy
```

### Observed Benchmark Results (`npm run measure:accuracy`)

| File | Ground-Truth Match | Total Rows Parsed | Header Row | Zod Validation | Notes |
|---|---|---|---|---|---|
| `benchmark/benchmark_products_messy.xlsx` | **24/24 (100.0%)** | **28/28** | Row `5` | **28/28** pass `ParsedItemSchema` | Merged banners, alt headers (`SKU`, `Description`, `Brand`, `Dimensions`), extra cols, blank rows |
| `benchmark/benchmark_products.xlsx` | **24/24 (100.0%)** | **28/28** | Row `1` | **28/28** pass `ParsedItemSchema` | Exact `source_row` `2`–`25` + 4 formatting variations on `26`–`29`; 3 empty `Size` -> `undefined` |
| `benchmark/benchmark_products.pdf` | **24/24 (100.0%)** | **28/28 (100%)** | N/A | **28/28** pass `ParsedItemSchema` | Generated benchmark PDF only (`source_row` pages `1`–`2`, 3 empty `Size` -> `undefined`, no LLM fallback) |

- **Real-world PDFs (`benchmark/real-world/`):** Both AutomationDirect PDFs (`automationdirect_click_analog_io.pdf` — 65 valid items, `automationdirect_p2_io.pdf` — 7 valid items) pass parsing tests without fabricating missing OEM/price fields; they were not independently audited for 100% line-by-line recall.

### Verified Automated Test Suites
- `npm test` builds the shared types and generates the Prisma client before running Vitest. Backend tests use mocked Prisma clients and a reserved, non-routable test database URL; they do not require PostgreSQL and never use `backend\.env`.
- **Backend (`npm test`, 7 files, 77 passed, 0 failed):**
  - `tests/partNumberNormalization.test.ts` (**5/5**)
  - `tests/erpSeed.test.ts` (**3/3** — validates 40 mock ERP seed products)
  - `tests/duplicateClassification.test.ts` (**15/15**)
  - `tests/batchesApi.test.ts` (**11/11**)
  - `tests/uploadApi.test.ts` (**12/12** — auth `401`, cross-user isolation, clean Excel, PDF consistency, `.xls` fixture, `422` remap, `DELETE`->`404`, `415`/`400`/`413`, 1-hour cleanup)
  - `tests/parsers.test.ts` (**22/22** — Excel, PDF, and Zod validation)
  - `tests/authApi.test.ts` (**9/9**)
- **Frontend (`npm run test --workspace=frontend`, 2 files, 9 passed, 0 failed):**
  - `tests/apiAndBatch.test.ts` (**3/3** — Bearer token attachment + `401` unauthorized handler, `DELETE`/remap errors & 7 upload codes, composite-key batch association)
  - `tests/uploadWorkflow.test.ts` (**6/6** — explicit batch confirmation, multi-remap without creating batches, double-click lock, preview preservation/Idempotency-Key retry on failure, PDF workflow, `>250`-item batch limit guard, duplicate detection table rendering)

---

## Known Limitations

- **Matched ERP display details:** Person A's `POST /api/v1/batches` and `GET /api/v1/batches/:id` currently select `matchedErpId` (UUID), `matchScore`, and `matchClassification` without joining `matchedErp { partNumber, productName }`; the preview table displays `ERP ID: <uuid>` until Person A expands the Prisma `select` with team approval.
- **`source_row` vs `sourcePage` mapping:** `batches.routes.ts` writes `ParsedItem.source_row` directly into `BatchItem.sourceRow` and leaves `BatchItem.sourcePage` `null` (even for PDFs, where `pdfParser` sets `source_row` to the 1-based page number) until a unified `sourcePage` mapping is agreed upon.
- **250-item batch ceiling:** `POST /api/v1/batches` allows up to 250 items per batch; the frontend disables batch confirmation and warns users rather than truncating oversized files.
- **In-memory auth & upload sessions:** Access tokens reside only in React memory (reloading the tab clears the session), and active upload `file_id` sessions reside in backend memory (cleared on restart or after 1 hour).
- **Mock ERP catalog & no OCR:** Duplicate checks compare against the 40 seeded mock ERP products (plus the user's prior batches) with no external ERP write-back, and scanned/image-only PDFs without a text layer fail cleanly with `EMPTY_FILE`.
