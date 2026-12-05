# Persynx

Persynx is a web application for importing industrial product catalogs and Bills of Materials (`.xlsx`, `.xls`, and `.pdf`), parsing and validating product records, and saving them as authenticated batches. Batch items are classified as `EXACT`, `FUZZY`, or `NONE` against the available product data. The current ERP catalog is mock data: ERP write-back, external product research, and OCR are not implemented.

## Current Capabilities

- **Backend and database**: Express 5 API with TypeScript, PostgreSQL 16, Prisma 7, validated environment configuration, centralized error handling, and graceful shutdown.
- **Authentication**: Registration, login, and authenticated user lookup using JWT bearer tokens. The frontend keeps the access token in React memory.
- **Excel and PDF parsing**: Excel header detection and suggested/manual column mapping; text extraction and heuristic product parsing for PDFs.
- **Upload workspace**: Authenticated file upload with progress, validation warnings/errors, parsed-item preview, Excel remapping, and upload cleanup.
- **Batch processing**: Authenticated batch creation and retrieval, persisted parser results, idempotent creation, and duplicate classifications.
- **ERP mock data**: A seed command inserts the sample ERP products while skipping existing seed IDs.
- **Tests and benchmarks**: Backend Vitest/Supertest tests and parser benchmark/accuracy scripts. The frontend package does not currently define a test script.

---

## Repository Structure

```text
Persynx/
├── backend/                  # Express API, Prisma database layer, parsers, Vitest tests
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   ├── prisma.config.ts
│   ├── src/
│   │   ├── app.ts
│   │   ├── server.ts
│   │   ├── config/
│   │   │   ├── env.ts
│   │   │   └── prisma.ts
│   │   ├── middleware/
│   │   │   ├── errorHandler.ts
│   │   │   └── upload.ts
│   │   ├── parsers/
│   │   │   ├── excelParser.ts
│   │   │   ├── pdfParser.ts
│   │   │   ├── types.ts
│   │   │   └── validation.ts
│   │   ├── routes/
│   │   │   ├── health.routes.ts
│   │   │   ├── auth.routes.ts
│   │   │   ├── batches.routes.ts
│   │   │   └── uploadRoutes.ts
│   │   ├── scripts/
│   │   ├── seeds/
│   │   └── services/
│   └── tests/
├── frontend/                 # Next.js + React + Tailwind CSS UI
│   └── src/
│       ├── app/              # /login, /upload, /
│       ├── components/
│       └── lib/
├── types/
│   └── parsed-item.ts        # Shared ParsedItem interface and Zod schema (@persynx/types)
├── docs/                     # Real-world PDF parser test notes
├── benchmark/                # Benchmark Excel/PDF files and real-world PDF samples
├── uploads/                  # Uploaded files at runtime (gitignored except .gitkeep)
├── docker-compose.yml        # PostgreSQL 16 service
├── .gitignore
├── README.md
└── package.json
```

---

## Tech Stack & Libraries

- **Language & workspaces**: TypeScript, Node.js, npm workspaces (`@persynx/types`, `@persynx/backend`, `@persynx/frontend`)
- **Backend**: Express 5, PostgreSQL, Prisma 7 with the `pg` adapter, Zod 4, Multer 2, SheetJS (`xlsx`), `pdf-parse`, `bcryptjs`, and `jsonwebtoken`
- **Frontend**: Next.js 15, React 19, Tailwind CSS 4, and `lucide-react`
- **Testing & tooling**: Vitest, Supertest, `tsx`, and `pdfkit` for synthetic benchmark PDF generation

---

## Setup & Running Locally

The examples below use **PowerShell on Windows** and assume commands are run from the repository root.

### 1. Install dependencies and configure environment files

```powershell
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Create a root `.env` file for Docker Compose. Use the same database name, user, password, and port in `backend\.env`:

```dotenv
POSTGRES_USER=<LOCAL_POSTGRES_USER>
POSTGRES_PASSWORD=<LOCAL_POSTGRES_PASSWORD>
POSTGRES_DB=<LOCAL_POSTGRES_DB>
POSTGRES_PORT=5434
```

Configure `backend\.env` using `backend\.env.example`. It defines `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `UPLOAD_DIR`, `MAX_UPLOAD_SIZE_MB`, `DATABASE_URL`, `JWT_SECRET`, and `JWT_EXPIRES_IN`. Set `DATABASE_URL` to a PostgreSQL connection string matching the root Compose settings (URL-encode special characters in the password), and replace `JWT_SECRET` with a random secret of at least 32 characters. `frontend\.env.local` defines `NEXT_PUBLIC_API_URL`; the root Compose `.env` defines `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and `POSTGRES_PORT`.

`frontend\.env.local` uses `NEXT_PUBLIC_API_URL` to point to the backend API. The example file uses the local backend URL; change it if your backend is hosted elsewhere.

### 2. Start PostgreSQL and apply migrations

```bash
docker compose up -d
npm run prisma:generate
npm run build:types
npm run prisma:migrate:dev --workspace=backend
```

The Compose file starts PostgreSQL 16, binds it to localhost, and uses port `5434` by default. Its data is kept in the named `persynx_postgres_data` volume. `docker compose down` stops the service without deleting that volume.

For an existing database or deployment, `npm run prisma:migrate:deploy --workspace=backend` applies committed migrations. Check migration state with `npm run prisma:migrate:status`. Do not use `prisma db push` in place of project migrations.

### 3. Seed the mock ERP catalog

After migrations are applied:

```bash
npm run seed:erp --workspace=backend
```

The seed inserts the sample ERP products and skips records whose seed IDs already exist; it does not reset the database.

### 4. Run the application

In separate PowerShell terminals from the repository root:

```bash
npm run dev:backend
npm run dev:frontend
```

The backend is available at `http://localhost:5000` and the frontend at `http://localhost:3000`.

To build and run production versions:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## Running Tests & Checks

```bash
# Run all backend Vitest tests (root alias)
npm test
npm run test:backend

# Typecheck shared types, backend, and frontend
npm run typecheck

# Production build for all workspaces
npm run build

# Optional parser benchmark and accuracy tools
npm run generate:benchmark
npm run measure:accuracy
```

For watch mode, run `npm run test:watch --workspace=backend`. There is currently no frontend test script; frontend behavior still requires manual browser testing.

---

## Authentication

The backend exposes these endpoints:

- `POST /api/v1/auth/register` — accepts `name`, `email`, and a password of at least 12 characters; returns an access token and user.
- `POST /api/v1/auth/login` — accepts `email` and `password`; returns an access token and user.
- `GET /api/v1/auth/me` — requires `Authorization: Bearer <access-token>` and returns the authenticated user.

The frontend provides a sign-in page at `/login`; registration is currently available through the API rather than a registration page. The access token is stored only in React in-memory state, not browser storage. Reloading the page therefore requires signing in again. Logging out clears the local session, and an API `401` clears it and redirects to `/login`. Upload and batch endpoints also require a bearer token.

---

## Batch Creation & Duplicate Classification

After parsing and any Excel remapping, the upload page keeps valid parsed items separate from invalid preview rows. The user reviews the output and explicitly selects **Save Batch & Check Duplicates**; no batch is created automatically. If parsing changes after a save, the displayed result is marked stale until the updated data is explicitly saved.

- `POST /api/v1/batches` accepts JSON containing `filename` and `items`. Each item uses `part_number` and `product_name`, with optional `manufacturer`, `size`, and `source_row`. The request requires a bearer token and is limited to 250 items; `part_number` is limited to 128 characters and each other text field to 256 characters.
- The frontend sends an `Idempotency-Key` UUID for each logical save. A retry of the same unchanged request with the same key returns the existing batch instead of creating duplicate items. Keys are scoped to the authenticated user. Reusing a key with a different payload returns HTTP `409`; a database uniqueness constraint protects concurrent requests.
- `GET /api/v1/batches/:id` retrieves a saved batch and its persisted item results for the authenticated owner. After creation, the frontend fetches this endpoint and displays the persisted response.
- Item results include duplicate flag, processing status, match score when available, and `EXACT`, `FUZZY`, or `NONE` classification. The current comparison uses the available product data, including the mock ERP catalog; this does not synchronize records to an external ERP.

---

## How Upload & Parsing Work

1. **Upload**: An authenticated user drops or selects a file on `/upload` (or posts `multipart/form-data` with field `file` to `POST /upload` or `POST /api/v1/upload` with a bearer token).
2. **File checks**: Multer validates the file extension, MIME type, and size limit, saves the file to `uploads/` with a sanitized UUID-prefixed name, and verifies binary magic bytes (ZIP for `.xlsx`, OLE2/XML for `.xls`, `%PDF-` for `.pdf`). Invalid, empty, or malformed files are deleted immediately.
3. **Parsing**:
   - Excel files go to `parseExcel(file, options)`. If required columns (`part_number`, `product_name`) cannot be auto-mapped, the API returns `422` with `available_columns` and a `file_id` so the user can map columns in the UI and call `POST /upload/:fileId/remap`.
   - PDF files go to `parsePdf(file)`.
4. **Validation & preview**: Records are validated with the shared `ParsedItemSchema` (Zod). The API returns valid `items`, `preview_rows` (with `VALID` / `WARNING` / `INVALID` status), `warnings`, and `validation_errors`. Invalid rows remain visible in the preview and are excluded from batch submission.
5. **Cleanup**: Clicking **Clear Upload** calls `DELETE /upload/:fileId` with a bearer token to remove the temporary file from `uploads/`.

### Available Backend Endpoints

- `GET /api/v1/health` (and `GET /health`) — Service health check
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, and `GET /api/v1/auth/me` — Registration, login, and authenticated user lookup
- `POST /upload` (and `POST /api/v1/upload`) — Upload and parse `.xlsx`, `.xls`, or `.pdf` (requires bearer auth; accepts optional `column_mapping` JSON and `sheet_name`)
- `POST /upload/:fileId/remap` (and `POST /api/v1/upload/:fileId/remap`) — Re-parse a previously uploaded Excel file with user-selected column mappings (requires bearer auth)
- `DELETE /upload/:fileId` (and `DELETE /api/v1/upload/:fileId`) — Remove an uploaded file from `uploads/` (requires bearer auth)
- `POST /api/v1/batches` and `GET /api/v1/batches/:id` — Create an idempotent batch and retrieve its persisted results (requires bearer auth)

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

## Current Limitations

- **Upload-session storage**: Uploaded files are written to local disk, but the file-to-session registry is an in-memory `Map`. Upload sessions cannot be restored after a backend restart and are not shared across multiple backend instances.
- **ERP integration**: Duplicate classification and batch persistence are implemented, but the ERP catalog is seeded mock data. There is no external ERP write-back or product-research integration.
- **Authentication UI and persistence**: The frontend has a sign-in page but no registration page. Access tokens are not persisted across browser reloads.
- **Automated frontend tests**: The frontend workspace has no test script; browser-based validation is currently manual.
- **PDF extraction**: There is no OCR for scanned or image-only documents, and heuristic extraction may miss complex or graphic-based product data.
