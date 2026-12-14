# Week 2 Extraction Benchmark Preparation (`benchmark/pages/` & `benchmark/gold/`)

This directory holds documentation and schema validation templates for the Week 2 extraction evaluation (`npm run eval:extraction --workspace=backend`).

## Pending Confirmation From Sreeja
Before adding saved HTML pages or populating `benchmark/gold/products.json`, confirm:
1. **Manufacturer scope:** Week 1 (`benchmark/ground_truth.json` and the 28-row spreadsheets) uses **SKF, Festo, and Siemens**, whereas the Week 2 plan references **SKF, Festo, and Schneider Electric**.
2. **Item count & scope:** Keep the Week 1 **28-row** (24 canonical + 4 near-duplicate variants) ingestion benchmark unchanged, and confirm whether Week 2 gold evaluation uses 24/28 rows or a 27-item set.
3. **Festo ownership split:** Reconcile the Week 2 plan's Section 1 (`Person A: SKF and Festo`, `Person B: Schneider Electric`) vs. Section 8 (`Person A: SKF + Festo 13 rows`, `Person B: Schneider Electric 9 rows + 5 Festo rows`).

---

## 1. Required Saved HTML Pages (`benchmark/pages/`)
`backend/src/scripts/eval-extraction.ts` checks `benchmark/pages/` for at least **9 saved `.html` files** (3 per manufacturer).

- **File naming convention:**
  - `benchmark/pages/<manufacturer>-<partnumber>.html` (case-insensitive or slugified match, e.g., `SKF-6205-2RS1.html` or `skf-6205-2rs1.html`).
- **Capture command (once `expectedUrl` is confirmed):**
  ```bash
  curl -sL -A "PersynxResearchBot/0.1" "<expectedUrl>" -o "benchmark/pages/<manufacturer>-<partnumber>.html"
  ```
- If a saved HTML page lacks product specs in static HTML (requires JS rendering), set `"needsBrowser": true` in its gold entry rather than modifying the HTML.

---

## 2. Gold Labels File (`benchmark/gold/products.json`)
`benchmark/gold/products.json` must be a JSON array matching [products.schema.json](file:///c:/Persynix/2/Persynx/benchmark/gold/products.schema.json) (validated automatically by `GoldProductsFileSchema` in `backend/src/scripts/eval-extraction.ts`).

Each entry contains:
- `manufacturer` (`string`): Confirmed OEM name.
- `partNumber` (`string`): Exact part number.
- `split` (`"dev" | "holdout"`): Mark every third item `"holdout"`.
- `expectedUrl` (`string`, valid `http://` or `https://` URL): Official verified product page URL.
- `needsBrowser` (`boolean`): `true` if static HTML lacks rendered specifications.
- `expected` (`object`): Ground-truth values copied directly from the verified page text (**never invented**; use `null` whenever the page does not state the field):
  - `dimensions`: `string | null`
  - `material`: `string | null`
  - `operatingTemperature`: `string | null`
  - `weight`: `string | null`
  - `description` *(optional)*: `string | null`
- `hasDatasheet`, `hasCad`, `hasImage` (`boolean`): Whether the verified page provides each asset type.
- `notes` *(optional `string`)*: Verification notes (e.g., `"page lists no material"`).
