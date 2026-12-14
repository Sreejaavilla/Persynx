# Persynx Benchmark Dataset (Day 2)

## 1. Purpose
This benchmark dataset validates and measures the extraction accuracy of Persynx's Excel and PDF ingestion parsers against **real, manufacturer-verified industrial product records**, realistic spreadsheet formatting imperfections, intentionally missing optional attributes, and near-duplicate SKU formatting variations.

---

## 2. Benchmark Files

| File | Description |
|---|---|
| `benchmark_products.xlsx` | Clean reference Excel workbook (`Products` sheet). Row 1 has canonical headers (`Part Number`, `Product Name`, `Manufacturer`, `Size`), followed by 28 data rows (24 unique verified products in rows 2–25 + 4 near-duplicate formatting variations in rows 26–29) with no blank rows. Three `Size` cells (rows 14, 24, 25) are intentionally empty. |
| `benchmark_products_messy.xlsx` | Messy Excel workbook (`Legacy_Export` sheet) containing the exact same 28 underlying records, wrapped with realistic spreadsheet imperfections (merged banners, row-5 headers, alternative column names, extra irrelevant columns, scattered blank rows, and leading/trailing whitespace). |
| `benchmark_products.pdf` | 2-page selectable-text PDF catalog containing the exact same 28 records in a multi-page tabular layout with repeated column headers and page numbers (`Page 1 of 2`, `Page 2 of 2`). |
| `ground_truth.json` | Valid JSON array of the 24 expected `ParsedItem` objects in clean-sheet order (rows 2–25), using trimmed values and `source_row` pointing to the clean Excel row. Near-duplicate variations are excluded from this canonical array and mapped below. |
| `real-world/` | Existing real-world AutomationDirect PDF samples (`automationdirect_click_analog_io.pdf`, `automationdirect_p2_io.pdf`) preserved for real-world PDF testing. |

---

## 3. Dataset Summary & Manufacturers
- **Verified unique products:** **24** (across 3 manufacturers, 8 products each)
- **Near-duplicate formatting variations:** **4** (not counted as separate verified products)
- **Total data rows in Excel / PDF:** **28**
- **Manufacturers included:**
  - **SKF** (8 bearings: deep groove ball, spherical roller, angular contact ball, cylindrical roller)
  - **Festo** (8 pneumatic components: ISO & compact cylinders, solenoid valve, filter regulator, push-in fitting, tubing)
  - **Siemens** (8 automation & control products: S7-1200 CPUs & I/O module, SITOP power supplies, SIRIUS contactors & motor starter protector)

---

## 4. Official Source Manifest (24 Verified Products)

Every canonical part number was verified directly against official manufacturer product pages or official manufacturer PDF catalogs (not search-result snippets):

| Clean Row | Part Number | Product Name | Manufacturer | Size | PDF Page | Official Verification Source |
|---|---|---|---|---|---|---|
| 2 | `6205-2RSH` | Deep Groove Ball Bearing with Contact Seals | SKF | `25x52x15 mm` | 1 | [SKF 6205-2RSH](https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6205-2RSH) & SKF Rolling Bearings Catalogue PUB BU/P1 17000/1 EN |
| 3 | `6204-2RSH` | Deep Groove Ball Bearing with Contact Seals | SKF | `20x47x14 mm` | 1 | [SKF 6204-2RSH](https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6204-2RSH) & SKF Catalogue 17000/1 EN |
| 4 | `6308-2Z` | Deep Groove Ball Bearing with Metal Shields | SKF | `40x90x23 mm` | 1 | [SKF 6308-2Z](https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6308-2Z) & SKF Catalogue 17000/1 EN |
| 5 | `6004-2Z` | Deep Groove Ball Bearing with Metal Shields | SKF | `20x42x12 mm` | 1 | [SKF 6004-2Z](https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6004-2Z) & SKF Catalogue 17000/1 EN |
| 6 | `6206-2RSH` | Deep Groove Ball Bearing with Contact Seals | SKF | `30x62x16 mm` | 1 | [SKF 6206-2RSH](https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6206-2RSH) & SKF Catalogue 17000/1 EN |
| 7 | `22210 E` | Spherical Roller Bearing Cylindrical Bore | SKF | `50x90x23 mm` | 1 | [SKF 22210 E](https://www.skf.com/group/products/rolling-bearings/roller-bearings/spherical-roller-bearings/productid-22210%20E) & SKF Catalogue 17000/1 EN |
| 8 | `3205 A` | Double Row Angular Contact Ball Bearing | SKF | `25x52x20.6 mm` | 1 | [SKF 3205 A](https://www.skf.com/group/products/rolling-bearings/ball-bearings/angular-contact-ball-bearings/double-row-angular-contact-ball-bearings/productid-3205%20A) & SKF Catalogue 17000/1 EN |
| 9 | `NU 205 ECP` | Single Row Cylindrical Roller Bearing | SKF | `25x52x15 mm` | 1 | [SKF NU 205 ECP](https://www.skf.com/group/products/rolling-bearings/roller-bearings/cylindrical-roller-bearings/single-row-cylindrical-roller-bearings/productid-NU%20205%20ECP) & SKF Catalogue 17000/1 EN |
| 10 | `DSBC-50-100-PPVA-N3` | ISO cylinder DSBC-50-100-PPVA-N3 | Festo | `50 mm Bore x 100 mm Stroke` | 1 | [Festo 1366952](https://www.festo.com/us/en/a/1366952) |
| 11 | `ADVU-40-25-P-A` | Compact cylinder ADVU-40-25-P-A | Festo | `40 mm Bore x 25 mm Stroke` | 1 | [Festo 156544](https://www.festo.com/us/en/a/156544) |
| 12 | `ADN-32-50-A-P-A` | Compact cylinder ADN-32-50-A-P-A | Festo | `32 mm Bore x 50 mm Stroke` | 1 | [Festo 536275](https://www.festo.com/us/en/a/536275) |
| 13 | `DSNU-25-100-PPV-A` | ISO cylinder DSNU-25-100-PPV-A | Festo | `25 mm Bore x 100 mm Stroke` | 1 | [Festo 19248](https://www.festo.com/us/en/a/19248) |
| 14 | `VUVG-L14-T32U-AT-G18-1P3` | Air solenoid valve VUVG-L14-T32U-AT-G18-1P3 | Festo | *(empty)* | 1 | [Festo 566497](https://www.festo.com/us/en/a/566497) |
| 15 | `MS4-LFR-1/4-D7-CRM-AS` | Filter regulator MS4-LFR-1/4-D7-CRM-AS | Festo | `G1/4, 5 um, 0.5-12 bar` | 1 | [Festo 529152](https://www.festo.com/us/en/a/529152) |
| 16 | `QS-8-6` | Push-in connector QS-8-6 | Festo | `8 mm to 6 mm OD` | 1 | [Festo 153038](https://www.festo.com/us/en/a/153038) |
| 17 | `PUN-H-8X1,25-SW` | Plastic tubing PUN-H-8X1,25-SW | Festo | `8 mm OD x 5.7 mm ID` | 1 | [Festo 197392](https://www.festo.com/us/en/a/197392) |
| 18 | `6ES7214-1AG40-0XB0` | SIMATIC S7-1200 CPU 1214C DC/DC/DC | Siemens | `110x100x75 mm, 24V DC` | 1 | [Siemens 6ES7214-1AG40-0XB0](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=6ES7214-1AG40-0XB0&SiepCountryCode=OE) & Catalog ST 70 |
| 19 | `6ES7223-1BL32-0XB0` | SIMATIC S7-1200 Digital I/O SM 1223 16 DI/16 DO | Siemens | `70x100x75 mm` | 1 | [Siemens 6ES7223-1BL32-0XB0](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=6ES7223-1BL32-0XB0&SiepCountryCode=OE) & Catalog ST 70 |
| 20 | `6ES7212-1AE40-0XB0` | SIMATIC S7-1200 CPU 1212C DC/DC/DC | Siemens | `90x100x75 mm, 24V DC` | 1 | [Siemens 6ES7212-1AE40-0XB0](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=6ES7212-1AE40-0XB0&SiepCountryCode=OE) & Catalog ST 70 |
| 21 | `6EP1334-2BA20` | SITOP PSU100S Stabilized Power Supply 24V/10A | Siemens | `70x125x120 mm, 24V DC / 10A` | 2 | [Siemens 6EP1334-2BA20](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=6EP1334-2BA20&SiepCountryCode=OE) & Catalog KT 10.1 |
| 22 | `6EP1332-1SH71` | SIMATIC S7-1200 Power Module PM1207 24V/2.5A | Siemens | `70x100x75 mm, 24V DC / 2.5A` | 2 | [Siemens 6EP1332-1SH71](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=6EP1332-1SH71&SiepCountryCode=OE) & Catalog KT 10.1 |
| 23 | `3RT2026-1BB40` | SIRIUS Power Contactor 3-Pole AC-3 25A 24V DC | Siemens | `Size S0, 25A / 11 kW` | 2 | [Siemens 3RT2026-1BB40](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=3RT2026-1BB40&SiepCountryCode=OE) |
| 24 | `3RT2015-1BB41` | SIRIUS Power Contactor 3-Pole AC-3 7A 24V DC | Siemens | *(empty)* | 2 | [Siemens 3RT2015-1BB41](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=3RT2015-1BB41&SiepCountryCode=OE) |
| 25 | `3RV2011-1JA10` | SIRIUS Motor Starter Protector Class 10 7-10A | Siemens | *(empty)* | 2 | [Siemens 3RV2011-1JA10](https://mall.industry.siemens.com/mall/en/internationalenergytechnikltd/Catalog/Product?mlfb=3RV2011-1JA10&SiepCountryCode=OE) |

---

## 5. Near-Duplicate Test Cases (Formatting Variations)

Rows 26–29 in `benchmark_products.xlsx` (and their corresponding rows in `benchmark_products_messy.xlsx` and page 2 of `benchmark_products.pdf`) are deliberate formatting variations of existing verified records. They are **not** included as independent records in `ground_truth.json`.

| Clean Row | Variant Part Number | Canonical Part Number | Canonical `source_row` | Manufacturer | PDF Page | Variation Description |
|---|---|---|---|---|---|---|
| 26 | `6205 2RSH` | `6205-2RSH` | 2 | SKF | 2 | Hyphen replaced by space |
| 27 | `NU205-ECP` | `NU 205 ECP` | 9 | SKF | 2 | Spaces removed / replaced with hyphen |
| 28 | `dsbc 50 100 ppva n3` | `DSBC-50-100-PPVA-N3` | 10 | Festo | 2 | Lowercased with spaces replacing hyphens |
| 29 | `6ES72141AG400XB0` | `6ES7214-1AG40-0XB0` | 18 | Siemens | 2 | Hyphens stripped (compact SKU string) |

---

## 6. Messy Excel Deliberate Imperfections (`benchmark_products_messy.xlsx`)

1. **Merged title banners above the table:** `A1:G1` (title), `A2:G2` (subtitle), and `A4:D4` / `E4:G4` (group headers).
2. **Non-row-1 header:** Actual column headers appear on **row 5**.
3. **Alternative column names:** `SKU`, `Description`, `Brand`, `Dimensions` (with leading/trailing spaces on selected headers).
4. **Irrelevant extra columns:** `Stock Status`, `Warehouse Bin`, and `Notes`.
5. **Scattered blank and whitespace-only rows:** Blank row at row 6, blank rows every 6 records, a whitespace-only row after index 14, and trailing blank rows.
6. **Leading/trailing whitespace & inconsistent spacing:** Applied to selected cells across `SKU`, `Description`, `Brand`, `Dimensions`, and intentionally empty `Dimensions` cells (mix of `null` and `'   '`).

---

## 7. Using `ground_truth.json` & Shared `ParsedItem` Contract

### Measuring Parser Accuracy
- `ground_truth.json` is a JSON array of the 24 canonical `ParsedItem` records in clean-sheet order (`source_row` 2 through 25).
- Compare parsed output against `ground_truth.json` after trimming whitespace:
  - **Clean Excel (`benchmark_products.xlsx`)**: Verify exact match on `part_number`, `product_name`, `manufacturer`, `size` (omitted/`undefined` for rows 14, 24, 25), and `source_row`. Rows 26–29 should be recognized as near-duplicate variants of rows 2, 9, 10, 18 once duplicate normalization is implemented.
  - **Messy Excel (`benchmark_products_messy.xlsx`)**: Verify identical normalized product fields as clean Excel (note: `source_row` in messy Excel will reflect the messy sheet's row numbers, not clean rows 2–25).
  - **PDF (`benchmark_products.pdf`)**: Verify extracted product fields against `ground_truth.json` and expected PDF page numbers from Section 4 above (`source_row` in PDF parsing represents the 1-based PDF page number per `docs/real-world-pdf-testing.md`).

### Shared `ParsedItem` Contract (`types/parsed-item.ts`)

| `ParsedItem` field | Intended backend field |
|---|---|
| `part_number` | `part_number` |
| `product_name` | `product_name` |
| `manufacturer` | `manufacturer` |
| `size` | `size` |
| `source_row` | Parser provenance |

> **Status:** `types/parsed-item.ts` matches the agreed 5-field `ParsedItem` contract unchanged. Mapping to Person A's `batch_items` table is **awaiting confirmation from Person A** (Person A's backend, migrations, and database modules are not present in this repository).

---

## 8. Known Limitations
- **PDF multi-word / space-separated SKUs:** SKF designations like `22210 E`, `3205 A`, `NU 205 ECP`, and near-duplicate variants `6205 2RSH` and `dsbc 50 100 ppva n3` contain spaces; naive whitespace-delimited PDF tokenizers may split or miss them until Day 4+ PDF parser improvements are applied.
- **Intentionally omitted `Size` values:** Three verified items (`VUVG-L14-T32U-AT-G18-1P3`, `3RT2015-1BB41`, `3RV2011-1JA10`) leave `Size` empty intentionally because overall housing dimensions were not present on the fetched summary pages; parsers must leave `size` `undefined` rather than guessing.
- **Backend parser test contract:** `backend/tests/parsers.test.ts` expects all 28 benchmark rows (24 canonical ground-truth products plus 4 formatting variants), as documented above.

---

## 9. Week 2 Extraction Benchmark Preparation (Pending Confirmation)
The Week 1 28-row ingestion benchmark above (`benchmark_products.xlsx`, `benchmark_products_messy.xlsx`, `benchmark_products.pdf`, `ground_truth.json`) remains unchanged. For Week 2 extraction evaluation (`npm run eval:extraction --workspace=backend`):
- See [benchmark/gold/README.md](gold/README.md) and [benchmark/gold/products.schema.json](gold/products.schema.json) for the required 9 saved HTML pages in `benchmark/pages/` and the `benchmark/gold/products.json` schema.
- **Pending Sreeja's confirmation before populating files:** Week 1 uses **SKF, Festo, and Siemens** (`24` canonical / `28` rows), whereas the Week 2 plan specifies **SKF, Festo, and Schneider Electric** (`27` rows) with differing Festo row splits across Section 1 vs. Section 8. No synthetic HTML pages or gold answers will be fabricated until confirmed.
