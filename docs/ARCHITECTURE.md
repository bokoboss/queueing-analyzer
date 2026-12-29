# Queueing Analyzer 2 · architecture
React and TypeScript strict compiled with Vite to static assets at /queueing-analyzer/. The original single document contained no API to preserve. Keep input contracts, pure analysis and replay independent from rendering.

- src/domain.ts defines Zod-validated project version 2. No stored outputs trusted. Each gate, direction and alternative is an independent scenario. Engine time is relative to the local dated start.
- src/analytical and src/des implement pure methods. src/trace.ts defines the numeric record and display precision shared with reports. src/design.ts evaluates the full candidate grid without monotonicity assumptions.
- A Web Worker isolates runs and design batches. Changing inputs terminates the worker and invalidates reports. Only the selected replication retains detailed events. Recreate others using input, seed, software version and replication number.
- UI projects history onto Canvas and ECharts. Neither graphics nor frame sampling feed any calculation. IndexedDB holds local copies. JSON is the portable backup.
- Export modules consume immutable run records. Files, previews and clipboard are local actions. No API key, telemetry or backend.
- Never copy QA2, legacy or local output into the deployable directory. Existing main-root Pages configuration would need an approved build deployment change.
