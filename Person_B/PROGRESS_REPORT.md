# Person B — Task & Progress Report (Days 1–5)

- **Branch:** `feature/person-b`
- **Repository:** `C:\Persynix\2\Persynx`
- **Scope:** Ingestion, Benchmarks, Parsers, Upload API & Ingestion UI

---

## Day 1 — Repository Setup & Shared Contract

### Planned Tasks
- Initialize repository structure and TypeScript workspace configuration.
- Define and lock the shared `ParsedItem` contract with Person A.
- Scaffold backend ingestion/upload service and frontend workspace.

### Actual Work Completed
- Configured npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`) and shared TypeScript configuration (`tsconfig.base.json`, `.gitignore`, `uploads/.gitkeep`).
- Implemented the 5-field `ParsedItem` interface and Zod `ParsedItemSchema` in `types/parsed-item.ts` (`part_number`, `product_name`, `manufacturer?`, `size?`, `source_row?`).
- Scaffolded the Express + Multer upload backend (`backend/src/app.ts`, `config.ts`, `server.ts`, `middleware/upload.ts`, `routes/uploadRoutes.ts`, `parsers/types.ts`, `parsers/validation.ts`) and Next.js + Tailwind CSS frontend (`frontend/src/app/page.tsx`, `/upload`, `/login`, components, and API client).

### Files Created / Modified
- `package.json`, `tsconfig.base.json`, `.gitignore`, `uploads/.gitkeep`
- `types/parsed-item.ts`, `types/package.json`, `types/tsconfig.json`
- `backend/` scaffold and `frontend/` scaffold (initial commits `5518a3a`, `8dd4498`, `4733af0`)

### Tests & Validation Results
- `@persynx/types` builds cleanly and exports `ParsedItem` + `ParsedItemSchema`.
- Upload validation, `422 MISSING_REQUIRED_COLUMNS` remap flow, path-traversal protection, magic-byte validation, and size-limit checks covered in `backend/tests/uploadApi.test.ts`.

### Remaining Issues
- Person A's backend modules (database, migrations, `batch_items` table mapping, auth endpoint, ERP duplicate checking) are not in the repository yet.
- `/login` renders a form and displays a pending-integration notice rather than authenticating against a live backend.

---

## Day 2 — Benchmark Dataset Preparation

### Planned Tasks
- Collect 20–30 real industrial SKUs from 2–3 OEMs verified directly from official manufacturer websites/catalogs.
- Include 3–4 deliberate near-duplicate formatting variations and intentionally empty `Size` cells.
- Produce `benchmark_products.xlsx`, `benchmark_products_messy.xlsx`, multi-page selectable `benchmark_products.pdf`, `ground_truth.json`, and `benchmark/README.md`.

### Actual Work Completed
- Replaced the earlier 25-item synthetic benchmark with **24 manufacturer-verified industrial products** (8 **SKF**, 8 **Festo**, 8 **Siemens**), verified directly against SKF Rolling Bearings Catalogue `PUB BU/P1 17000/1 EN` / `skf.com`, Festo USA product pages (`festo.com/us/en/a/...`), and Siemens Industry Mall + Catalogs ST 70 / KT 10.1.
- Added **4 deliberate near-duplicate formatting variations** (`6205 2RSH`, `NU205-ECP`, `dsbc 50 100 ppva n3`, `6ES72141AG400XB0`) for **28 total data rows** in Excel/PDF, and **3 intentionally empty `Size` cells** (`VUVG-L14-T32U-AT-G18-1P3`, `3RT2015-1BB41`, `3RV2011-1JA10`).
- Generated all five benchmark files (`benchmark/benchmark_products.xlsx`, `benchmark/benchmark_products_messy.xlsx`, `benchmark/benchmark_products.pdf`, `benchmark/ground_truth.json`, `benchmark/README.md`) while preserving `benchmark/real-world/` and `types/parsed-item.ts` unchanged.
- Updated outdated `25`-record test expectations in `backend/tests/parsers.test.ts` and `backend/tests/uploadApi.test.ts` to match the 24-canonical / 28-row dataset (commit `43f5028`).

### Files Created / Modified
- `benchmark/benchmark_products.xlsx`
- `benchmark/benchmark_products_messy.xlsx`
- `benchmark/benchmark_products.pdf`
- `benchmark/ground_truth.json`
- `benchmark/README.md`
- `backend/tests/parsers.test.ts`, `backend/tests/uploadApi.test.ts`

### Tests & Validation Results
- Deterministic validation confirmed:
  - Clean Excel: 1 sheet (`Products`), row-1 canonical headers, 28 rows, 0 blank rows, 3 empty `Size` cells.
  - Messy Excel: 1 sheet (`Legacy_Export`), merged banners (`A1:G1`, `A2:G2`, `A4:D4`, `E4:G4`), row-5 headers (`SKU`, `Description`, `Brand`, `Dimensions`), extra columns (`Stock Status`, `Warehouse Bin`, `Notes`), scattered blank/whitespace rows, leading/trailing spaces, 28/28 trimmed parity with clean Excel.
  - PDF: 2 pages, selectable text, repeated headers, page numbers (`Page 1 of 2`, `Page 2 of 2`), all 28 part numbers present.
  - `ground_truth.json`: valid JSON array of 24 `ParsedItem` objects (`source_row` `2`–`25`), 24/24 pass `ParsedItemSchema`.
- Running `npm test` after updating test fixtures yielded **20 passed, 2 failed** (the 2 failures were both on `benchmark_products.pdf`).

### Remaining Issues
- `parsePdf` failed to extract 5 of 28 rows in `benchmark_products.pdf` (`expected 23 to be 28`) due to space-separated and comma-containing SKUs (`3205 A`, `NU 205 ECP`, `PUN-H-8X1,25-SW`, `6205 2RSH`, `dsbc 50 100 ppva n3`, plus `22210 E` splitting to `22210`). Deferred to Day 4.

---

## Day 3 — Excel Parser Implementation

### Planned Tasks
- Implement/refine modular Excel parsing (`readSheet`, `detectHeaderRow`, `mapColumns`, `cleanRow`, `parseExcel`).
- Scan up to 20 rows for header detection, requiring >= 2 recognized fields including `part_number`.
- Support all agreed Day 3 column aliases and ignore unknown columns.
- Clean cells while preserving exact part-number formatting (no normalization), track 1-based `source_row`, emit row-numbered skip warnings, and validate all items with Zod.
- Validate messy Excel first, then clean Excel, against `ground_truth.json`, and expand unit tests.

### Actual Work Completed
- Refactored `backend/src/parsers/excelParser.ts` to export `readSheet`, `detectHeaderRow`, `mapColumns`, `cleanRow`, and `parseExcel`.
- Restricted header detection scan to the first 20 rows (`MAX_HEADER_SCAN_ROWS = 20`) and enforced `>= 2` recognized fields including `part_number` (preserving `manualMapping` fallback inside `parseExcel` for custom unmapped headers).
- Added the missing `Item` exact alias for `product_name` alongside existing aliases (`Part Number`, `Part No`, `SKU`, `Item Code`, `Article Number`, `Product Name`, `Description`, `Name`, `Manufacturer`, `Brand`, `Make`, `Vendor`, `Size`, `Dimensions`, `Spec`, `Rating`).
- Switched SheetJS extraction in `readSheet` to `raw: true` + `blankrows: true` so numeric cells are converted explicitly to strings by `cleanRow` and 1-based `source_row` numbers remain exact.
- Added row-numbered skip warnings (`Row X skipped: missing part number.` / `Row X skipped: invalid ParsedItem data (...)`) to `warnings`.
- Added Day 3 unit tests in `backend/tests/parsers.test.ts` covering missing/row-21+ headers, `Vendor`/`Name`/`Spec`/`Article Number`/`Item`/`Make`/`Rating` aliases, numeric cells, space collapsing, part-number preservation, missing `part_number` warnings, and direct helper checks.
- Updated `backend/src/scripts/measureAccuracy.ts` so missing optional fields (`manufacturer`, `size`) treat `undefined`, `null`, and `""` equivalently without relaxing required-field (`part_number`, `product_name`) checks.

### Files Created / Modified
- `backend/src/parsers/excelParser.ts`
- `backend/src/scripts/measureAccuracy.ts`
- `backend/tests/parsers.test.ts`
- `Person_B/README.md`, `Person_B/PROGRESS_REPORT.md` (plus root `README.md` in `9ea5dc1`)

### Tests & Validation Results
- **Accuracy script (`npm run measure:accuracy`):**
  - **Clean Excel (`benchmark/benchmark_products.xlsx`):** `28/24` extracted (includes 4 formatting variants), `24/24 (100.0%)` exact on part number, product name, manufacturer, size, and full record.
  - **Messy Excel (`benchmark/benchmark_products_messy.xlsx`):** `28/24` extracted (includes 4 formatting variants), `24/24 (100.0%)` exact on part number, product name, manufacturer, size, and full record.
  - **PDF (`benchmark/benchmark_products.pdf`):** `23/24` valid extracted, `20/24 (83.3%)` exact on part number, product name, manufacturer, size, and full record.
- **Zod Validation:** **28/28** parsed items from both spreadsheets pass `ParsedItemSchema`.
- **Build & Typecheck:**
  - `npm run build:backend` — **passed** (exit `0`).
  - `npm run typecheck --workspace=backend` — **passed** (exit `0`).
- **Vitest (`npm test`):** **24 passed, 2 failed** (26 tests total):
  - **Excel parser tests (`backend/tests/parsers.test.ts`):** **12/12 passed**.
  - **Zod validation tests (`backend/tests/parsers.test.ts`):** **2/2 passed**.
  - **Upload API tests (`backend/tests/uploadApi.test.ts`):** **5/6 passed** (`POST /upload` clean Excel and validation/remap/error tests pass; `File Upload API > POST /upload parses benchmark PDF` fails with `expected 23 to be 28` at line 67).
  - **PDF parser tests (`backend/tests/parsers.test.ts`):** **5/6 passed** (real-world AutomationDirect PDFs, duplicate/warning, and empty/malformed tests pass; `PDF Parser > parses benchmark_products.pdf (24 canonical + 4 near-duplicate variants = 28 rows) and numeric source_row` fails with `expected 23 to be 28` at line 362).

### Remaining Issues
- **PDF parser benchmark failures (2 tests — belong to PDF parsing, not Excel parsing):** Both failing tests fail with `expected 23 to be 28` because `PART_NUMBER_TOKEN_RE` in `backend/src/parsers/pdfParser.ts` does not match space-separated or comma-containing SKUs (`3205 A`, `NU 205 ECP`, `PUN-H-8X1,25-SW`, `6205 2RSH`, `dsbc 50 100 ppva n3`, plus `22210 E` splitting into `22210`). Scheduled for **Day 4**.
- **GitHub PR status:** Previous PR `#1` (`feature/person-b` -> `main`) and PR `#2` (`integration/week-1-complete` -> `main`) were merged/closed on 2026-12-03. No open PR currently exists for the post-merge Day 2–3 commits on `feature/person-b`, and `origin/main` has moved ahead with Person A's merged backend (`backend/prisma/`, `docker-compose.yml`, etc.), so `feature/person-b` must be reconciled with `main` before opening a new PR.
- **Person A integration pending:** `batch_items` table mapping, database persistence, authentication backend, and ERP duplicate checking await Person A.


---

## Day 4 — PDF Parser Implementation

### Planned Tasks
- Inspect raw page-by-page extracted PDF text from `benchmark/benchmark_products.pdf`.
- Clean repeated headers/footers, page numbers, URLs, and blank lines while preserving page and line numbers.
- Support `\t`, `|`, and `2+ spaces` column splitting, 3-column rows with empty `Size`, wrapped continuation lines, and space/comma-containing part numbers (`3205 A`, `NU 205 ECP`, `6205 2RSH`, `dsbc 50 100 ppva n3`, `22210 E`, `PUN-H-8X1,25-SW`) without normalization.
- Validate all items with `ParsedItemSchema`, emit page/line warnings on invalid rows, handle empty/scanned/corrupt PDFs clearly, and pass both `benchmark_products.pdf` and real-world AutomationDirect PDFs.

### Actual Work Completed
- Updated `backend/src/parsers/pdfParser.ts`:
  - Added `extractPdfPages()` (public `PDFParse.getText()` per-page extraction) and `cleanPdfLines()` (strips repeated edge headers/footers on pages 2+, page numbers like `Page X of Y` and `X / Y`, URLs, and blank lines while preserving page 1 titles and exact 1-based page/line indices).
  - Updated `SINGLE_TOKEN_PART_RE` and `isLikelyPartNumber()` to support internal commas (`PUN-H-8X1,25-SW`) and compact space-separated SKUs in delimited columns (`MULTI_TOKEN_PART_RE`).
  - Added `extractSingleSpaceLeadingPart()` so single-space PDF text lines also keep space-separated SKUs (`3205 A`, `NU 205 ECP`, `6205 2RSH`, `22210 E`, `dsbc 50 100 ppva n3`) intact verbatim without normalization.
  - Enhanced 3-column delimited handling when `Size` is empty and `tryMergeContinuationLine()` for wrapped specification/size or tabular product-name continuation lines (without corrupting multi-line catalog cards like `P2-RS`).
  - Added `PDF_MISSING_PART_NUMBER` / `PDF_INVALID_RECORD` warnings referencing `page X, line Y`.
- Added Day 4 unit and benchmark assertions in `backend/tests/parsers.test.ts` covering PDF text cleaning, pipe/multi-space splitting, 3-column rows, space/comma SKUs, wrapped continuation merging, page/line invalid-row warnings, and page-1/page-2 `source_row` + Zod checks on `benchmark_products.pdf`.

### Files Created / Modified
- `backend/src/parsers/pdfParser.ts`
- `backend/tests/parsers.test.ts`
- `Person_B/README.md`, `Person_B/PROGRESS_REPORT.md`

### Tests & Validation Results
- **Accuracy script (`npm run measure:accuracy`):**
  - **Clean Excel (`benchmark/benchmark_products.xlsx`):** `28/24` extracted, **24/24 (100.0%)** exact across all fields.
  - **Messy Excel (`benchmark/benchmark_products_messy.xlsx`):** `28/24` extracted, **24/24 (100.0%)** exact across all fields.
  - **PDF (`benchmark/benchmark_products.pdf`):** `28/24` extracted, **24/24 (100.0%)** exact across all fields.
- **AutomationDirect Real-World PDFs:**
  - `automationdirect_click_analog_io.pdf`: **65** valid items extracted (`0` invalid); `C0-04AD-1`, `TW-SD-MSL-2`, `SE-ANT250` verified, standards/prices filtered.
  - `automationdirect_p2_io.pdf`: **7** valid items extracted (`0` invalid); `P2-RS` -> `Remote Slave Module` on page 1 verified.
- **Build & Typecheck:**
  - `npm run build:backend` — **passed** (exit `0`).
  - `npm run typecheck --workspace=backend` — **passed** (exit `0`).
- **Vitest (`npm test`):** **28 passed | 0 failed** across both test files (`tests/parsers.test.ts`: **22/22 passed**, `tests/uploadApi.test.ts`: **6/6 passed**).

### Remaining Issues
- **Scanned / image-only PDFs:** No OCR is performed; PDFs without an embedded text layer throw `EmptyFileError` clearly rather than guessing.
- **Complex datasheet tables:** Multi-column numeric pinout/compatibility tables in real-world datasheets can still produce partial/uncertain rows (flagged with `PDF_LOW_CONFIDENCE_MANUFACTURER` / `PDF_UNCERTAIN_RECORD`).
- **Person A integration & GitHub PR:** Database persistence (`batch_items`), authentication backend, ERP duplicate checking, and reconciling `feature/person-b` with `origin/main` before opening a new PR remain pending.


---

## Day 5 — Upload API Implementation

### Planned Tasks
- Verify and refine Multer single-file upload, 10 MB limit, and `.xlsx`/`.xls`/`.pdf` extension, MIME, and magic-byte validation (`400`, `413`, `415`).
- Preserve original filename as metadata while using safe generated filenames inside `/uploads`.
- Return detected header row, suggested mappings, and missing required fields on `422`, and support manual remapping.
- Return consistent `snake_case` Day 5 preview response (`items`, `preview` first 10 items, `preview_rows`, `total_items`, `warnings`, `file_type`, `filename`, `mapping_suggestions`) with identical `ParsedItem` shape for Excel and PDF and optional Person A duplicate-checker readiness fields (`duplicate_flag`, `matched_erp_id`, `match_score`).
- Expand upload API tests and update documentation after verification.

### Actual Work Completed
- Updated `backend/src/middleware/upload.ts`:
  - Changed unsupported extension (`UNSUPPORTED_FILE_TYPE`) and invalid MIME (`INVALID_MIME_TYPE`) rejections to HTTP `415`.
  - Updated `sanitizeOriginalFilename()` to return both sanitized disk `cleanFilename` and safe basename `originalFilename` metadata.
- Updated `backend/src/parsers/types.ts`:
  - Added optional Person A integration-readiness fields (`duplicate_flag?`, `matched_erp_id?`, `match_score?`) on `PreviewItemRow` (left unset during Day 5).
  - Kept the unified `snake_case` `UploadResponse` contract (`filename`, `file_type`, `total_items`, `mapping_suggestions`, `preview_rows`) and added `preview` (first 10 `ParsedItem` objects), removing redundant `camelCase` duplicate aliases to stay 100% compatible with `frontend/` and `@persynx/types`.
- Updated `backend/src/routes/uploadRoutes.ts`:
  - Added `buildUploadResponse()` and `buildMissingColumnsPayload()` shared helpers for `POST /upload` and `POST /upload/:fileId/remap`.
  - Added `missing_fields` computation on `422 MISSING_REQUIRED_COLUMNS` responses alongside `available_columns`, `detected_header_row`, and `mapping_suggestions`.
- Updated `backend/tests/uploadApi.test.ts` to verify all Day 5 upload, validation (`400`/`413`/`415`/`422`), manual remapping, response-shape consistency, and temp-file cleanup behaviors.

### Files Created / Modified
- `backend/src/middleware/upload.ts`
- `backend/src/parsers/types.ts`
- `backend/src/routes/uploadRoutes.ts`
- `backend/tests/uploadApi.test.ts`
- `README.md`, `Person_B/README.md`, `Person_B/PROGRESS_REPORT.md`

### Tests & Validation Results
- **Vitest (`npm test`):** **28 passed | 0 failed** (`tests/parsers.test.ts`: **22/22 passed**, `tests/uploadApi.test.ts`: **6/6 passed**).
- **Build & Typecheck:** `npm run build:backend` and `npm run typecheck --workspace=backend` both **passed** (exit `0`).
- **Accuracy script (`npm run measure:accuracy`):** Clean Excel **24/24 (100.0%)**, Messy Excel **24/24 (100.0%)**, PDF Catalog **24/24 (100.0%)**.

### Remaining Issues
- Upload registry (`uploadRegistry` in `backend/src/middleware/upload.ts`) is in-memory for local remap/cleanup sessions; restarting the backend clears active `file_id` mappings (stale files older than 1 hour are cleaned on startup/before uploads).
- Person A's auth, database persistence (`batch_items`), and ERP duplicate-checking modules live on `origin/feature/person-a-auth-batches` and await branch integration.

---

## Day 6 — Complete Frontend Implementation (Phases 1 & 2)

### Actual Work Completed
- **Phase 1 (Foundation & Upload Workflow):**
  - Built `frontend/src/lib/auth.ts` (`persynx_access_token` storage, JWT `exp` expiry check, session clear, login redirect) and upgraded `frontend/src/lib/api.ts` (env-based URLs `NEXT_PUBLIC_API_URL` + optional `NEXT_PUBLIC_AUTH_API_URL`, automatic `Authorization: Bearer` header, centralized JSON/XHR handling, `401` token clear + redirect to `/login?reason=expired`, human-readable messages for all upload error codes, and visible `DELETE /upload/:fileId` failure handling).
  - Implemented `/login` (`frontend/src/app/login/page.tsx`) wired to Person A's `POST /api/v1/auth/login` (`accessToken`), protected `/` and `/upload`, and added header Logout (`frontend/src/components/AppHeader.tsx`).
  - Upgraded `ProductPreviewTable.tsx` (all rows visible with scrolling + pagination toggle, Total/Valid/Invalid summary badges, explicit `Warning Text` column, empty-result state), `ColumnMappingPanel.tsx` (422 mapping errors + `Adjust Mapping` toggle after Excel parse), and `WarningsAndErrorsPanel.tsx`.
- **Phase 2 (Person A Batch API & Explicit-Confirmation Duplicate Detection):**
  - Inspected Person A's actual routes on `origin/feature/person-a-auth-batches` (`POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/batches`, `GET /api/v1/batches/:id`).
  - Extracted the explicit-confirmation workflow controller in `frontend/src/lib/workflow.ts` and wired `upload/page.tsx` so upload/parsing and repeated column remaps never create batches; batch creation runs once only after clicking **Confirm & Create Batch** (with a synchronous double-click lock, stable `Idempotency-Key`, loading state, and preserved preview + **Retry Create Batch** on failure).
  - Built `frontend/src/lib/batch.ts` (`associateBatchItemsWithPreviewRows`) to match `BatchItem` duplicate classification (`EXACT`, `FUZZY` + score, `NONE`) and `PENDING` status back to `preview_rows` via composite keys (`partNumber`, `sourceRow`, `productName`) without modifying `preview_rows`'s reserved fields (`duplicate_flag`, `matched_erp_id`, `match_score`).
- **Tests:** Added `frontend/tests/apiAndBatch.test.ts` (`5/5` passed) and `frontend/tests/uploadWorkflow.test.ts` (`5/5` passed) — **10/10** total — verifying JWT expiry, login/401 handling, explicit-confirmation batch creation, multi-remap without creating batches, double-click prevention, failure preview preservation/retry, PDF upload flow, and composite-key duplicate rendering.

---

## Week 2 — Day 1 (`feat/b/contract-v2`)

- **Current Branch:** `feat/b/contract-v2` (synced via `--no-commit` merge with `origin/main` at `32c8a76`, preserving `ef6581b` and `c86638d`)
- **Week 2 Scope Initiated:** Shared `ProductSpecs` Contract v2 schema, configurable OpenAI-compatible LLM client, and smoke-test tooling (while preserving Week 1 ingestion UI and awaiting Person A's finalized Contract v2 research API exports)

### Actual Work Completed
- **Shared Contract v2 Spec Schema (`ef6581b`):**
  - Added `SpecValueSchema`, `ProductSpecsSchema` (`.strict()`, string/array caps, evidence quotes, `modelConfidence` bounded `0–1`), and inferred `ProductSpecs` type in `types/specs.ts`.
  - Added barrel export `types/index.ts` and updated `types/package.json` (`@persynx/types` and `@persynx/types/specs` exports preserving `ParsedItem` / `ParsedItemSchema`) and `types/tsconfig.json`.
  - Added `backend/tests/specs.test.ts` covering valid objects, null boundaries, unknown-key rejection, confidence bounds, and string/array caps.
- **Configurable LLM Client & Smoke Script (`c86638d`):**
  - Added `openai` (`^7.72.0`) to `backend/package.json` (`package-lock.json`).
  - Implemented `chatJson({ system, user })` in `backend/src/research/extraction/llm-client.ts` (`LLM_API_KEY`, optional `LLM_BASE_URL`, `LLM_MODEL`, `30_000 ms` timeout, toggleable `json_object` response format via `LLM_JSON_MODE`).
  - Added `backend/src/scripts/llm-smoke.ts` and offline Vitest unit tests in `backend/tests/llmClient.test.ts`.

### Remaining Day 1 Blockers / Pending Integration
- **Contract v2 Frontend Simulator & MSW Handlers:** Pending Person A's finalized Contract v2 research API types and endpoint/status alignment.
- **Provider Decision ADR (`docs/decisions/0003-llm-provider.md`) & Live Smoke Verification:** Pending configuration of a valid `LLM_API_KEY` / provider selection in local `.env`.
- **Benchmark Pages & Gold Labels (`benchmark/pages/*.html`, `benchmark/gold/products.json`):** Pending confirmation of manufacturer set, benchmark count, and Festo row ownership split.

