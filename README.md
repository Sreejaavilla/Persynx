# Persynx

Persynx is an application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, `.pdf`), extracting structured `ParsedItem` records, validating them with Zod, and preparing them for ERP synchronization.

---

## Current Development Status & Scope

### Implemented (Person B — Ingestion, Parsing & Upload UI)
- **Shared `ParsedItem` contract** ([types/parsed-item.ts](types/parsed-item.ts)): Five-field TypeScript interface and Zod schema (`part_number`, `product_name`, `manufacturer?`, `size?`, `source_row?`) shared across workspaces (`@persynx/types`).
- **Excel parser** ([backend/src/parsers/excelParser.ts](backend/src/parsers/excelParser.ts)): Modular `.xlsx`/`.xls` ingestion (`readSheet`, `detectHeaderRow`, `mapColumns`, `cleanRow`, `parseExcel`) with 20-row header scanning, alias matching, messy-layout handling, row cleaning, 1-based `source_row` tracking, row-level skip warnings, and manual remapping support.
- **PDF parser** ([backend/src/parsers/pdfParser.ts](backend/src/parsers/pdfParser.ts)): Heuristic text-layer PDF extraction via `pdf-parse` (with no LLM fallback) for tabular rows, key-value blocks, multi-line catalog cards, wrapped continuation lines, and space/comma-containing part numbers, emitting warnings when extraction is uncertain (see [Known PDF Limitations](#pdf-extraction-approach--known-limitations)).
- **File upload API** ([backend/src/routes/uploadRoutes.ts](backend/src/routes/uploadRoutes.ts), [backend/src/middleware/upload.ts](backend/src/middleware/upload.ts)): Express + Multer endpoints for uploading, magic-byte validating, remapping (`422` recovery), and deleting temporary files in `uploads/`.
- **Frontend UI** ([frontend/](frontend/)): Next.js + Tailwind CSS ingestion workspace with:
  - Protected `/upload` (rendered at `/`) redirecting unauthenticated or `401`/expired sessions to `/login`, plus header Logout control.
  - Live `/login` authenticating via Person A's `POST /api/v1/auth/login` (`accessToken` + user session storage).
  - Centralized API client (`frontend/src/lib/api.ts`) & session helper (`frontend/src/lib/auth.ts`) injecting `Authorization: Bearer <accessToken>` and mapping all upload/auth/network errors.
  - Full-dataset preview table (Part Number, Product Name, Manufacturer, Size, Source Row, Row Status, Item Status, Duplicate Detection, Warning Text) with scrolling, pagination, and filters.
  - Excel `422` column mapping panel + post-parse **Adjust Mapping** flow via `POST /upload/:fileId/remap` (callable multiple times before confirmation) and visible `DELETE /upload/:fileId` error handling.
  - Explicit-confirmation batch & duplicate integration (`POST /api/v1/batches`, `GET /api/v1/batches/:id`) triggered only when clicking **Confirm & Create Batch**, associating `EXACT`, `FUZZY` (+ score), and `NONE` results and `PENDING` status by composite key (`partNumber` + `sourceRow`).
- **Verified benchmark dataset & test suite** ([benchmark/](benchmark/), [backend/tests/](backend/tests/), [frontend/tests/](frontend/tests/)): 24 official-catalog-verified industrial products (SKF, Festo, Siemens) plus 4 near-duplicate formatting variations across clean Excel, messy Excel, selectable 2-page PDF, and `ground_truth.json`, 2 real-world AutomationDirect PDF samples, 31 backend Vitest tests, and 10 frontend Vitest tests.

### Planned / Integration Status (Person A — Persistence, Auth & Deduplication)
Person A's database, migrations, authentication routes (`/api/v1/auth/*`), and batch duplicate-checking routes (`/api/v1/batches/*`) live on `origin/feature/person-a-auth-batches` and require PostgreSQL; they are **not merged into `feature/person-b` yet**.

- **Frontend Integration**: The frontend is wired directly against Person A's inspected contracts (`POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/batches`, `GET /api/v1/batches/:id`) without mocking auth tokens or fabricating duplicate results.
- **Standalone Branch Behaviour**: When running solely against `feature/person-b`'s upload server without Person A's backend, `/login` and `/api/v1/batches` report the actual `404` / unreachable endpoint error rather than faking login or ERP matches.

---

## Repository Structure

```text
Persynx/
├── backend/                  # Express upload API, Excel/PDF parsers, Vitest tests (@persynx/backend)
│   ├── src/
│   │   ├── app.ts
│   │   ├── config.ts
│   │   ├── server.ts
│   │   ├── middleware/upload.ts
│   │   ├── parsers/
│   │   │   ├── excelParser.ts
│   │   │   ├── pdfParser.ts
│   │   │   ├── types.ts
│   │   │   └── validation.ts
│   │   ├── routes/uploadRoutes.ts
│   │   └── scripts/
│   └── tests/
│       ├── parsers.test.ts
│       └── uploadApi.test.ts
├── frontend/                 # Next.js + Tailwind CSS UI (@persynx/frontend)
│   ├── src/
│   │   ├── app/              # /, /upload, /login
│   │   ├── components/       # Header/Logout, FileDropzone, ColumnMappingPanel, ProductPreviewTable, WarningsAndErrorsPanel
│   │   └── lib/              # api.ts (central client), auth.ts (token session), batch.ts (item association), workflow.ts (explicit confirmation flow), types.ts
│   └── tests/
│       ├── apiAndBatch.test.ts
│       └── uploadWorkflow.test.ts
├── types/
│   └── parsed-item.ts        # Shared ParsedItem interface and ParsedItemSchema (@persynx/types)
├── docs/                     # Real-world PDF parser test notes
├── benchmark/                # Verified Day 2 Excel/PDF benchmarks, ground_truth.json, real-world PDFs
├── uploads/                  # Uploaded files at runtime (gitignored except .gitkeep)
├── .gitignore
├── README.md
└── package.json
```

---

## Tech Stack & Libraries

- **Language & Workspaces**: TypeScript, Node.js (>= 20), npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`)
- **Backend**: Express, Multer (`2.x`), `xlsx` (SheetJS), `pdf-parse` (`2.x`), Zod, `cors`, `dotenv`
- **Frontend**: Next.js (`15.x`), React (`19.x`), Tailwind CSS (`4.x`), `lucide-react`
- **Testing & Tooling**: Vitest, Supertest, `tsx`, `pdfkit` (benchmark PDF generation)

---

## Setup & Running Locally

### 1. Install dependencies and build shared types

```bash
npm install
npm run build:types
```

### 2. Environment variables & backend connection configuration

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

- **Backend (`backend/.env`)**:
  - `PORT` (`4000` default on `feature/person-b`; Person A's integrated backend uses `5000`)
  - `UPLOAD_DIR` (`../uploads`)
  - `MAX_UPLOAD_SIZE_MB` (`10`)
  - `CORS_ORIGIN` (`http://localhost:3000`)
- **Frontend (`frontend/.env.local`)**:
  - `NEXT_PUBLIC_API_URL` (required/defaulted: `http://localhost:4000` — base URL for `POST /upload`, `POST /upload/:fileId/remap`, `DELETE /upload/:fileId`).
  - `NEXT_PUBLIC_AUTH_API_URL` (optional override for Person A's auth & batch routes `/api/v1/auth/*` and `/api/v1/batches/*`; when unset, defaults to `NEXT_PUBLIC_API_URL`).

#### Connection modes
- **Single integrated backend** (e.g., merged branch with auth, batches, and upload on one Express app): set `NEXT_PUBLIC_API_URL=http://localhost:5000` and leave `NEXT_PUBLIC_AUTH_API_URL` empty.
- **Split local servers**: keep `NEXT_PUBLIC_API_URL=http://localhost:4000` for Person B's parser/upload server and set `NEXT_PUBLIC_AUTH_API_URL=http://localhost:5000` for Person A's auth/batch server.

### 3. Start backend and frontend

Run in two terminals from the repository root (`Persynx/`):

```bash
# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend UI (http://localhost:3000)
npm run dev:frontend
```

To build and run only the frontend in production mode:

```bash
npm run build:types
npm run typecheck --workspace=frontend
npm run build:frontend
npm run start:frontend
```

Full workspace production build:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## Frontend Workflow, Batch Integration & Known Limitations

### 1. Authentication & Route Protection (`/login` -> `/upload`)
- Unauthenticated visits to `/` or `/upload` check stored token presence and JWT `exp` (`frontend/src/lib/auth.ts`) and redirect to `/login`.
- `/login` submits `{ email, password }` to Person A's `POST /api/v1/auth/login`, stores the returned `accessToken` + `user`, handles loading states, `401 INVALID_CREDENTIALS`, and network/404 errors clearly, and redirects to `/upload`.
- The centralized client (`frontend/src/lib/api.ts`) injects `Authorization: Bearer <accessToken>` on protected API calls and automatically clears the token + redirects to `/login?reason=expired` on HTTP `401`.
- **Logout** in the header clears stored session credentials and redirects to `/login`.

### 2. Upload, Manual Mapping & Preview (`/upload`)
- Upload and parsing happen first: drag-and-drop or file picker uploads `.xlsx`, `.xls`, and `.pdf` (10 MB limit) to `POST /upload` with live XHR progress and displays the parsed preview without creating any batch.
- Displays mapped, human-readable errors for `NO_FILE`, `EMPTY_FILE`, `UNSUPPORTED_FILE_TYPE`, `INVALID_FILE_CONTENT`, `FILE_TOO_LARGE`, `MISSING_REQUIRED_COLUMNS`, `UPLOAD_NOT_FOUND`, and network failures.
- When `POST /upload` returns HTTP `422 MISSING_REQUIRED_COLUMNS`, the mapping panel opens with pre-filled `mapping_suggestions` and sends user edits to `POST /upload/:fileId/remap` without re-uploading. After successful Excel parsing, users can click **Adjust Mapping** and remap as many times as needed — remapping only updates the preview and never creates a batch.
- **Parsed Product Preview** shows all parsed rows (scrollable + configurable `All / 25 / 50` view), Total / Valid / Invalid / Duplicate counts above the table, status text badges, and inline `Warning Text`.
- **Clear Upload** calls `DELETE /upload/:fileId`, surfaces server deletion errors visibly if the request fails, and clears preview state once deleted.

### 3. Batch Creation & Duplicate Detection Integration (Phase 2)
- Batch creation does **not** run automatically during upload, parsing, preview rendering, page reload, or column remapping.
- Only after the user reviews the final parsed data/mapping and explicitly clicks **Confirm & Create Batch** (`frontend/src/lib/workflow.ts`) does the frontend call `POST /api/v1/batches` with `{ filename, items }` (plus an `Idempotency-Key` UUID header), store `batch.id`, and retrieve persisted details from `GET /api/v1/batches/:id`.
- A synchronous single-flight lock + disabled loading state prevent accidental repeated batch creation from double-clicks, and mapping changes are locked once the batch is persisted.
- If batch creation fails, the parsed preview remains available with a readable error alert and a **Retry Create Batch** button (reusing the same `Idempotency-Key` for the confirmed data).
- Returned `BatchItemRecord` entries are matched back to preview rows by composite keys (`(part_number, source_row, product_name)` -> `(part_number, source_row)` -> `(part_number, product_name)`) in `frontend/src/lib/batch.ts` without assuming array ordering.
- Each synced row displays its processing `Item Status` (`PENDING` on creation) separately from `Duplicate Detection` (`EXACT`, `FUZZY` with percentage score, or `NONE`) and the matched ERP identifier/product details.

### 4. Known Frontend & Integration Limitations
- **Person A backend not on `feature/person-b`**: `/api/v1/auth/*` and `/api/v1/batches/*` reside on `origin/feature/person-a-auth-batches` and require PostgreSQL; when running only `feature/person-b`, login/batch requests report the HTTP `404` or unreachable endpoint error honestly without mocking auth or duplicate results.
- **Matched ERP label detail**: Person A's current `POST /api/v1/batches` and `GET /api/v1/batches/:id` queries return `matchedErpId` (UUID), `matchScore`, and `matchClassification` without joining `matchedErp { partNumber, productName }`, so the UI renders `ERP ID: <uuid>` until Person A expands the Prisma `select` to include `matchedErp`.
- **Remapping & session limits**: Excel column remapping is Excel-only; the backend upload `file_id` registry is in memory (cleared on restart or after 1 hour); Person A's batch endpoint limits submissions to 250 items per batch.
- **Client-side token gate**: Route protection enforces client-side JWT presence + `exp` check plus server `401` enforcement via `/api/v1/auth/me` and protected API routes (Next.js edge middleware does not hold server-side cookies).

---

## How Upload & Parsing Work

1. **Upload**: The user drops or selects a file on `/upload` (or posts `multipart/form-data` with field `file` to `POST /upload`).
2. **File checks**: Multer validates extension (`.xlsx`, `.xls`, `.pdf` — `.csv` is not supported), MIME type (returning HTTP `415` on unsupported extension or invalid MIME), and file size (`10 MB` default via `MAX_UPLOAD_SIZE_MB`, returning HTTP `413` if exceeded), stores a generated timestamp+UUID filename in `uploads/` while keeping `filename` (the sanitized original filename) as metadata, and verifies binary magic bytes (ZIP for `.xlsx`, OLE2/XML for `.xls`, `%PDF-` for `.pdf`). Missing, empty, or spoofed/malformed files return HTTP `400` and temporary files are deleted immediately.
3. **Parsing**:
   - Excel files run through `parseExcel(file, options)`. If required columns (`part_number`, `product_name`) cannot be auto-mapped, the API returns HTTP `422` (`MISSING_REQUIRED_COLUMNS`) with `available_columns`, `missing_fields`, `detected_header_row`, `mapping_suggestions`, and a `file_id` so the user can map columns and call `POST /upload/:fileId/remap`.
   - PDF files run through `parsePdf(file)`.
4. **Validation & consistent preview response**: Every extracted record is validated with `ParsedItemSchema` (`types/parsed-item.ts`). Both Excel and PDF return the same `ParsedItem` shape and consistent `snake_case` response fields: `items`, `preview` (first 10 items), `preview_rows` (with `VALID` / `WARNING` / `INVALID` status and optional reserved `duplicate_flag`, `matched_erp_id`, `match_score` fields for Person A's future duplicate checker), `total_items`, `warnings`, `file_type`, `filename`, `mapping_suggestions`, and `validation_errors`.
5. **Cleanup**: Clicking **Clear Upload** calls `DELETE /upload/:fileId` to delete the temporary file from `uploads/`.

### Available Backend Endpoints

- `GET /health` — Service health check
- `POST /upload` — Upload and parse `.xlsx`, `.xls`, or `.pdf` (accepts optional `column_mapping` JSON and `sheet_name`)
- `POST /upload/:fileId/remap` — Re-parse an uploaded Excel file using user-selected `column_mapping`
- `DELETE /upload/:fileId` — Remove an uploaded file from `uploads/`

#### Example Successful `POST /upload` Response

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

#### Upload API Error Codes

| `code` | `status` | `when it happens` |
|---|---|---|
| `NO_FILE` | `400` | `POST /upload` receives no file in the `file` form field. |
| `EMPTY_FILE` | `400` | Uploaded file is 0 bytes, or an Excel sheet / scanned PDF has no extractable text or rows. |
| `UNSUPPORTED_FILE_TYPE` | `415` | Uploaded file extension is not `.xlsx`, `.xls`, or `.pdf`. |
| `INVALID_FILE_CONTENT` | `400` | Binary magic bytes do not match the declared `.xlsx`, `.xls`, or `.pdf` extension. |
| `FILE_TOO_LARGE` | `413` | Uploaded file exceeds `MAX_UPLOAD_SIZE_MB` (`10 MB` default). |
| `MISSING_REQUIRED_COLUMNS` | `422` | Excel required columns (`part_number` or `product_name`) could not be auto-mapped (`available_columns` and `file_id` returned for remapping). |
| `UPLOAD_NOT_FOUND` | `404` | `POST /upload/:fileId/remap` references an unknown, deleted, expired, or restart-cleared `file_id`. |

#### Upload API Limitations

- **Remapping is Excel-only**: `POST /upload/:fileId/remap` returns HTTP `400` (`REMAP_NOT_SUPPORTED`) for PDF files.
- **In-memory `file_id` registry**: Active upload metadata is stored in memory and is lost after a backend restart.
- **On-demand 1-hour file cleanup**: Stale files in `uploads/` older than 1 hour are deleted safely on router startup and before each new upload (never deleting `.gitkeep` or active uploads), rather than via a background cron timer while idle.

---

## Excel Parser Architecture & Behaviour

The Excel ingestion pipeline in [backend/src/parsers/excelParser.ts](backend/src/parsers/excelParser.ts) supports `.xlsx` (OOXML/ZIP) and `.xls` (BIFF8 / XML) spreadsheets, reading the first worksheet by default (`sheetName` override supported):

1. **Sheet Reading (`readSheet`)**: Validates non-empty buffers and file signatures, reads the target worksheet as a 2D array with `blankrows: true` and `raw: true` so 1-based Excel row positions are preserved accurately, and throws `EmptyFileError` or `MalformedFileError` on unreadable/empty workbooks.
2. **Header Detection (`detectHeaderRow`)**: Scans up to the first 20 rows, skips blank rows and wide merged title banners, compares header cells case-insensitively after trimming whitespace, scores rows by recognized field coverage, and requires at least two recognized fields including a `part_number` column. Handles both canonical row-1 headers and messy spreadsheets with banners/group headers above the table (e.g., row 5 in `benchmark_products_messy.xlsx`).
3. **Column Mapping (`mapColumns`)**: Maps recognized headers to `ParsedItem` fields and ignores unknown columns such as `Stock Status`, `Warehouse Bin`, `Notes`, and `Price`. Throws `MissingColumnsError` when required `part_number` or `product_name` columns cannot be mapped (unless supplied via `manualMapping`).
4. **Row Cleaning & `source_row` Tracking (`cleanRow`)**:
   - Trims leading/trailing whitespace and collapses repeated internal spaces.
   - Converts numeric cell values to strings.
   - Skips completely blank or whitespace-only rows while preserving exact 1-based Excel row numbers in `source_row`.
   - Converts empty optional fields (`manufacturer`, `size`) to `undefined` without guessing.
   - **Preserves part-number formatting verbatim**: spaces, hyphens, and casing (e.g., `6205 2RSH`, `6205-2RSH`, `dsbc 50 100 ppva n3`) are not stripped or normalized during parsing.
5. **Zod Validation & Row Warnings (`validateParsedRecords`)**: Validates every row against `ParsedItemSchema` (`types/parsed-item.ts`). Rows missing `part_number` or failing `ParsedItem` validation are excluded from `items` and reported in both `validation_errors` and `warnings` (e.g., `Row 3 skipped: missing part number.`).

### Supported Excel Column Aliases

- **Part Number** (`part_number`, required): `Part Number`, `Part No`, `Part #`, `PN`, `P/N`, `SKU`, `Item Code`, `Item No`, `Item Number`, `Catalog No`, `Catalog Number`, `Cat No`, `MPN`, `Model`, `Model No`, `Model Number`, `Product Code`, `Article No`, `Article Number`, `Order Code`, `Material No`, `Material Number`, `Ref No`
- **Product Name** (`product_name`, required): `Product Name`, `Name`, `Item`, `Description`, `Product Description`, `Item Description`, `Item Name`, `Title`, `Desc`, `Part Name`, `Material Description`, `Component Name`
- **Manufacturer** (`manufacturer`, optional): `Manufacturer`, `Brand`, `Mfg`, `Mfr`, `Make`, `Vendor`, `Supplier`, `OEM`, `Producer`, `Company`, `Brand Name`, `Manufacturer Name`
- **Size** (`size`, optional): `Size`, `Dimensions`, `Dimension`, `Spec`, `Specification`, `Specifications`, `Size / Spec`, `Dimensions / Spec`, `Technical Spec`, `Rating`, `Capacity`

---

## PDF Extraction Approach & Known Limitations

- `parsePdf` extracts text per page using `pdf-parse` with deterministic rules and heuristics (**no LLM fallback is implemented**). It cleans repeated running headers/footers on pages 2+, page numbers, URLs, and blank lines, splits tabular rows on tabs, pipes, or 2+ spaces, preserves space-separated and comma-containing SKUs without normalizing them, handles 3-column rows with empty `Size`, merges wrapped continuation lines, and leaves missing fields `undefined` rather than guessing.
- **Scope of 100% PDF accuracy**: The **28/28 (100%)** PDF accuracy result applies to our generated benchmark catalog (`benchmark/benchmark_products.pdf`) only. The two real-world AutomationDirect PDFs in `benchmark/real-world/` were tested for parsing, target product extraction, and ensuring no fields were fabricated (e.g., prices not treated as names and unstated manufacturers left `undefined`), and were **not** independently verified for 100% accuracy across every line.
- **No OCR**: Scanned or image-only PDFs have no text layer and fail with `EMPTY_FILE`.
- **Complex datasheet layouts**: Pinout tables, diagram callouts, and numeric matrices can produce partial rows or miss items embedded in graphics (see [docs/real-world-pdf-testing.md](docs/real-world-pdf-testing.md)).
- **Unknown manufacturers**: If an OEM name is not in the parser's built-in list, `manufacturer` remains `undefined`.

---

## Benchmark & Test Results

The [benchmark/](benchmark/) dataset contains **24 manufacturer-verified industrial products** (SKF, Festo, Siemens) plus **4 near-duplicate formatting variations** (**28 rows total** in Excel/PDF, with 3 intentionally empty `Size` cells), documented with official source URLs in [benchmark/README.md](benchmark/README.md).

### Observed Benchmark Results (Current)

| File | Ground-Truth Match | Total Rows Parsed | Header Row | Zod Validation | Notes |
|---|---|---|---|---|---|
| `benchmark/benchmark_products_messy.xlsx` | **24/24** | **28/28** | Row `5` | **28/28** pass `ParsedItemSchema` | Merged banners, alt headers (`SKU`, `Description`, `Brand`, `Dimensions`), extra cols, blank rows, trimmed whitespace |
| `benchmark/benchmark_products.xlsx` | **24/24** | **28/28** | Row `1` | **28/28** pass `ParsedItemSchema` | Exact `source_row` `2`–`25` + 4 formatting variations on `26`–`29`; 3 empty `Size` cells -> `undefined` |
| `benchmark/benchmark_products.pdf` | **24/24** | **28/28 (100%)** | N/A | **28/28** pass `ParsedItemSchema` | Generated benchmark PDF only (`source_row` pages `1`–`2`, 3 empty `Size` -> `undefined`, 4 formatting variants intact) |

### Running Tests & Type Checks

```bash
# Run backend parser and upload API test suite (Vitest)
npm test

# Run frontend auth, API client, and batch association tests (Vitest)
npm run test --workspace=frontend

# Typecheck backend and frontend workspaces
npm run typecheck --workspace=backend
npm run typecheck --workspace=frontend

# Measure parsing accuracy against benchmark/ground_truth.json
npm run measure:accuracy
```

**Latest `npm test` status (`31 passed, 0 failed` across 31 backend tests; `10 passed, 0 failed` across 10 frontend tests):**
- **Frontend Auth, Client, Batch & Workflow (`frontend/tests/apiAndBatch.test.ts`, `frontend/tests/uploadWorkflow.test.ts`)**: **10/10 passed** (JWT expiration & clearing, `POST /api/v1/auth/login` + `401` handling, `Authorization: Bearer` injection + `401` session reset/redirect, `DELETE`/remap error formatting across all 7 error codes, composite-key batch association, explicit-confirmation-only batch creation, multi-remap without creating batches, double-click prevention, failure preview preservation/retry, and PDF flow).
- **Excel Parser (`backend/tests/parsers.test.ts`)**: **12/12 passed** (messy & clean benchmarks, `.xls` BIFF8, blank rows, empty optional fields, duplicate warnings, empty/malformed files, missing/row-21+ headers, alternate aliases, numeric cells, space collapsing, part-number preservation, missing `part_number` warnings, and `readSheet`/`detectHeaderRow`/`mapColumns`/`cleanRow` helpers).
- **PDF Parser (`backend/tests/parsers.test.ts`)**: **8/8 passed** (generated benchmark PDF `28/28` with page numbers & Zod validation, both real-world AutomationDirect PDFs tested for parsing and no fabricated fields, pipe/multi-space splitting, 3-column rows, space/comma SKUs, wrapped continuation merging, page/line invalid-row warnings, and empty/malformed PDFs).
- **Zod Validation (`backend/tests/parsers.test.ts`)**: **2/2 passed**.
- **File Upload API (`backend/tests/uploadApi.test.ts`)**: **9/9 passed** (`POST /upload` on clean `.xlsx`, valid `.xls` BIFF8 fixture, and benchmark PDF `28/28` with consistent `ParsedItem` & preview fields, path traversal sanitization, `422` missing-fields + remap flow, `DELETE /upload/:fileId` disk deletion + `404` on subsequent request, 1-hour stale-file cleanup, `415` unsupported extension/MIME rejection, `400` missing/empty/spoofed magic-byte rejection, and `413` file-size limits).
