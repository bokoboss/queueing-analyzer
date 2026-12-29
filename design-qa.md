# Ivory Edition · visual QA

**Review result** Passed for the reviewed Chromium states and viewport sizes. Subsequent browser, printer, assistive technology and field reviews remain separate. No P0–P2 visual issue remains open in the sampled views.

## Reference and capture

The original three images and corresponding mockup HTML were inspected locally. They remain private in QA2. The comparison used the production preview at `/queueing-analyzer/`, actual simulations, Thai language, the G08 opening state at 18 seconds and the G series alternatives. The report comparison used the summary before export.

| Reference | Matched capture under output/playwright | Review |
|---|---|---|
| Workbench 1440 × 1004 | Workbench-matched.png | Header, settings rail, plan scale, overflow hatching, type hierarchy and vehicle positions all reviewed side by side. The lead stop line is at zero. Three of eight occupied pitches cross 30 m |
| Alternatives 1440 × 1016 | Alternatives-matched.png | The four bars, lengths and overflow line match the calculated series. The first column identifies the actual cases G08 through G03. Additional columns show the applicable baseline deltas |
| Report 1440 × 1000 | Report-matched.png | White page with gold rule, project summary, engineering table and step chart. The first page shows the selected run and scope |

The four requested normal browser sizes were captured independently at device scale factor 1. Each has 16 states. Their 64 images plus three dimension-matched captures are in `output/playwright`. The private reference images are excluded. Temporary side-by-side review sheets were used locally only.

| Size | Key review points |
|---|---|
| 1920 × 1080 | Full plan, four aligned KPI columns, chart, balanced label density, report and control column widths |
| 1440 × 900 | Main desktop composition, calculation drawer, plot controls, summary, alternatives and export actions |
| 1366 × 768 | Service settings, title clearance, compact graph area, horizontal table containment and access below fold |
| 390 × 844 | Collapsible controls, two-by-two metrics above playback, compact dimensions, touch-sized form controls, wrapped dialogs, local scrolling for wide tables |

Inspect files named `<state>-<width>.png`. The states are Workbench, Alternatives, Report, Calculation, Export, English, G03, TwoLanes, Error, Empty, quick-A01, quick-C01, quick-probabilities, quick-sensitivity, quick-en and quick-legacy. The legacy test deliberately supplies markup-like text to verify literal display.

## Visual and functional review

- The palette uses #F6F5EF, #FFFEFA, #193F36, #166550, #576A63, #DCDED4, #B79355 and #AC482C. DM Sans and Noto Sans Thai are served locally. Selected numeric and brand accents use a serif face. The desktop grid uses a 300 px settings rail and 22 px gap. Lucide icons, typography, rules and units were compared in the same rendered views.
- The drawing is a scaled Canvas plan with path-specific state, vehicle class styling, boundaries, barrier and distance marks. The actual ledger drives playback. Interpolation after departures is only a short display transition at low speeds. Zoom and pan support inspection. The chart scale is numeric and automatically adjusts to data. Its range can show the first cycle or the full measurement period.
- Intentional differences include the project and active case controls, step-back and zoom buttons, an hour-long playback scrubber, evidence links, the explicit criterion source and independent confirmation, and the additional report scope selector. No assumed approval rule is selected on opening.
- The reference report illustrates a single page. Actual report pages can grow with the trace and ledger. Selected PDF and LibreOffice-rendered pages were checked for Thai vowels and tone marks, units, formula indices, table headings, trace IDs and page numbers. Long technical keys may wrap in narrow print columns.

## Follow-up review for engine 2.0.1

The 390 px English simulation controls previously overlapped the end of the measurement period. The settings toggle now participates in the wrapping toolbar. The UI regression compares the actual button rectangles, including the two-lane screenshot. The analytical workflow opens the state table and inspects the N = 2 calculation separately from the upper-tail controls. All four browser widths passed. The selected seven axe scans returned empty violation arrays. The printed G08 chart also retains a dashed reference line against the stepped curve in grayscale.

## Findings and retest

| Severity | Earlier issue | Resolution and evidence |
|---|---|---|
| P1 | Mobile labels overlapped plan dimensions and error actions competed for space | Shortened dimension text, reduced tick density, made the toolbar wrap and placed invalid input guidance above controls. Rechecked Workbench, Error, G03 and TwoLanes at 390 |
| P2 | Long scenario names pushed adjacent actions out of view | Limited the selector width and checked long legacy names on all four profiles |
| P2 | Plan decoration intruded on heading clearance at lower desktop height | Adjusted drawing insets and decoration. Rechecked 1366 and matched desktop plan |
| P2 | Sensitivity labels lacked contrast and accessible names disagreed with visible actions | Corrected colors and names. All seven targeted axe reports contain empty violation arrays |
| P2 | Technical field codes obscured common numeric corrections | Added localized field, unit and range cues. Invalid 0 s service time now shows a minimum and hides stale output |

Playwright checked viewport overflow, keyboard operations and selected G08 state transitions. axe-core ran the WCAG 2 A/AA and 2.1 A/AA tag sets on the workbench, comparison, details, report and export views at 1440 and on Quick at 1440 and 390. This sampling cannot establish complete accessibility conformance. A manual screen-reader and physical touch-device review remains advisable. Very dense cases require zoom or the ledger for vehicle-level inspection.
