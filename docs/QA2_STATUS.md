# R0–R7 implementation log

## Follow-up testing · 29 December 2026

Application revision `972600a2d2a050a5ec2b25cf8410bd64a9c644e8` uses engine 2.0.2 and project schema 2. Decimal tie handling now covers gate allocation, scaled counts, time and geometry. The [verification record](VERIFICATION_REPORT.md) includes 145 tests, 32 Chromium workflows, 432 independent timelines and native Office checks on 16 fixtures plus one separate UI package. Re-import affected source data before replaying older scenarios. Field validation and release approval remain pending.

## Second independent review · 29 December 2026

Application revision `9da14641a794269463634931c4b6cac9db854139`, engine 2.0.1. See the [item-by-item independent review](INDEPENDENT_REVIEW.md) for effects, corrections and retest evidence. That run passed 137 Vitest checks, 28 Chromium workflows and independent readback of 15 generated packages and one browser UI sample. The 15 workbooks also passed recalculation from uncached copies. R7 field validation and release approval remain open. No remote changes.

## Earlier checkpoints · engine 2.0.0

Baseline ffafbb7936c005032907b8a3a5148424c30694ff. R0 done. Code preserved, original smoke and reference Python checks passed. See EXISTING_APPLICATION_AUDIT.md. Pinned npm dependencies installed. Standalone static Vite build selected. R1–3 engines under parallel development. R4–7 pending integration and actual acceptance evidence. No changes to Pages or remote. FIELD VALIDATION PENDING.

R1 analytical implementation under src/analytical. Independent high-precision oracle and 49 checks passed on first integration including A01–04 and C01. R2/R3 contracts in place. R4 project storage, import and drawing in progress. R5 design grid enumerates each candidate and records an explicit outcome even on an invalid input. Browser and report checks pending.

R2–R3 passed 32 DES tests incl D01–02, G series, S01, C02, worker determinism, censoring and interruptions. See DES.md. R4 subpath build and first UI tests passed for all four profiles. R5 passed unit grids, zero baselines, Wilson classification, overrides and no-solution checks. Browser grid and project workflows passed on desktop and mobile. R6 report code passed nine unit checks and seven distinct ZIP packages through browser and Python readers. First 1440px UI C03 download replay passed. R7 design review identified mobile dimension overlap, clipped controls and mismatched accessible names. Corrections in progress, final verification and release documentation pending. No field data.

R4–R7 integration update • Clean npm ci succeeded with locked runtime overrides. The desktop and mobile layout issues above were corrected. Added count-preserving gate allocation, quarter-hour rollovers, independent pilot/confirmation search, wait-bin and peak-survival inspection and executable examples. The full verification run passed 102 tests plus 28 Chromium workflows across four profiles. Independent readers reopened seven report packages and the UI sample. The Windows launcher started the preview at 127.0.0.1 on port 4173. Release review and field evidence remain open.

## Closing review · 29 December 2026

Application revision 7404266c9ad2b7125392bb171c8bc54769db496a. Development remained on codex/queueing-analyzer-v2. The release decision is independent of these engineering checks.

| Phase | Local outcome |
|---|---|
| R0 | Original HTML and legacy smoke preserved. Identified cancellation near unity, infinite-system overload and invalid probability plots. Existing Pages settings unchanged |
| R1 | Six analytical models, sensitivity, probability tail, eight legacy presets and isolated legacy input migration. 29 prescribed cases plus critical and finite-channel checks |
| R2 | Independent event engine, per-vehicle chronology, service policy, reproducible streams, eligibility, interruptions and worker replay. D01 and D02 passed |
| R3 | Platoons, profiles, measured arrivals, mixed vehicles, spill union and uncertainty. G08–03, S01 and C02 passed. D/D/1 uses the event engine |
| R4 | Thai / English workbench, geometry, replay, plots, quarter-hour results, trace navigation, IndexedDB, validation and file imports |
| R5 | Compatible alternatives, project-defined criteria, baseline differences and enumerated design searches with separate stochastic screening and confirmation |
| R6 | 23 report sections, summary and metric scope, all formats and manual AI handoff. Each ZIP contains the method guides and project schema. C03 and U01 passed |
| R7 | Legacy probe, lint, strict typecheck, static build and 102 unit/integration checks plus 28 browser checks passed. Seven standalone report packages and a downloaded UI package were independently read. Field validation and approval pending |

Use npm run verify, npm run test:reports, python -B tests/verify_reference.py --with-qa2 and python -B tests/report_inspect.py. See [verification record](VERIFICATION_REPORT.md), [visual QA](../design-qa.md), [report limitations](REPORT.md) and [field work](FIELD_VALIDATION.md). Use a separate approval step for publication. R8 acceptance examples remain in [the roadmap](ROADMAP.md).
