# Person B — Parser, Upload API & Ingestion UI

Person B's implementation is organized across the monorepo workspaces:

- `shared/src/schemas/parsedItem.ts` — Shared Zod `ParsedItemSchema`, upload response, manual mapping, and preview row contracts (`@persynix/shared`).
- `benchmark/` — 25-record industrial benchmark dataset (`benchmark_products.xlsx`, `benchmark_products_messy.xlsx`, `benchmark_products.pdf`, `ground_truth.json`).
- `backend/src/parsers/` — `parseExcel(file, options)` and `parsePdf(file)` with Zod validation.
- `backend/src/middleware/upload.ts` & `backend/src/routes/uploadRoutes.ts` — Secure Multer 2.x upload handling, magic-byte validation, `/uploads` storage, manual remapping, and cleanup.
- `backend/src/adapters/personAAdapter.ts` — Non-destructive adapter for Person A's `/auth/login`, `/batches`, and duplicate check APIs.
- `frontend/src/` — Next.js + Tailwind CSS login and document upload/preview workspace.
