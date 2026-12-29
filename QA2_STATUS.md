# Queueing Analyzer 2.0 · local status

29 December 2026 · branch `codex/queueing-analyzer-v2` · baseline `ffafbb7936c005032907b8a3a5148424c30694ff` · verified application `9da14641a794269463634931c4b6cac9db854139`.

**R0–R6 implemented. R7 software, numerical, statistical, export and visual checks passed for the stated coverage. FIELD VALIDATION PENDING. Release approval pending.** No deployment or push. R8 remains a separate [roadmap](docs/ROADMAP.md).

- [Independent review against the Master Brief, findings and corrections](docs/INDEPENDENT_REVIEW.md)
- [Run on Windows, work with examples and export](README.md)
- [Stage log](docs/QA2_STATUS.md) · [audit](docs/EXISTING_APPLICATION_AUDIT.md) · [feature mapping](docs/FEATURE_MAPPING.md) · [architecture](docs/ARCHITECTURE.md)
- [Verification record](docs/VERIFICATION_REPORT.md) · [formula register](docs/FORMULA_REGISTER.md) · [visual QA](design-qa.md)
- [Engineering scope](docs/ENGINEERING_ASSUMPTIONS.md) · [field survey protocol and CSV templates](docs/FIELD_VALIDATION.md)

The 2.0.1 verification passed 137 Vitest checks and 28 Chromium workflows with no skipped tests. Fifteen standalone export packages and one UI package passed independent readback. All 15 workbooks recalculated after removal of cached formula results from temporary copies. G08 produced mean wait 27 s, peak occupancy 8, peak length 48 m, overrun 18 m and 840 s over 30 episodes. Excess exposure was 1,560 vehicle-seconds.

Generated evidence stays local in `output/samples`, `output/report-checks` and `output/playwright`. All 18 supplied checksums matched. The original handoff and local artifacts are excluded from source control. Re-run the checks in the verification record before using a changed application revision.
