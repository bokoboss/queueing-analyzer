# Queueing Analyzer 2.0 · verification record

Local Windows run on 29 December 2026. Application revision **972600a2d2a050a5ec2b25cf8410bd64a9c644e8** on `codex/queueing-analyzer-v2`. The final documentation checkpoint follows that application revision. Baseline `ffafbb7936c005032907b8a3a5148424c30694ff`. No deployment, tagging or change to the remote branch.

The [independent review](INDEPENDENT_REVIEW.md) records the QA2 Master Brief checks and the 2.0.1 and 2.0.2 corrections. The pre-2.0.2 download set is preserved in `output/baseline-65a5e14/samples`. The review started at `6ec85c746097d7519c14e0907c2c792e165a8b78`. The earlier local sample with run ID `645918e78575-1-860a3116` is retained in `output/baseline-6ec85c7/samples` separately from the retest.

## Scope and decisions

| Check | Evidence | Finding |
|---|---|---|
| Software | Locked clean install, legacy probe, lint, strict TS, static build, notices, automated tests | Passed for this local configuration |
| Numerical | Independent Python, event-by-event timelines, hand calculations, probability sums | Passed the defined cases |
| Statistical | Prespecified S01, identical timestamp fixtures and independent streams | Passed the specified tolerances |
| Interface | Chromium at four viewport sizes, keyboard checks, seven automated accessibility scans and image review | Passed for exercised paths. See [visual review](../design-qa.md) |
| Report readback | Sixteen browser-generated ZIP variants and one full UI package, plus direct downloads | Values, run identities, checksums, rows and representative rendered pages checked |
| Field validation | No as-built geometry, headways, detector data or independent observation days supplied | **FIELD VALIDATION PENDING** |
| Release | No sign-off or production deployment request | Pending field evidence and release approval |

## Reproduce

Node.js 24.14.0 with npm 11.14.1. Python 3.14.3 and NumPy 2.4.4 for the reference calculations. A separate local Python installation with pypdf, openpyxl and python-docx was used to read Office and PDF files. Playwright installed Chromium. The 2.0.2 retest used desktop Excel and Word 16.0 build 20625. The 2.0.1 cross-check used LibreOffice under a separate user profile. Poppler produced page images.

~~~powershell
npm ci --no-fund --no-audit
npx playwright install chromium --only-shell
npm run verify
npm run test:reports
python -B tests/verify_reference.py --with-qa2
python -B tests/report_inspect.py
python -B tests/review_exports.py
python -B tests/review_ui.py
node tests/analytical-benchmark.mjs
~~~

Omit the `--with-qa2` option on machines without the original private handoff. Only run that option against the trusted local reference scripts. It checks the 18 supplied hashes, executes the two supplied Python programs and compares their outputs with the independent fixtures. All 18 matched. The complete output of check.py matched golden.json. No file in the handoff was rewritten. The analytical and DES tests also run from the versioned numerical fixtures without that directory.

The clean install used the lockfile and the installed ExcelJS dependency overrides. The production dependency audit at the time of this check returned zero reported vulnerabilities. This is a package-tree check only. Some transitive dependencies still have deprecation notices. The Vite build removed unrecognized pure annotations in Zod and completed. The distribution contains compiled assets, index.html and THIRD-PARTY-NOTICES.txt. No handoff, legacy, tests or local output directory was present. On Windows, close another running preview before reinstalling so npm can replace esbuild.

## Automated results

The last `npm run verify` exited successfully. Vitest passed **145 / 145** in fourteen files in 7.27 s. Playwright passed **32 / 32** in 1.1 min with two workers across 1920 × 1080, 1440 × 900, 1366 × 768 and 390 × 844. Zero failed or skipped in either suite. Timings depend on hardware and process load.

| Suite | Passed | Coverage |
|---|---:|---|
| Analytical | 60 | Existing model parity, stability, independent grids, probabilities, finite capacity, sensitivity, C01 |
| DES | 43 | D01–02, G08–03, S01, C02, random draws, worker reproducibility, state conservation, interruptions, eligibility, geometry, quarter hours, selected distribution entries |
| Design | 12 | Enumeration, overrides, unavailable answers, zero denominators, thresholds, interval overlap, independent confirmation |
| Import and examples | 5 | Gate allocations, totals, carry across midnight, invalid or duplicated splits, both JSON projects |
| Report | 9 | Dependencies and scope, numerical agreement, escaping, privacy, stale inputs and file creation |
| Additional import and export review | 8 | Civil dates, allocation, measurement cohort, alternate limits, redaction, matched confirmation, stale comparisons, equation grouping and chart scope |
| [Quantization](../tests/quantization.test.ts) | 7 | Decimal demand multipliers, gate tie order, event boundaries, signed half ticks, count rows, warm-up and micrometre comparisons |
| [Independent timeline](../tests/des-timeline.test.ts) | 1 | 432 shared FCFS cases, 12,960 one-second states, vehicle starts and departures, rejection and censoring |

For performance context see the separate recorded [analytical benchmarks](ANALYTICAL.md) and [DES protocol](DES.md). The performance exercise is not a browser memory guarantee. Only the selected replication stores its detailed ledger in memory. Large export files, repeated trials and long traces remain subject to local resources.

## Analytical and deterministic anchors

General analytical tolerance was absolute 10⁻¹¹ plus relative 10⁻¹⁰ times the absolute reference unless a test states its own bound. DES integer and millisecond comparisons are exact. The general DES floating check uses absolute and relative 10⁻⁹. The 90-digit Python oracle reproduced 16 M/M/c cases, four M/D/1 and nine M/M/1/K cases at a service rate of 450 per hour per channel. It also reproduced three critical and nine finite multi-channel checks.

| Case | Observed check |
|---|---|
| A01 / C01 | At 300/450, ρ = 2/3. M/M/1 gives Wq 16 s and Lq 4/3. M/D/1 gives 8 s and 2/3 with no service variance |
| A02 | M/M/2 at 650 and 450 per lane gives Lq 1.5749103943 and Wq 8.722581 s. The one-lane overload does not hide the two-lane estimate |
| A03 | M/M/1/5 at equality gives PK 1/6, L 2.5, Lq 5/3 and Wq 16 s. Both ±0.000001 perturbations are continuous. The original positive perturbation returned L = 0 |
| A04 | P(N > 15) = 0.9¹⁶. Retained probability tail and normalization, zero demand, invalid c and K and unavailable stationary estimates checked |
| D01 | 300 arrivals every 12 s with constant 8 s service, mean wait 0 s and peak occupancy 1 |
| D02 | Three simultaneous arrivals, two shared channels, 10 s service, waits 0, 0 and 10 s |
| U01 | New / duplicate / save as / reopen / cancel, automatic local save, rejected invalid JSON, legacy values recalculated from inputs, spreadsheet paste and upload, language, stale state, keyboard and mobile |
| C02 | At 18 s G08 has 10 arrivals and 2 departures, Q = 7, service = 1, N = 8, X = 48 m. Changing to G03 cleared the overflow warning |
| C03 | Compared records, formulas, raw values and generated downloads in both languages. A JSON replay had a new run ID, identical scenario hash and identical metrics |

### Gate benchmark

Thirty groups of ten vehicles, 120 s cycles and 2 s between arrivals. One service channel, pitch 6 m and usable storage 30 m. The independent FCFS check compared every event state.

| Case | Service s | Mean wait s | Peak N | Peak m | Overrun m | Elapsed over s | Episodes |
|---|---:|---:|---:|---:|---:|---:|---:|
| G08 | 8 | 27 | 8 | 48 | 18 | 840 | 30 |
| G06 | 6 | 18 | 7 | 42 | 12 | 480 | 30 |
| G04 | 4 | 9 | 6 | 36 | 6 | 60 | 30 |
| G03 | 3 | 4.5 | 4 | 24 | 0 | 0 | 0 |

In G08 each group waits 0, 6, …, 54 seconds. Total waiting is 30 × 270 = 8,100 vehicle-seconds over 300 arrivals. The tail first crosses at 12 s, returns to the limit at 40 s and repeats once per group. Elapsed exceedance equals 30 × 28 = 840 s, 14 minutes, or 23.333% of the hour. Excess occupancy integrates to **1,560 vehicle-seconds**. These are different units. All 300 departed, with zero residual. Quarter-hour counts were 80, 70, 80 and 70. A deterministic occurrence is not a field probability.

## S01 and Monte Carlo

With 60 fixed replications, one hour of warm-up, eight hours measured and up to two hours of follow-up, each time-average Q and mean wait was within the prespecified 8% relative tolerance, with no censored vehicles. Mean simulated waits in seconds and replication bootstrap intervals were 15.7231 [15.1783, 16.2420] for M/M/1, 7.9589 [7.7728, 8.1419] for M/D/1 and 8.5730 [8.3384, 8.8237] for M/M/2. See [DES](DES.md) for queue means, assumptions and limitations.

The fixed-count random-arrival case differs from G08. Identical timestamps in 100 independent NumPy fixtures yielded exact millisecond agreement. For 10,000 runs, NumPy gave mean elapsed exceedance 52.3842053 s and run hit share 0.9085. TypeScript gave 52.5098693 s and 0.9067 with Wilson 95% interval [0.900842, 0.912245]. Both differences were below four combined standard errors. No seed was adjusted to force agreement.

## Delivered samples

The UI sample in `output/samples` has run ID `2bfec7e864e6-1-4dd139a2`. Its full JSON hash of scenario inputs, file checksums and counts are in `verification.json`. Fresh runs generate new IDs and timestamps. The full Thai report covers 23 sections on 104 PDF pages, with four-page summaries in both Thai and English. The DOCX contains 30 tables and rendered as 87 pages in Microsoft Word. The workbook has 33 sheets. The G08 fixture workbook returned matching balance, mean wait, total exceedance, peak length and arrivals when Excel recalculated a copy with the cached values removed. There were 300 vehicle rows, 900 events, 541 history records including the terminal record, 30 episodes, 104 calculation steps and four alternatives. The ZIP manifest covers 44 files, including the local method documentation and schema. The PNG is 2750 × 880 pixels. The SVG was parsed as XML.

Browser downloads and independent readback covered G08, A01 and its fixed service variant, A02, A03, unstable and decimal-critical cases, zero demand, a seeded run, a deterministic grid, warm-up with rejection, incomplete follow-up, unequal lane limits, imported demand, a decimal gate split across midnight and pilot/confirmation under `output/report-checks`. Inspection included PDF text and run IDs on every page, DOCX tables and header, XLSX types and formulas, Markdown and AI text, CSV lengths, JSON replay, chart formats and archive hashes. Representative pages were inspected visually. Other Word, Excel, browser and printer combinations can paginate differently. For long tables use the full archived CSV and JSON data as described in [report limits](REPORT.md).

## Independent file arithmetic

[Export checks](../tests/review_exports.py) reconstruct measurement counts, duration-weighted means and quantiles, union intervals, cohort waiting times and replication risk from CSV columns. Separate fractions provide a small-system analytical reference. The program checks JSON, XLSX, trace IDs, units and baseline links. Desktop Excel recalculated 16 fixture workbooks and the UI workbook using [the cache removal procedure](REPORT.md). Each of the 79 check rows retained both formulas and matched the expected value and zero difference within absolute tolerance 10⁻⁹ or relative tolerance 10⁻¹⁰. [Native Office readback](../tests/review_desktop.py) checked run identity, version and pagination on 476 Word pages from fixtures and 87 pages from the UI sample. These are separate from the application PDF files. [UI readback](../tests/review_ui.py) reconciles the browser ZIP and standalone files, checks the fresh replay and writes verification.json only after successful checks.

Earlier performance measurements on 2.0.1 provide context. The revised analytical benchmark used 100 timed repetitions of all 29 cases on a Windows x64 Core Ultra 9 275HX with 31.43 GiB RAM. Median batch time was 20.07 ms and P95 was 21.20 ms. Peak process RSS was 103.84 MiB. For K = 100,000 the median was 10.64 ms across 20 samples and P95 was 12.30 ms. Cumulative peak RSS was 209.97 MiB. A separate S01 retest measured 5.31 s for the 10,000-replication comparison, with test process peak RSS of 423,976 KiB.

## Remaining work

Collect independent field data using [the survey protocol](FIELD_VALIDATION.md), have a qualified reviewer confirm applicability and study criteria, review production hosting and permissions, and repeat a manual accessibility and file-viewer review before a release. No network traffic model, regulatory approval, validated site accuracy or release authorization follows from these tests.
