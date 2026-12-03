# Persynx

AI-Powered Industrial Product Research & ERP Sync.

Persynx ingests industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, `.pdf`), normalizes and validates product records against a shared `ParsedItem` contract, supports manual Excel column remapping, and provides a Next.js + Tailwind CSS review UI.

---

## Project Structure

```text
Persynx/
├── backend/              # Express + Multer upload API, Excel/PDF parsers, Vitest tests
│   ├── src/
│   │   ├── config.ts
│   │   ├── app.ts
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
├── frontend/             # Next.js + Tailwind CSS ingestion & login UI (Person B)
│   └── src/
│       ├── app/
│       ├── components/
│       └── lib/
├── types/
│   └── parsed-item.ts    # Shared ParsedItem contract (@persynx/types)
├── docs/                 # Real-world PDF evaluation notes
├── benchmark/            # Benchmark Excel/PDF datasets & real-world PDF samples
├── uploads/              # Uploaded file storage (gitignored except .gitkeep)
├── .gitignore
├── README.md
└── package.json
```

---

## Installation & Setup

**Prerequisites**: Node.js >= 20, npm >= 10.

1. Install workspace dependencies:

```bash
npm install
```

2. Build the shared contract package (`@persynx/types`):

```bash
npm run build:types
```

3. Configure environment files if overriding defaults:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

### Environment Variables

- **`backend/.env`**:
  - `PORT` (default `4000`)
  - `UPLOAD_DIR` (default `../uploads`)
  - `MAX_UPLOAD_SIZE_MB` (default `10`)
  - `CORS_ORIGIN` (default `http://localhost:3000`)
- **`frontend/.env.local`**:
  - `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`)
  - `NEXT_PUBLIC_AUTH_API_URL` (optional, for Person A's auth endpoint once available)

---

## Running Frontend & Backend

```bash
# Terminal 1 — Backend parser & upload API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend Next.js UI (http://localhost:3000)
npm run dev:frontend
```

Production build & start:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## Running Tests

```bash
# Run backend & parser Vitest suite
npm test

# Measure benchmark accuracy on synthetic Excel & PDF benchmarks
npm run measure:accuracy

# Frontend TypeScript check
npm run typecheck --workspace=frontend
```

---

## Supported Upload Formats & Restrictions

- **Supported extensions**: `.xlsx`, `.xls`, `.pdf`
- **Validation checks**:
  - File extension + MIME type validation in Multer
  - Binary magic-byte verification (ZIP signature for `.xlsx`, OLE2/XML for `.xls`, `%PDF-` header for `.pdf`)
  - Maximum upload size: **10 MB** by default (`MAX_UPLOAD_SIZE_MB`), returning HTTP `413` if exceeded
  - Path traversal sanitization and unique UUID-prefixed filenames in `uploads/`
  - Automatic cleanup of invalid/empty/malformed uploaded files and manual `DELETE /upload/:fileId` support

---

## Supported Excel Column Aliases

The Excel parser (`parseExcel`) scans the top rows to auto-detect headers (skipping wide merged title banners, propagating vertical header merges, ignoring blank rows and extra columns) and maps:

- **Part Number** (`part_number`, required): `Part Number`, `Part No`, `Part #`, `PN`, `P/N`, `SKU`, `Item Code`, `Item No`, `Item Number`, `Catalog No`, `MPN`, `Model No`, `Product Code`, `Article No`, `Order Code`, `Material No`
- **Product Name** (`product_name`, required): `Product Name`, `Name`, `Description`, `Product Description`, `Item Description`, `Item Name`, `Title`, `Desc`, `Part Name`, `Material Description`
- **Manufacturer** (`manufacturer`, optional): `Manufacturer`, `Brand`, `Mfg`, `Mfr`, `Make`, `Vendor`, `Supplier`, `OEM`, `Producer`, `Company`
- **Size** (`size`, optional): `Size`, `Spec`, `Specification`, `Specifications`, `Dimensions`, `Dimension`, `Size / Spec`, `Dimensions / Spec`, `Rating`, `Capacity`

If required columns cannot be auto-mapped, `POST /upload` returns `422 MISSING_REQUIRED_COLUMNS` with `available_columns` and `file_id`, allowing manual column mapping via the UI dropdowns or `POST /upload/:fileId/remap`.

---

## PDF Extraction Approach & Parser Limitations

### PDF Extraction Approach (`parsePdf`)
1. Extracts per-page text with `pdf-parse` (`PDFParse` v2.x, preserving tab cell separators where horizontal gaps exist).
2. Strips page headers, footers, URLs, and horizontal divider noise.
3. Attempts structured extraction across three layout patterns:
   - **Key-Value blocks** (`Part Number: ...`, `Product Name: ...`)
   - **Multi-line catalog cards** (`<PART_NUMBER> [\t $PRICE]` followed by title and specification lines)
   - **Tabular / delimited rows** (tab, pipe, multi-space, or single-space rows anchored by validated part numbers, known OEM names, and unit/spec patterns)
4. Validates all candidate items with `ParsedItemSchema` (Zod) and attaches `source_row` (1-based page number) plus warnings for heuristic splits or missing optional fields.

### Known Parser Limitations
- **Image-only / scanned PDFs**: No OCR is performed; PDFs without embedded text streams fail with `EMPTY_FILE`.
- **Unstructured datasheet prose & engineering pinout tables**: Manufacturer PDFs containing wiring diagrams, compliance code lists, or numeric-only consumption matrices can still produce partial rows or miss records embedded inside complex multi-column graphics (see [docs/real-world-pdf-testing.md](docs/real-world-pdf-testing.md)).
- **Unknown manufacturers**: When a manufacturer name is not in the recognized OEM list and not explicitly structured in an Excel column, `manufacturer` is left `undefined` rather than guessed.
- **Excel multi-sheet default**: Reads the first worksheet unless `sheetName` is explicitly provided.

---

## Current Integration Status with Person A

Person A owns the database schema (Prisma), authentication backend, ERP product records, batch persistence, and duplicate checking. Those modules are **not yet present** in this repository (`origin/feature/person-a-backend` and `main` currently contain only the initial project skeleton).

- `POST /upload` and `POST /upload/:fileId/remap` return validated `ParsedItem[]` conforming to [types/parsed-item.ts](types/parsed-item.ts).
- The `/login` page and `/upload` workspace clearly indicate that Person A's authentication, batch persistence, and duplicate-checking APIs are **pending integration** (no fake login tokens or fake duplicate results are generated).
