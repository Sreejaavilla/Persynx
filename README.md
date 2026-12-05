# Persynx

Persynx is an application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, `.pdf`), extracting structured `ParsedItem` records, validating them with Zod, and preparing them for ERP synchronization.

---

## Current Development Status & Scope

### Implemented (Person B — Ingestion, Parsing & Upload UI)
- **Shared `ParsedItem` contract** ([types/parsed-item.ts](types/parsed-item.ts)): Five-field TypeScript interface and Zod schema (`part_number`, `product_name`, `manufacturer?`, `size?`, `source_row?`) shared across workspaces (`@persynx/types`).
- **Excel parser** ([backend/src/parsers/excelParser.ts](backend/src/parsers/excelParser.ts)): Modular `.xlsx`/`.xls` ingestion (`readSheet`, `detectHeaderRow`, `mapColumns`, `cleanRow`, `parseExcel`) with 20-row header scanning, alias matching, messy-layout handling, row cleaning, 1-based `source_row` tracking, row-level skip warnings, and manual remapping support.
- **Baseline PDF parser** ([backend/src/parsers/pdfParser.ts](backend/src/parsers/pdfParser.ts)): Text-layer PDF extraction via `pdf-parse` for tabular rows, key-value blocks, and catalog cards, with confidence/missing-field warnings (see [Known PDF Limitations](#pdf-extraction-approach--known-limitations)).
- **File upload API** ([backend/src/routes/uploadRoutes.ts](backend/src/routes/uploadRoutes.ts), [backend/src/middleware/upload.ts](backend/src/middleware/upload.ts)): Express + Multer endpoints for uploading, magic-byte validating, remapping (`422` recovery), and deleting temporary files in `uploads/`.
- **Frontend UI** ([frontend/](frontend/)): Next.js + Tailwind CSS workspace at `/upload` (rendered at `/`) with drag-and-drop selection, upload progress, manual Excel column-mapping dropdowns, warnings/errors panel, product preview table, and a `/login` UI shell ready for backend auth integration.
- **Verified benchmark dataset & test suite** ([benchmark/](benchmark/), [backend/tests/](backend/tests/)): 24 official-catalog-verified industrial products (SKF, Festo, Siemens) plus 4 near-duplicate formatting variations across clean Excel, messy Excel, selectable 2-page PDF, and `ground_truth.json`, along with 2 real-world AutomationDirect PDF samples and 26 Vitest tests.

### Planned / Pending Integration (Person A — Persistence, Auth & Deduplication)
Person A owns the database, migrations, authentication backend, ERP product catalog records, batch persistence, and duplicate normalization/checking. Those modules are not yet in this repository.

- **Authentication (`/login`)**: Renders the operator sign-in form and explicitly reports that backend authentication integration (`NEXT_PUBLIC_AUTH_API_URL`) is pending; it does not fake login or issue mock tokens.
- **Batch persistence (`batch_items`) & duplicate checking**: `POST /upload` parses and validates items locally without writing to a database or fabricating ERP duplicate-check results. Part-number normalization (`6205 2RSH` vs `6205-2RSH`) is intentionally deferred to Person A's duplicate checker.
- **PDF parser refinements**: Handling space-separated and comma-containing part numbers in PDF text extraction (see benchmark status below).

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
│   └── src/
│       ├── app/              # /, /upload, /login
│       ├── components/
│       └── lib/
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

### 2. Optional environment files

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

- `backend/.env`: `PORT` (`4000`), `UPLOAD_DIR` (`../uploads`), `MAX_UPLOAD_SIZE_MB` (`10`), `CORS_ORIGIN` (`http://localhost:3000`)
- `frontend/.env.local`: `NEXT_PUBLIC_API_URL` (`http://localhost:4000`), `NEXT_PUBLIC_AUTH_API_URL` (optional, unused until Person A provides the auth endpoint)

### 3. Start backend and frontend

Run in two terminals from the repository root (`Persynx/`):

```bash
# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend UI (http://localhost:3000)
npm run dev:frontend
```

Production build and start:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## How Upload & Parsing Work

1. **Upload**: The user drops or selects a file on `/upload` (or posts `multipart/form-data` with field `file` to `POST /upload`).
2. **File checks**: Multer validates extension, MIME type, and file size (`10 MB` default via `MAX_UPLOAD_SIZE_MB`, returning HTTP `413` if exceeded), stores a sanitized UUID-prefixed file in `uploads/`, and verifies binary magic bytes (ZIP for `.xlsx`, OLE2/XML for `.xls`, `%PDF-` for `.pdf`). Invalid, empty, or malformed files are deleted immediately.
3. **Parsing**:
   - Excel files run through `parseExcel(file, options)`. If required columns (`part_number`, `product_name`) cannot be auto-mapped, the API returns HTTP `422` (`MISSING_REQUIRED_COLUMNS`) with `available_columns` and a `file_id` so the user can map columns in the UI and call `POST /upload/:fileId/remap`.
   - PDF files run through `parsePdf(file)`.
4. **Validation & preview**: Every extracted record is validated with `ParsedItemSchema` (`types/parsed-item.ts`). The API returns valid `items`, `preview_rows` (`VALID` / `WARNING` / `INVALID`), `warnings`, and `validation_errors`.
5. **Cleanup**: Clicking **Clear Upload** calls `DELETE /upload/:fileId` to delete the temporary file from `uploads/`.

### Available Backend Endpoints

- `GET /health` — Service health check
- `POST /upload` — Upload and parse `.xlsx`, `.xls`, or `.pdf` (accepts optional `column_mapping` JSON and `sheet_name`)
- `POST /upload/:fileId/remap` — Re-parse an uploaded Excel file using user-selected `column_mapping`
- `DELETE /upload/:fileId` — Remove an uploaded file from `uploads/`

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

- `parsePdf` extracts text per page using `pdf-parse`, skips headers/footers/URLs, and looks for key-value blocks, multi-line catalog cards (`<PART_NUMBER> [$PRICE]` followed by title and spec lines), or tabular rows. It leaves missing fields `undefined` rather than guessing and emits warnings when heuristics are uncertain.
- **Benchmark PDF limitation (known failure)**: On `benchmark/benchmark_products.pdf`, `parsePdf` currently extracts **23/28** valid records (`5` rows fail with `PDF_MISSING_PART_NUMBER`) because `PART_NUMBER_TOKEN_RE` only matches single whitespace-delimited tokens without commas—failing on space-separated SKUs (`3205 A`, `NU 205 ECP`, `6205 2RSH`, `dsbc 50 100 ppva n3`), splitting `22210 E` into `22210`, and rejecting comma-containing SKUs (`PUN-H-8X1,25-SW`).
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
| `benchmark/benchmark_products.pdf` | Partial | **23/28** valid | N/A | 23 valid, 5 `INVALID` | Known PDF tokenizer limitation on space-separated and comma-containing SKUs |

### Running Tests & Type Checks

```bash
# Run backend parser and upload API test suite (Vitest)
npm test

# Typecheck backend and frontend workspaces
npm run typecheck --workspace=backend
npm run typecheck --workspace=frontend

# Measure parsing accuracy against benchmark/ground_truth.json
npm run measure:accuracy
```

**Latest `npm test` status (`24 passed | 2 failed` out of 26 tests):**
- **Excel Parser (`backend/tests/parsers.test.ts`)**: **12/12 passed** (messy & clean benchmarks, `.xls` BIFF8, blank rows, empty optional fields, duplicate warnings, empty/malformed files, missing/row-21+ headers, alternate aliases, numeric cells, space collapsing, part-number preservation, missing `part_number` warnings, and `readSheet`/`detectHeaderRow`/`mapColumns`/`cleanRow` helpers).
- **Zod Validation (`backend/tests/parsers.test.ts`)**: **2/2 passed**.
- **File Upload API (`backend/tests/uploadApi.test.ts`)**: **5/6 passed** (`POST /upload` on clean Excel, path traversal sanitization, `422` remap flow, format/magic-byte rejection, size limits pass; `POST /upload` on `benchmark_products.pdf` fails `23` vs `28` due to the PDF limitation above).
- **PDF Parser (`backend/tests/parsers.test.ts`)**: **5/6 passed** (real-world AutomationDirect PDFs, duplicate/warning tests, empty/malformed PDFs pass; `benchmark_products.pdf` accuracy test fails `23` vs `28` due to the PDF limitation above).
