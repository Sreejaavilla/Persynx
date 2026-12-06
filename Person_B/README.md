# Person B — Ingestion, Parsers & Frontend Workspace

## 1. Project Overview

**Persynx** is an application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, `.pdf`), extracting structured product records, validating them against a shared contract, and preparing them for ERP synchronization.

### Person B's Responsibilities
Person B owns the ingestion pipeline and operator-facing upload/preview UI:
- Defining and enforcing the shared `ParsedItem` contract and Zod schema (`types/parsed-item.ts`).
- Building the Day 2 manufacturer-verified benchmark dataset (`benchmark/`).
- Implementing and testing the Excel parser (`backend/src/parsers/excelParser.ts`) and PDF parser (`backend/src/parsers/pdfParser.ts`).
- Providing the Express/Multer file upload, magic-byte validation, manual column-remapping, and temporary cleanup routes (`backend/src/routes/uploadRoutes.ts`, `backend/src/middleware/upload.ts`).
- Building the Next.js + Tailwind CSS `/upload` (and `/login` shell) frontend (`frontend/`).

### Connection with Person A's Backend
Person A owns the database, migrations, authentication backend, ERP product records, batch persistence (`batch_items`), and part-number duplicate checking/normalization. Those modules are **not** yet present in this repository:
- Parsed records are validated locally against `ParsedItemSchema` and returned as JSON (`items`, `preview_rows`, `warnings`, `validation_errors`).
- Part-number formatting variations (such as `6205 2RSH` vs `6205-2RSH`) are intentionally preserved verbatim by Person B's Excel parser so Person A's downstream duplicate checker can normalize and match them.
- `batch_items` column mapping (`part_number`, `product_name`, `manufacturer`, `size`, and `source_row` as parser provenance) is documented and **awaiting confirmation from Person A**.

---

## 2. Repository Structure (Person B & Shared Files)

```text
Persynx/
├── Person_B/
│   ├── README.md                 # Person B overview & Day 1–3 architecture guide
│   └── PROGRESS_REPORT.md        # Day 1–3 task & verification progress report
├── types/
│   ├── package.json              # @persynx/types workspace package
│   ├── parsed-item.ts            # Shared ParsedItem interface & ParsedItemSchema (Zod)
│   └── tsconfig.json
├── benchmark/                    # Day 2 verified benchmark & real-world samples
│   ├── benchmark_products.xlsx
│   ├── benchmark_products_messy.xlsx
│   ├── benchmark_products.pdf
│   ├── ground_truth.json
│   ├── README.md                 # Official source URLs, duplicate & PDF page mappings
│   └── real-world/               # AutomationDirect PDF samples
├── backend/
│   ├── package.json              # @persynx/backend workspace package
│   ├── src/
│   │   ├── app.ts                # Express app setup
│   │   ├── config.ts             # Upload/CORS/port configuration
│   │   ├── server.ts             # HTTP server entrypoint
│   │   ├── middleware/upload.ts  # Multer storage, size limits & magic-byte checks
│   │   ├── parsers/
│   │   │   ├── excelParser.ts    # Day 3 modular Excel parser
│   │   │   ├── pdfParser.ts      # Day 4 PDF parser (tabular, card, key-value & wrapped lines)
│   │   │   ├── types.ts          # Parser errors, mapping types & ParseResult
│   │   │   └── validation.ts     # Shared Zod record validation & warning builder
│   │   ├── routes/uploadRoutes.ts
│   │   └── scripts/              # Benchmark helper scripts
│   └── tests/
│       ├── parsers.test.ts       # Excel, PDF & Zod unit/benchmark tests
│       └── uploadApi.test.ts     # Supertest upload/remap/cleanup API tests
├── frontend/                     # Next.js 15 + React 19 + Tailwind CSS 4 UI (@persynx/frontend)
│   └── src/
│       ├── app/                  # /, /upload, /login
│       ├── components/           # Dropzone, column mapper, preview table, warnings
│       └── lib/                  # API client & frontend types
└── docs/
    └── real-world-pdf-testing.md # Notes on real-world AutomationDirect PDF runs
```

---

## 3. Progress Through Day 3

### Day 1 — Setup & Shared Contract
- Configured npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`), TypeScript configs (`tsconfig.base.json`), Express + Multer upload scaffold, and Next.js + Tailwind CSS frontend scaffold.
- Established the agreed 5-field `ParsedItem` interface and `ParsedItemSchema` in `types/parsed-item.ts`:
  ```ts
  export interface ParsedItem {
    part_number: string;
    product_name: string;
    manufacturer?: string;
    size?: string;
    source_row?: number;
  }
  ```
- Note: Upload routes (`POST /upload`, `POST /upload/:fileId/remap`, `DELETE /upload/:fileId`) and the `/upload` + `/login` frontend pages were scaffolded early, while database batch persistence, authentication backend, and ERP duplicate checking remain pending Person A.

### Day 2 — Benchmark Preparation (`benchmark/`)
Replaced the initial synthetic dataset with **24 manufacturer-verified real industrial products** plus **4 deliberate near-duplicate formatting variations** (**28 data rows total** in Excel and PDF):
- **Manufacturers & verification:** 8 **SKF** rolling bearings (verified via SKF Rolling Bearings Catalogue `PUB BU/P1 17000/1 EN` and `skf.com/group/...`), 8 **Festo** pneumatic components (verified via `festo.com/us/en/a/...`), and 8 **Siemens** S7-1200 PLCs, SITOP power supplies, and SIRIUS contactors/protectors (verified via Siemens Industry Mall and official Catalog ST 70 / KT 10.1 PDFs).
- **Near-duplicate test cases (rows 26–29):** `6205 2RSH` (`6205-2RSH`), `NU205-ECP` (`NU 205 ECP`), `dsbc 50 100 ppva n3` (`DSBC-50-100-PPVA-N3`), and `6ES72141AG400XB0` (`6ES7214-1AG40-0XB0`).
- **Intentionally empty `Size` cells (3):** `VUVG-L14-T32U-AT-G18-1P3`, `3RT2015-1BB41`, and `3RV2011-1JA10`.
- **Deliverables:**
  - `benchmark_products.xlsx` (clean row-1 canonical headers, 28 rows, no blank rows).
  - `benchmark_products_messy.xlsx` (merged title/group banners, row-5 headers `SKU`, `Description`, `Brand`, `Dimensions`, extra columns `Stock Status`, `Warehouse Bin`, `Notes`, scattered blank/whitespace rows, leading/trailing spaces, 28 rows).
  - `benchmark_products.pdf` (2-page selectable-text table with repeated headers and page numbers, 28 rows).
  - `ground_truth.json` (valid JSON array of 24 canonical `ParsedItem` records with `source_row` `2`–`25`, empty `size` omitted, near-duplicates mapped separately in `benchmark/README.md`).

### Day 3 — Excel Parser (`backend/src/parsers/excelParser.ts`)
Refactored and verified the Excel ingestion pipeline:
- **Excel reading (`readSheet`):** Loads `.xlsx` (OOXML/ZIP) or `.xls` (BIFF8/XML) files/buffers, reads the first worksheet (or `sheetName`), preserves blank rows (`blankrows: true`, `raw: true`) so `source_row` remains accurate, and throws `EmptyFileError` / `MalformedFileError` on empty or corrupt files.
- **Header detection (`detectHeaderRow`):** Scans only the first 20 rows, trims and matches cells case-insensitively, skips blank rows and wide merged banners, scores recognized fields, and requires at least 2 recognized fields including a `part_number` column (falling back inside `parseExcel` only when `manualMapping` is supplied).
- **Column mapping & aliases (`mapColumns`):** Supports `Part Number`, `Part No`, `SKU`, `Item Code`, `Article Number`, `Product Name`, `Description`, `Item`, `Name`, `Manufacturer`, `Brand`, `Make`, `Vendor`, `Size`, `Dimensions`, `Spec`, `Rating` (plus extended aliases), ignores unknown columns (`Stock Status`, `Warehouse Bin`, `Notes`, `Price`), and throws `MissingColumnsError` when required columns are missing.
- **Row cleaning & `source_row` (`cleanRow`):** Trims outer whitespace, collapses repeated internal spaces, converts numeric cells to strings, skips completely blank rows, maps empty optional fields to `undefined`, preserves exact 1-based `source_row`, and **does not normalize part numbers**.
- **Zod validation & warnings:** Validates every record with `ParsedItemSchema` (`types/parsed-item.ts`) and emits row-numbered skip warnings (`Row X skipped: missing part number.` / `Row X skipped: invalid ParsedItem data (...)`).
- **Benchmark results & accuracy (`npm run measure:accuracy`):**
  - **Messy Excel (`benchmark_products_messy.xlsx`):** **24/24** ground-truth records matched (**100.0%** across part number, product name, manufacturer, and size; **28** rows parsed, header row `5`, `0` warnings).
  - **Clean Excel (`benchmark_products.xlsx`):** **24/24** ground-truth records matched (**100.0%** across all fields; **28** rows parsed, header row `1`, `0` warnings).
  - **Zod validation:** **28/28** parsed items pass `ParsedItemSchema` on both spreadsheets.

### Day 4 — PDF Parser (`backend/src/parsers/pdfParser.ts`)
Upgraded the PDF parser to pass all benchmark and real-world checks without modifying the shared `ParsedItem` contract:
- **Page-by-page extraction & cleaning (`extractPdfPages`, `cleanPdfLines`):** Extracts text per page using `pdf-parse`, removes repeated running headers/footers on pages 2+ (while preserving first-page product titles), removes page numbers (`Page X of Y`, `X / Y`), URLs, and blank lines, and preserves 1-based page (`source_row`) and line numbers.
- **Delimited & space/comma SKU support:** Splits `\t`, `|`, and `2+ spaces` columns cleanly, handles 3-column rows with empty `Size` (`undefined`), supports internal commas (`PUN-H-8X1,25-SW`) and space-separated part numbers (`3205 A`, `NU 205 ECP`, `6205 2RSH`, `22210 E`, `dsbc 50 100 ppva n3`) **without normalizing part numbers**.
- **Wrapped lines & invalid-row reporting (`tryMergeContinuationLine`):** Merges wrapped specification/size or product-name continuation lines into the preceding row, emits page/line warnings (`PDF_MISSING_PART_NUMBER`, `PDF_INVALID_RECORD`) for invalid rows, and throws `EmptyFileError` / `MalformedFileError` on empty, scanned/image-only, or corrupt PDFs.
- **Benchmark & real-world results:**
  - **PDF benchmark (`benchmark_products.pdf`):** **28/28** rows parsed (**24/24** ground-truth match at **100.0%** across all fields, exact PDF pages `1` and `2` in `source_row`, **28/28** pass `ParsedItemSchema`).
  - **Real-world AutomationDirect PDFs:** Both `automationdirect_click_analog_io.pdf` (`65` valid items) and `automationdirect_p2_io.pdf` (`7` valid items, `P2-RS` -> `Remote Slave Module`) pass all tests.

### Day 5 — Upload API (`backend/src/middleware/upload.ts`, `backend/src/routes/uploadRoutes.ts`)
Verified and aligned the upload endpoints with Day 5 requirements:
- **Multer & Validation (`400` / `413` / `415`):** Single-file `multipart/form-data` upload with 10 MB limit (`MAX_UPLOAD_SIZE_MB`), `.xlsx` / `.xls` / `.pdf` support (`.csv` excluded), generated UUID filenames in `/uploads` preserving `filename` (sanitized original filename) as metadata, `415` on unsupported extension or invalid MIME type, `413` on oversized uploads, and `400` on missing, empty, or spoofed-magic-byte files (with immediate temp cleanup).
- **Consistent Preview & Remap (`422`):** Both `POST /upload` and `POST /upload/:fileId/remap` share `buildUploadResponse` and `buildMissingColumnsPayload` using a unified `snake_case` contract, returning `missing_fields`, `detected_header_row`, `available_columns`, and `mapping_suggestions` on `422`, and returning `items`, `preview` (first 10 items), `preview_rows`, `total_items`, `warnings`, `file_type`, `filename`, and `mapping_suggestions` (with identical 5-field `ParsedItem` shape for Excel and PDF).
- **Person A Integration Readiness:** `PreviewItemRow` defines optional `duplicate_flag`, `matched_erp_id`, and `match_score` fields without calling or fabricating duplicate checks.

---

- **Upload registry (`uploadRegistry`):** In-memory for local remap/cleanup sessions; restarting the backend clears active `file_id` mappings, and stale files older than 1 hour are cleaned on startup / before uploads.
- **Frontend Auth & Batch Integration (Day 6):** Completed the centralized API client (`frontend/src/lib/api.ts`), JWT session helper (`frontend/src/lib/auth.ts`), workflow controller (`frontend/src/lib/workflow.ts`), protected `/upload` + header Logout, `/login` calling Person A's `POST /api/v1/auth/login` (`accessToken`), full-dataset preview with Warning Text + multi-remap **Adjust Mapping** + visible `DELETE` error handling, and explicit-confirmation Phase 2 batch & duplicate detection (`POST /api/v1/batches`, `GET /api/v1/batches/:id`) triggered only via **Confirm & Create Batch** (with preview preservation/retry on failure) associating `EXACT`, `FUZZY` + score, `NONE`, and `PENDING` status by composite key (`frontend/src/lib/batch.ts`).

---

## 4. Current Status Summary

| Feature / Area | Status | Notes |
|---|---|---|
| Shared `ParsedItem` & `ParsedItemSchema` (`types/parsed-item.ts`) | **Completed** | Unchanged 5-field contract; `batch_items` DB mapping defined in Person A branch |
| Day 2 Verified Benchmark (`benchmark/`) | **Completed** | 24 verified OEM products + 4 formatting variations across Excel, PDF & `ground_truth.json` |
| Excel Parser (`excelParser.ts`) | **Completed** | 12/12 Excel tests pass; 24/24 ground-truth & 28/28 row accuracy on clean & messy Excel |
| PDF Parser (`pdfParser.ts`) | **Completed (text-based PDFs)** | 8/8 PDF parser tests pass (**24/24** benchmark accuracy; both AutomationDirect PDFs pass). Scanned/image-only PDFs return `EmptyFileError`. |
| Upload API & Magic-Byte Validation (`uploadRoutes.ts`, `upload.ts`) | **Completed (Day 5 + cleanup)** | **9/9** upload API tests pass (`400`/`413`/`415`/`422`, `.xls`, remap, `DELETE`->`404`, 1-hour cleanup, consistent preview) |
| Frontend Workspace (`frontend/`) | **Completed (Day 6 Phases 1 & 2)** | **10/10** frontend Vitest tests pass; `/login`, protected `/upload`, preview/multi-remap/error states, explicit batch confirmation, and Person A duplicate UI ready |
| Auth Backend, DB Persistence (`batch_items`), ERP Duplicate Checking | **Pending Branch Integration (Person A)** | Live on `origin/feature/person-a-auth-batches`; not yet merged into `feature/person-b` (requires PostgreSQL) |
