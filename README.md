# Persynx

Persynx is an application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, `.pdf`), extracting structured product records, validating them, and preparing them for ERP synchronization.

---

## Project Scope: Person B vs. Person A

### Completed by Person B
- **Shared `ParsedItem` contract** ([types/parsed-item.ts](types/parsed-item.ts)): Five-field TypeScript interface and Zod schema (`part_number`, `product_name`, `manufacturer?`, `size?`, `source_row?`).
- **Excel parser** (`backend/src/parsers/excelParser.ts`): Reads `.xlsx` and `.xls` files, detects header rows (including messy layouts with merged banners, blank rows, and extra columns), suggests column mappings, and supports manual remapping.
- **PDF parser** (`backend/src/parsers/pdfParser.ts`): Extracts text from PDFs, parses tabular rows, key-value blocks, and multi-line catalog cards, and returns warnings when extraction is uncertain.
- **File upload API** (`backend/src/routes/uploadRoutes.ts`, `backend/src/middleware/upload.ts`): Express + Multer endpoints for uploading, validating, remapping, and clearing files stored in `uploads/`.
- **Frontend UI** (`frontend/`): Next.js + Tailwind CSS pages for file upload (`/upload`), drag-and-drop selection, upload progress, manual Excel column-mapping dropdowns, warnings/errors, product preview table, and a `/login` page ready for backend auth integration.
- **Benchmarks & tests** (`benchmark/`, `backend/tests/`): Synthetic Excel/PDF benchmarks, two real-world AutomationDirect PDF samples, and 22 Vitest tests.

### Pending Integration with Person A
Person A owns the database, migrations, authentication backend, ERP product records, batch persistence, and duplicate checking. Those modules are not in this repository yet.

- **Authentication (`/login`)**: The login page renders a form and explicitly reports that backend auth integration is pending. It does not fake sign-in or generate mock tokens.
- **Batch persistence & duplicate checking**: `POST /upload` returns parsed and validated items locally. No batch database writes or duplicate-check results are fabricated.

---

## Repository Structure

```text
Persynx/
├── backend/              # Express upload API, Excel/PDF parsers, Vitest tests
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
├── frontend/             # Next.js + Tailwind CSS UI (Person B)
│   └── src/
│       ├── app/          # /login, /upload, /
│       ├── components/
│       └── lib/
├── types/
│   └── parsed-item.ts    # Shared ParsedItem interface and Zod schema (@persynx/types)
├── docs/                 # Real-world PDF parser test notes
├── benchmark/            # Benchmark Excel/PDF files and real-world PDF samples
├── uploads/              # Uploaded files at runtime (gitignored except .gitkeep)
├── .gitignore
├── README.md
└── package.json
```

---

## Tech Stack & Libraries

- **Language & Workspaces**: TypeScript, Node.js (>= 20), npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`)
- **Backend**: Express, Multer (`2.x`), `xlsx` (SheetJS), `pdf-parse` (`2.x`), Zod, `cors`, `dotenv`
- **Frontend**: Next.js (`15.x`), React (`19.x`), Tailwind CSS (`4.x`), `lucide-react`
- **Testing & Tooling**: Vitest, Supertest, `tsx`, `pdfkit` (used only to generate the synthetic benchmark PDF)

---

## Setup & Running Locally

### 1. Install and build shared types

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

## Running Tests

```bash
# Run backend parser and upload API tests (Vitest)
npm test

# Measure parsing accuracy against benchmark/ground_truth.json
npm run measure:accuracy

# Check frontend TypeScript types
npm run typecheck --workspace=frontend
```

---

## How Upload & Parsing Work

1. **Upload**: The user drops or selects a file on `/upload` (or posts `multipart/form-data` with field `file` to `POST /upload`).
2. **File checks**: Multer validates the file extension, MIME type, and size limit, saves the file to `uploads/` with a sanitized UUID-prefixed name, and verifies binary magic bytes (ZIP for `.xlsx`, OLE2/XML for `.xls`, `%PDF-` for `.pdf`). Invalid, empty, or malformed files are deleted immediately.
3. **Parsing**:
   - Excel files go to `parseExcel(file, options)`. If required columns (`part_number`, `product_name`) cannot be auto-mapped, the API returns `422` with `available_columns` and a `file_id` so the user can map columns in the UI and call `POST /upload/:fileId/remap`.
   - PDF files go to `parsePdf(file)`.
4. **Validation & preview**: Every extracted record is validated with `ParsedItemSchema` (Zod). The API returns valid `items`, `preview_rows` (with `VALID` / `WARNING` / `INVALID` status), `warnings`, and `validation_errors`.
5. **Cleanup**: Clicking **Clear Upload** calls `DELETE /upload/:fileId` to remove the temporary file from `uploads/`.

### Available Backend Endpoints

- `GET /health` — Service health check
- `POST /upload` — Upload and parse `.xlsx`, `.xls`, or `.pdf` (accepts optional `column_mapping` JSON and `sheet_name`)
- `POST /upload/:fileId/remap` — Re-parse a previously uploaded Excel file with user-selected column mappings
- `DELETE /upload/:fileId` — Remove an uploaded file from `uploads/`

---

## Supported Formats, Excel Aliases & PDF Limitations

### File Restrictions
- **Extensions**: `.xlsx`, `.xls`, `.pdf`
- **Max size**: `10 MB` by default (`MAX_UPLOAD_SIZE_MB`), returning HTTP `413` if exceeded

### Supported Excel Column Aliases
- **Part Number** (`part_number`, required): `Part Number`, `Part No`, `Part #`, `PN`, `P/N`, `SKU`, `Item Code`, `Item No`, `Item Number`, `Catalog No`, `MPN`, `Model No`, `Product Code`, `Article No`, `Order Code`, `Material No`
- **Product Name** (`product_name`, required): `Product Name`, `Name`, `Description`, `Product Description`, `Item Description`, `Item Name`, `Title`, `Desc`, `Part Name`, `Material Description`
- **Manufacturer** (`manufacturer`, optional): `Manufacturer`, `Brand`, `Mfg`, `Mfr`, `Make`, `Vendor`, `Supplier`, `OEM`, `Producer`, `Company`
- **Size** (`size`, optional): `Size`, `Spec`, `Specification`, `Specifications`, `Dimensions`, `Dimension`, `Size / Spec`, `Dimensions / Spec`, `Rating`, `Capacity`

### PDF Extraction Approach & Known Limitations
- `parsePdf` extracts text per page using `pdf-parse`, skips headers/footers/URLs, and looks for key-value blocks, multi-line catalog cards (`<PART_NUMBER> [$PRICE]` followed by title and spec lines), or tabular rows. It leaves missing fields `undefined` rather than guessing and emits warnings when heuristics are uncertain.
- **No OCR**: Scanned or image-only PDFs have no text layer and fail with `EMPTY_FILE`.
- **Complex datasheet layouts**: Pinout tables, diagram callouts, and numeric matrices can still produce partial rows or miss items embedded in graphics (see [docs/real-world-pdf-testing.md](docs/real-world-pdf-testing.md)).
- **Unknown manufacturers**: If an OEM name is not in the parser's built-in list, `manufacturer` stays empty (`undefined`).
- **Excel default sheet**: `parseExcel` reads the first worksheet unless `sheetName` is passed.
