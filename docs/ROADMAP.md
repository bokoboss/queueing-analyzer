# Review queue and R8 contracts

Before a release, obtain independent engineering review of model scope, lane geometry, local service-headway evidence and project criteria. Complete the independent field validation protocol and security, accessibility and deployment review. No release action has been authorized.

## R8 · disabled pending separate verification
The current schema models a gate as one independent service system. No hidden downstream blocking or lane changing is enabled.

| Extension | Proposed contract | Acceptance example before enabling |
|---|---|---|
| Segmented queues and multiple stages | Versioned nodes with finite links, service phases, storage by class and transfer rule | With a full downstream bay the upstream server retains its completed vehicle until a transfer slot opens. Verify no double counting or premature departure |
| Drop-off and drive-through | Berths, stop positions, bypass permission and dwell observations | Forbid bypass and confirm a rear vehicle cannot exit through an occupied berth |
| Heavy-vehicle waiting areas | Class-specific capacity, restricted paths and appointment windows | A truck longer than a single bay requires a legal alternative or a recorded hold |
| Lane changing | Observed decision rules and a timestamped transfer ledger | Preserve vehicle identity, service eligibility and exactly one queue membership at every tick |
| Signal platoon dispersion | Upstream phase clock, travel-time distributions and measured cumulative counts | Preserve release counts across cycle boundaries. Check synchronized detector traces on held-out days |
| EV charging and external data | Versioned adapters for charging sessions and TraffiVision timestamps | Time zone and event units must be explicitly mapped. No third-party installation required |

Further work includes larger streaming exports, multi-sheet import, numerical headroom benchmarks and a manual review with assistive technologies. No prediction of public road safety or legal compliance follows from a local gate model.
