# Real-World PDF Parser Evaluation

To verify `parsePdf()` beyond the clean PDFKit benchmark, we tested against two publicly downloadable manufacturer datasheets/catalogs from AutomationDirect:

1. `benchmark/real-world/automationdirect_click_analog_io.pdf` (11 pages, 1.6 MB) — CLICK PLC Analog I/O & Accessories catalog section containing multi-line product cards, prices, wiring diagrams, compatibility matrices, and power-budget tables.
2. `benchmark/real-world/automationdirect_p2_io.pdf` (7 pages, 1.9 MB) — Productivity2000 `P2-RS` Remote Slave Module datasheet containing overview text, pinout tables, and rotary switch instructions.

## Improvements Implemented From Real-World Findings

- **Catalog-card block parsing**: Added multi-line lookahead for `<PART_NUMBER> [\t $PRICE]` headings followed by title and specification lines (e.g., `C0-04AD-1`, `TW-SD-MSL-2`, `SE-ANT250`, `P2-RS`), preventing prices (`$128.00`) from being misclassified as `product_name`.
- **False-positive filtering**: Filtered out compliance standards (`IEC60068-2-6`, `EN61000-4-2`), connector/interface labels (`RJ45`, `USB`), unit-suffixed numbers (`4-channel`, `11-pin`, `15ft`, `1.7mm`), prose product-family words (`Productivity2000`), and numeric-only table cells.
- **No fabricated fields**: When a card or table row does not explicitly mention a manufacturer or size/specification, `manufacturer` and `size` remain `undefined` and a warning is emitted.
- **Shared contract preservation**: `ParsedItem.source_row` stores the 1-based PDF page number (`number`), while internal preview/warning metadata preserves `"page X, line Y"`.

## Observed Limitations

- **Unstructured datasheet prose & pinout/compatibility tables**: Multi-column current-consumption or pinout tables without product-name columns can still yield occasional partial/uncertain rows (flagged with `PDF_LOW_CONFIDENCE_MANUFACTURER` or `PDF_UNCERTAIN_RECORD`), and diagram callouts with part numbers + short text (`with D2-DSCBL`) are heuristically extracted unless excluded.
- **Scanned / image-only PDFs**: `pdf-parse` extracts embedded text streams only; scanned PDFs without an OCR text layer return `EmptyFileError`.
- **Wrapped multi-line specifications**: Long multi-paragraph descriptions are truncated/sampled around detected unit anchors rather than using LLM summarization.
