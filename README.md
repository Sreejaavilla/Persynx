# Persynx

AI-Powered Industrial Product Research & ERP Sync.

Persynx ingests industrial product catalogs and Bills of Materials (Excel `.xlsx`/`.xls` and `.pdf`), normalizes and validates product records with shared Zod schemas, provides manual column-mapping overrides, and prepares validated batches for Person A's authentication, database persistence, and duplicate-checking backend.

---

## Project Architecture (Person B Scope)

```text
Persynx/
├── benchmark/                    # Benchmark datasets & ground truth
│   ├── benchmark_products.xlsx
│   ├── benchmark_products_messy.xlsx
│   ├── benchmark_products.pdf
│   ├── ground_truth.json
│   └── README.md
├── shared/                       # @persynix/shared — Zod schemas & TypeScript contracts
│   └── src/schemas/parsedItem.ts
├── backend/                      # @persynix/backend — Express, Multer, Excel & PDF parsers
│   └── src/
│       ├── adapters/personAAdapter.ts
│       ├── middleware/upload.ts
│       ├── parsers/
│       │   ├── excelParser.ts    # parseExcel(file, options)
│       │   ├── pdfParser.ts      # parsePdf(file)
│       │   ├── validation.ts
│       │   └── types.ts
│       ├── routes/
│       │   ├── authRoutes.ts
│       │   └── uploadRoutes.ts
│       ├── scripts/
│       │   ├── benchmarkData.ts
│       │   ├── generateBenchmark.ts
│       │   └── measureAccuracy.ts
│       ├── app.ts
│       ├── config.ts
│       └── server.ts
├── frontend/                     # @persynix/frontend — Next.js + Tailwind CSS industrial UI
│   └── src/
│       ├── app/
│       │   ├── login/page.tsx
│       │   ├── upload/page.tsx
│       │   └── page.tsx
│       ├── components/
│       └── lib/api.ts
├── uploads/                      # Uploaded file storage (gitignored except .gitkeep)
└── Person_B/                     # Person B module notes & handoff reference
```

---

## Dependencies

- **Runtime**: Node.js >= 20 (tested on Node v24.15.0), npm >= 10
- **Shared (`@persynix/shared`)**: `zod`, `typescript`
- **Backend (`@persynix/backend`)**: `express`, `multer` (2.x), `xlsx` (SheetJS), `pdf-parse` (2.x), `zod`, `cors`, `dotenv`; dev/test: `vitest`, `supertest`, `tsx`, `pdfkit`
- **Frontend (`@persynix/frontend`)**: `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `lucide-react`

---

## Setup & Installation

1. **Install all workspace dependencies:**

```bash
npm install
```

2. **Build the shared schema package:**

```bash
npm run build:shared
```

3. **Configure environment variables:**

Copy `.env.example` files as needed:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

### Environment Variables

#### `backend/.env`

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Express server port |
| `UPLOAD_DIR` | `../uploads` | Directory where uploaded files are stored |
| `MAX_UPLOAD_SIZE_MB` | `10` | Maximum allowed upload file size in MB |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin |
| `PERSON_A_API_URL` | *(empty)* | Base URL of Person A's backend (e.g. `http://localhost:5000`). Leave blank for standalone parser mode. |
| `PERSON_A_TIMEOUT_MS` | `5000` | HTTP timeout when calling Person A endpoints |

#### `frontend/.env.local`

| Variable | Default | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Person B Express backend base URL |
| `NEXT_PUBLIC_AUTH_API_URL` | *(empty)* | Optional direct URL for Person A's `/auth/login`; defaults to `NEXT_PUBLIC_API_URL` adapter |

---

## Running the Application

Start backend and frontend in separate terminals (or build for production):

```bash
# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend UI (http://localhost:3000)
npm run dev:frontend
```

For production builds:

```bash
npm run build
npm run start:backend
npm run start:frontend
```

---

## Running Tests & Benchmark Accuracy

Run the automated Vitest parser + upload API test suite:

```bash
npm test
```

Measure benchmark parsing accuracy against `benchmark/ground_truth.json`:

```bash
npm run measure:accuracy
```

Regenerate benchmark Excel/PDF files if needed:

```bash
npm run generate:benchmark
```

---

## How to Upload Excel & PDF Files

### Via Web UI

1. Open `http://localhost:3000/login` to authenticate against Person A's `/auth/login` (or click **Continue in Standalone Parser Mode** when Person A's service is offline).
2. On `/upload`, drag and drop a `.xlsx`, `.xls`, or `.pdf` file (or click to browse).
3. Review parsed items, Zod validation statuses, warnings, and—for Excel files—adjust any column mappings using the **Excel Column Mapping** dropdowns and click **Apply Mapping & Re-Parse**.
4. Use **Retry Parse** or **Clear Upload** at any time.

### Via cURL

```bash
curl -X POST http://localhost:4000/upload \
  -F "file=@benchmark/benchmark_products.xlsx"
```

With manual Excel column mapping:

```bash
curl -X POST http://localhost:4000/upload \
  -F "file=@benchmark/benchmark_products_messy.xlsx" \
  -F 'column_mapping={"part_number":"SKU / Item Code","product_name":"Description","manufacturer":"Brand","size":"Dimensions / Spec"}'
```

---

## API Endpoint Documentation

### `GET /health`
Returns service health and Person A integration status.

### `POST /upload`
Accepts `multipart/form-data` with field `file` (`.xlsx`, `.xls`, or `.pdf`) and optional `column_mapping` JSON string / `sheet_name`.
- Validates file extension, MIME type, file size limit (`413` on overflow), and binary magic bytes (`400` on spoofed/malformed files, automatically cleaning up temporary files).
- Returns `200 OK`:

```json
{
  "success": true,
  "file_id": "uuid",
  "filename": "benchmark_products.xlsx",
  "file_type": "excel",
  "total_items": 25,
  "valid_items": 25,
  "invalid_items": 0,
  "items": [
    {
      "part_number": "6205-2RS1",
      "product_name": "Deep Groove Ball Bearing Sealed",
      "manufacturer": "SKF",
      "size": "25x52x15 mm",
      "source_row": 2
    }
  ],
  "preview_rows": [],
  "mapping_suggestions": {},
  "available_columns": ["Part Number", "Product Name", "Manufacturer", "Size"],
  "detected_header_row": 1,
  "warnings": [],
  "validation_errors": [],
  "batch_integration": {
    "status": "NOT_CONFIGURED",
    "batch_id": null,
    "duplicate_check_status": "PENDING_INTEGRATION",
    "message": "..."
  }
}
```

- Returns `422 Unprocessable Entity` (`MISSING_REQUIRED_COLUMNS`) if an Excel file has unrecognized headers, including `file_id`, `available_columns`, and `mapping_suggestions` so the client can immediately call `/upload/:fileId/remap`.

### `POST /upload/:fileId/remap`
Re-parses a previously uploaded Excel file using user-selected `column_mapping`:

```json
{
  "column_mapping": {
    "part_number": "SKU / Item Code",
    "product_name": "Description",
    "manufacturer": "Brand",
    "size": "Dimensions / Spec"
  }
}
```

### `DELETE /upload/:fileId`
Deletes the stored upload file from `/uploads` and clears the upload session.

### `POST /auth/login`
Forwards `{ email, username, password }` to `${PERSON_A_API_URL}/auth/login`. Returns `503 PERSON_A_NOT_CONFIGURED` when `PERSON_A_API_URL` is unset.

### `GET /integration/status`
Reports whether `PERSON_A_API_URL` is configured and reachable.

---

## Integration Requirements for Person A

Person A owns authentication, database migrations, ERP product records, batch creation/retrieval, and duplicate checking. Person B's `PersonAAdapter` (`backend/src/adapters/personAAdapter.ts`) integrates using the following contract when `PERSON_A_API_URL` is set:

1. **`GET /health`** — Returns `2xx` when Person A's service is up.
2. **`POST /auth/login`** — Accepts `{ email?, username?, password }` and returns `{ token | access_token, user? }`.
3. **`POST /batches`** — Accepts:
   ```json
   {
     "filename": "benchmark_products.xlsx",
     "file_type": "excel",
     "items": [
       {
         "part_number": "6205-2RS1",
         "product_name": "Deep Groove Ball Bearing Sealed",
         "manufacturer": "SKF",
         "size": "25x52x15 mm",
         "source_row": 2,
         "status": "PENDING",
         "source_url": null,
         "fetched_at": null
       }
     ]
   }
   ```
   Expected response: `{ "batch_id": "...", "items": [{ "part_number": "...", "status": "PENDING", "duplicate_result": "EXACT" | "FUZZY" | "NONE", "source_url": null, "fetched_at": null }] }`.
4. **`POST /batches/:batchId/duplicate-check`** (fallback if `/batches` does not inline `items`): Returns `{ "items": [{ "part_number": "...", "status": "PENDING", "duplicate_result": "EXACT" | "FUZZY" | "NONE" }] }`.

When Person A's backend is not configured, Person B never fabricates duplicate results; preview rows honestly report `status: "PENDING"` and `duplicate_result: null` (`UNCHECKED` in the UI).
