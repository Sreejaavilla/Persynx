# Persynx Benchmark Dataset

This directory contains the benchmark files used to validate and measure the accuracy of Person B's Excel and PDF parsers.

## Files

1. `benchmark_products.xlsx` — Clean structured Excel workbook containing 25 industrial product records with canonical headers (`Part Number`, `Product Name`, `Manufacturer`, `Size`).
2. `benchmark_products_messy.xlsx` — Messy spreadsheet containing the exact same 25 records plus:
   - Merged title banner (`A1:H1`) and subtitle (`A2:H2`)
   - Merged group header row (`A4:D4`, `E4:H4`) above the actual header row (row 5)
   - Alternative header names (`SKU / Item Code`, `Description`, `Brand`, `Dimensions / Spec`)
   - Extra irrelevant columns (`Stock Status`, `Warehouse Bin`, `Unit Currency`, `Internal Notes`)
   - Scattered blank rows throughout the table
   - Inconsistent leading/trailing whitespace and spacing
3. `benchmark_products.pdf` — Multi-page PDF industrial procurement catalog containing the same 25 product records in a tabular layout with headers, footers, page numbers, and wrapped long descriptions/specifications.
4. `ground_truth.json` — Ground-truth JSON representation of the 25 expected `ParsedItem` records for automated accuracy evaluation.

## Data Provenance & Synthetic Record Notice

All 25 records in this benchmark are **synthetic sample records** modeled after realistic industrial automation and MRO catalog items from manufacturers including **SKF**, **Siemens**, **Festo**, **Schneider Electric**, **Omron**, **SMC**, **Phoenix Contact**, **ABB**, and **Bosch Rexroth**. They are provided strictly for parser testing and accuracy benchmarking, not as verified live ERP pricing or inventory data.
