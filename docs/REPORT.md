# Calculation reports and independent checks

The report belongs to one scenario, one input hash and one engine run. The active ledger refers to one identified replication. Other replications are represented by their seeds and full summaries. The comparison register carries each alternative's run ID, settings, evidence and decision separately. Model selection matters. Quick analysis uses its own input source and analytical assumptions even if the scenario also contains a DES profile.

## Review workflow

1. Calculate the scenario and open the report preview. Choose the TIA summary or the detailed report. In the detailed report the 23 sections progress from scope and source data through assumptions, equations, calculation steps, substitutions, intermediate and displayed results, storage, uncertainty, alternatives, verification, limitations and supporting records.
2. Select any metric for its transitive calculation dependencies. To retain a complete method record keep sections 6–16 and 19–23. The preview shows up to 10 rows per table. The scope, run ID and units identify the evidence behind each result.
3. Use the local export dialog to save a report or archive. Before file generation the exporter checks that the scenario still has the SHA-256 hash of the run after schema validation. A changed input requires recalculation. JSON import reads the project and recalculates instead of trusting stored results.
4. Share raw files only after reviewing confidentiality. The archive, workbook, ordinary reports and JSON retain source fields. Project JSON includes other scenarios. The private AI handoff uses a separate allowlist of technical fields, excludes names, free-text records and class-specific identifiers, and omits identifying source descriptions. Numeric data, including relative observations, may still identify a study. Inspect the preview before copying. The AI Markdown file works without clipboard access. No data is automatically sent to any AI service.

## Evidence and formats

- The common report model reads the engine trace and ledger. Equations, operands, dependencies, source references, event IDs, raw values and display values remain associated with their original steps. Comparisons use engine-produced absolute and percentage differences, project criteria, confidence bounds and reasons. An unavailable relative difference is N/A, including a zero baseline.
- A4 PDF and editable DOCX include the chart when the cover or results section is selected. Thai fonts are embedded. Equations are typeset from engine TeX using KaTeX and browser MathML, with linear text fallback. Word equation images carry the source in alternative text. Markdown and XLSX retain the equation source. DOCX line wrapping and pagination may vary with the viewer.
- SVG and PNG show actual event-state intervals for DES. The platoon chart covers the first cycle, while the registered metrics cover the full measurement period. Analytical charts show system probability mass including the upper tail when supported. Otherwise they show demand and capacity. Neither chart generates results.
- Standalone CSV contains the selected vehicle ledger for DES and the selected trace for Quick. Source strings with formula-like prefixes receive a leading apostrophe in CSV. XLSX stores user text as strings. Spreadsheet formulas are independent checks of flow balance, waiting-time arithmetic, duration sums or nominal rates. The source of the engineering results is the unrounded engine output.
- The ZIP includes PDF, DOCX, XLSX, Markdown, the project and run JSON, graph files, a private AI handoff, font notices, a structural project schema, the versioned method and formula documents and CSVs for all applicable registers. The manifest records run metadata, byte counts, SHA-256 checksums and row counts excluding CSV headers. The manifest itself is excluded from the checksum list. These checksums support consistency checks and do not certify authorship.
- Scope selection affects the narrative. The underlying data package preserves full input and run evidence. PDF and DOCX show at most 1,200 rows per table. XLSX shows up to 50,000 rows per sheet and flags unusually long cells above 32,000 characters. Truncated tables state their scope. Use ZIP data CSVs and JSON for the complete records. Browser memory is a practical constraint for very large event ledgers and design grids. The generators run locally and large documents can temporarily occupy the browser.

## Interpretation

The definition of queue length excludes vehicles receiving service. The physical occupied length includes service positions under the selected geometry. Spillback duration uses the union of positive-duration intervals above the boundary. Vehicle-seconds are a separate integral. Rates use actual admission or departure semantics recorded by the model. The time-weighted CDF, arrival-state distribution, waiting cohort and replication maxima are separate populations. The 95% Wilson interval concerns the proportion of independent replications with any exceedance. Bootstrap intervals use the replication as the unit of resampling. Deterministic runs make no field-probability claim. Neither a percentile nor a project example is a regulatory acceptance limit.

## Reproduction

Run from the repository root after the pinned npm install and Playwright Chromium installation.

~~~powershell
npx vitest run tests/report.test.ts
node tests/report-files.mjs
python tests/report_inspect.py
~~~

The last command needs pypdf, openpyxl and python-docx. The browser harness starts a private local Vite fixture and downloads the files into output/report-checks. It checks every manifest entry and inspects actual workbook, archive, Word, Markdown, chart and CSV content. The Python reader independently checks PDF text and page identifiers, Word tables, workbook formulas and raw rows. Cases include G08, A01, fixed service, instability, empty demand, an alternative grid and an independent seed with a selected second replication. To review print layout, render the PDF and convert the DOCX with LibreOffice using a separate user profile. These tests support software verification only. FIELD VALIDATION PENDING.

## Fonts

The report font files are licensed under SIL OFL 1.1. See src/report/fonts/OFL.txt. DOCX embeds Noto Sans Thai 2.002. PDF and SVG use a renamed QA Report derivative at weights 400 and 700. Its static Thai faces retain Thai shaping and add missing Greek and technical glyphs from Noto Sans 2.015 and Sarabun 1.000. Source font licenses and copyright notices accompany the project. The browser formula rendering uses the platform MathML font.
