# Quick Analysis — numerical method and reference register

This module estimates steady-state performance under a stationary Poisson arrival process. It is an analytical baseline for checking equivalent simulation assumptions. It cannot recover the duration, episode count, spatial extent or severity of spillback from an hourly average. Use the event model for platoons, observed timestamps, temporary capacity reductions, finite observation windows, initial queues and physical storage. No acceptance criterion or service time is implied by the examples. **FIELD VALIDATION PENDING.**

## Model and input contract

| Field | Meaning | Admissible values |
|---|---|---|
| model | Kendall notation. M denotes Markovian arrivals or exponential service, D a constant service time, G general service, K a finite system capacity | M/M/1, M/M/c, M/D/1, M/G/1, M/M/1/K, M/M/c/K |
| lambda | Total offered rate in vehicles/hour, or people/hour in general examples | Zero or 10⁻⁹ through 10⁹ |
| service | Mean service time per channel in seconds | 0.001 through 10⁶ |
| enteredRate | Original per-channel service rate per hour when specified directly | Positive, with service exactly 3,600 / enteredRate. Inconsistent input triggers SERVICE_UNIT_CONFLICT |
| sd | Standard deviation of service in seconds for M/G/1 | 0 through 10⁶. Other models derive service variability from the model choice |
| c | Number of identical, parallel service positions | Integer 1–2,048, fixed to 1 for single-server models |
| K | Total number allowed in a finite system, including service | Integer 1–100,000, at least the number of servers serving that queue. Ignored for unlimited systems |
| independent | Equally likely random assignment, independent of state and of all previous assignments | Multiple-channel models only. If enabled K and all outputs apply to one statistically identical lane |
| unit, origin | Count basis and input provenance | veh or person, source text up to 300 characters |

Each queue has first-come, first-served service. Servers are identical and non-idling. Service times are independent of arrival times and other service times. For a shared queue, λ is the total arrival rate and c the number of servers. In split mode, independent marking of Poisson arrivals gives each lane a Poisson rate equal to the total divided by the lane count [Q6]. Set c = 1 in the following equations and interpret every measure for one lane. This result cannot represent shortest-line routing, lane changes or heterogeneous lanes.

Model selection is a user assumption. The original eight presets are preserved as unverified examples. In particular, the ETC preset is exactly at capacity and the staffed exit is overloaded. Neither produces stationary delay means. Legacy JSON is validated as an array of records with name, model, lambda, mu, k and unitType. Only the historical simulation models MMk, MMk(c=number) and MD1 are recognised. Missing or inconsistent required fields reject the import as a whole. Cached outcomes and legacy LOS ratings are ignored.

## Definitions and equations

An entered hourly service rate remains authoritative. Otherwise a round trip through seconds could incorrectly change the classification at λ = μ. For example, converting 367 per hour to seconds and back in binary64 yields 367.00000000000006. When service seconds are edited directly, the stored original rate is cleared.

The engine compares decimal values as serialized in project JSON. It subtracts the integers of a common fraction before division to preserve small capacity margins. The total spare rate is cμ − λ when a rate is provided, or (3,600c − λSₛ)/Sₛ for a duration. Random lane assignment divides that margin by c. Consequently, a demand of 0.3 and three channels each serving 0.1 per hour are at capacity in either configuration. As a conservative convention, a demand copied from the full-precision numerical value of total capacity also counts as equality when the exact rate has a repeating decimal expansion. The sensitivity grid follows the same rule and preserves the original service-rate input when generating its demand axis.

Rates use hours. Sₛ denotes service seconds and Sₕ = Sₛ / 3,600 hours. Let μ = 3,600 / E[Sₛ] be service capacity per server, C₀ = cμ nominal capacity, a = λ/μ offered work, ρ = λ/C₀ offered load per server. These identities also apply to a finite loss system, where the busy fraction can differ from ρ. No intermediate rounding is performed. The UI uses the common trace formatter. Analytical Wq and W are in seconds and Lq and L are in count units.

N is total occupancy. Q = max(0, N − c) counts waiting units only. A unit in service occupies a server. P₀ is the probability that the system is empty. For Poisson arrivals, the state just before arrival has the time-stationary distribution (PASTA) [Q5]. This permits a delay or rejection probability to be computed from occupancy. The assumption does not carry over automatically to other arrival patterns.

### Unlimited queues [Q1, Q2, Q5]

Steady-state means require λ < cμ. At or above capacity the result stores null for stationary means, actual throughput, busy fraction and state probabilities. The offered load and nominal capacity remain defined. A finite time horizon may still be studied using the DES.

When stable, actual throughput λₑ = λ and server utilization U = ρ. Little's law gives Lq = λWq / 3,600 and L = λW / 3,600. The total time W = Wq + E[Sₛ] includes service.

For M/M/c, begin with B₀ = 1 and compute Bᵢ = aBᵢ₋₁ / (i + aBᵢ₋₁), i = 1,…,c. Erlang C = Bc / (1 − ρ + ρBc) is the waiting probability. Wq = 3,600 C / (cμ − λ). For c = 1 this reduces to C = ρ. Erlang B is only an auxiliary quantity in this delay model.

For M/G/1, the second moment E[Sₕ²] = (E[Sₛ]² + sd²) / 3,600² must be finite. The Pollaczek–Khinchine mean wait is Wq = 3,600 λE[Sₕ²] / (2(1 − ρ)). P₀ = 1 − ρ and Pwait = ρ. With zero variance this is M/D/1. Exponential service doubles the second moment relative to deterministic service of the same mean, so M/M/1 has twice the mean waiting time of M/D/1 for the same positive Poisson rate.

For A01 at λ = 300 veh/h and E[Sₛ] = 8 s, μ = 450 veh/h and ρ = 300 / 450 = 2/3. M/M/1 gives Wq = (2/3)/(450 − 300) × 3,600 = 16 s and Lq = 4/3 vehicles. M/D/1 gives Wq = 300 × (8/3,600)² / (2 × (1 − 2/3)) × 3,600 = 8 s and Lq = 2/3 vehicles. The grouped arrivals in G08 violate this arrival assumption.

### Finite M/M/c/K [Q2–Q5]

Offered arrivals finding K occupied are rejected permanently. K = c gives a pure loss system with zero admitted waiting time. K is a count limit. A physical gate with vehicles waiting upstream requires the DES with a virtual queue. Blocking probability does not measure physical overflow.

1. Adjacent-state balance gives w₀ = 1 and wₙ = wₙ₋₁ λ / (min(n,c)μ) for n = 1,…,K. Evaluate ℓₙ = log wₙ, b = max ℓₙ, Z = Σ exp(ℓₙ − b), Pₙ = exp(ℓₙ − b)/Z. After c the ratio is constant. Compute the entire segment from ℓc using a single logarithmic slope to limit cumulative drift. In overload, center the geometric segment at K.
2. Pblock = PK, admission probability PA = Σ₀…K−1 Pₙ, throughput λₑ = λ PA. Sum PA directly to avoid cancellation near PK = 1.
3. Pwait = (Σc…K−1 Pₙ) / PA is conditional on admission. L = Σ nPₙ, Lq = Σ max(n − c, 0)Pₙ. Mean service occupancy B = Σ min(n,c)Pₙ, U = B/c. Verify μB agrees with λₑ within 10⁻⁹ × max(1, λₑ).
4. For positive throughput, Wq = 3,600 Lq/λₑ and W = 3,600 L/λₑ. An overloaded finite queue can still have a stationary distribution with rejected demand.

For zero demand across all models the system is empty with probability 1. Mean occupied and waiting counts, waiting time and utilization are zero. The limiting time in system for a hypothetical isolated arrival equals its mean service requirement. This is a convention for theoretical measures. Empty empirical samples must remain unavailable.

### Distributions and percentiles [Q1, Q3, Q7]

* In M/M/c the same log-weight recurrence through c applies. Normalize over n < c plus the geometric series exp(ℓc − b)/(1 − ρ). For n ≥ c, Pₙ = C(1 − ρ)ρⁿ⁻ᶜ. The survival probability P(N > n) = Cρⁿ⁺¹⁻ᶜ for n ≥ c − 1. Smaller n use the head masses above n plus C. In M/M/1, P(N > 15) = ρ¹⁶.
* For M/D/1 (also M/G/1 with zero SD), the number A of arrivals during a service has Poisson probability aⱼ = exp(−ρ)ρʲ/j!. Define uⱼ = P(A > j) and generating functions A(z) and U(z) for aⱼ and uⱼ. Since U(z) = [1 − A(z)]/(1 − z), equation (3) in [Q7] gives P(z) = (1 − ρ)A(z) / [1 − U(z)]. Equating coefficients produces P₀ = 1 − ρ and Pₙ = [(1 − ρ)aₙ + Σⱼ₌₁…ₙ uⱼPₙ₋ⱼ] / a₀. Applying the same identity to [1 − P(z)]/(1 − z) gives the nonnegative survival recursion T₀ = ρ and Tₙ = [(1 − ρ)uₙ + Σ(j > n) uⱼ + Σⱼ₌₁…ₙ uⱼTₙ₋ⱼ] / a₀. This avoids subtracting nearly equal numbers in the small tail. Service-arrival terms through j = 32 are used. For 0 ≤ ρ < 1, the remaining Poisson mass is below 1.2 × 10⁻³⁷. This bound applies to the input coefficients, not to all propagated floating-point errors.
* The first two moments alone do not determine the entire M/G/1 occupancy distribution. With positive variance and positive demand, P₀ and Pwait are available while other masses and percentiles are unavailable. Use a specified service law with DES if these are needed.
* P(Q = 0) = Σ₀…c Pₙ. For q > 0, P(Q = q) = P(N = c + q). The graph and table display counts up to 15 or finite support, whichever ends earlier, and state the remaining mass separately. The vertical axis expands to the tallest bar, including 100% at zero demand.
* A p-quantile is the smallest integer whose time-stationary CDF reaches p, with p = 0.50, 0.85, 0.95 or 0.99. Queue quantiles follow from monotonicity, Qp = max(0, Np − c). M/M/c uses inverse geometric survival after the head. M/D/1 iterates at most 100,000 states. Quantiles beyond the computed or representable integer range are omitted and flagged. The results describe time-stationary counts. No finite-period maximum, confidence interval or physical storage quantile is inferred from them.

## Implementation and verification

The schema bounds protect local computation and do not constitute engineering thresholds. Error codes include SINGLE_SERVER, CAPACITY_LT_SERVERS, RATE_TOO_SMALL and FINITE_FLOW_IMBALANCE. A NO_STEADY_STATE warning excludes invalid stationary outputs. QUANTILE_RANGE_EXCEEDED indicates an unavailable percentile. NEAR_CAPACITY flags positive spare capacity below half the last displayed decimal unit of utilization. PROBABILITY_UNDERFLOW flags a strictly positive waiting, empty or blocking probability lost to numerical range. Floating-point calculations use IEEE 754 binary64. Infinitesimal probabilities outside binary64 range can underflow to zero. Near capacity, even small input changes can dominate precision. The calculation uses (cμ − λ)/(cμ) for the spare fraction and log1p near unity. Reproducibility of displayed numbers does not imply precision of field inputs.

For unlimited single-server queues the empty-state percentile check compares the integer fractions for 1 − ρ and p directly. For exponential service, a CDF within 10⁻¹² of a percentile is rechecked by recurrence relative to a modal weight. A nearly integral geometric cutoff or spare fraction below 10⁻⁷ triggers a second calculation using Erlang recursion and repeated squaring. These checks and rate conversions use integer intermediates with 72 decimal places for division. Results remain JSON numbers. Adjacent CDF values in traces are binary64 approximations and may appear equal at such boundaries.

The engine emits named trace steps and unrounded recurrence vectors for audit. Each plotted mass has a trace named `pn.n` or `pq.q` with the corresponding integer state. These steps can also be opened from the keyboard via the probability table. The UI sensitivity grid recalculates each demand and channel combination with the analytical engine. A single-server exponential model expands to its multi-server family for that grid. Invalid cells and unstable cells remain visible. M/D/1 and M/G/1 cannot be extrapolated to multiple servers by these equations. The selected grid cell is a preview and must be applied and run to become part of a project.

Run **python tests/analytical_oracle.py --check** to reproduce the checked-in JSON. Run **npx vitest run tests/analytical** for both TypeScript suites. They include an independent integer-weight oracle for finite systems, decimal equality and adjacent values, long geometric tails, individual chart traces and comparisons against the original presets. Tests require absolute error at most 10⁻¹¹ + 10⁻¹⁰ × |reference|, with 10⁻³² absolute allowance for M/D/1 probability vectors. The five-decimal A02 waiting-time example uses 5 × 10⁻⁶ s absolute allowance. Integer state and categorical assertions are exact.

The independent Python oracle uses 90-digit Decimal arithmetic and direct stationary-state recurrence for 16 M/M/c combinations at μ = 450, c ∈ {1,2,3,5} and ρ ∈ {0.1,0.5,0.8,0.95}. It uses equality of first and second moments at departure epochs plus direct inversion of the embedded chain for four M/D/1 cases. Nine finite single-channel cases use K ∈ {1,5,10} and offered load ∈ {0.5,1,1.2}. Additional checks cover λ = 450 ± 0.000001 near equality, multi-channel finite systems, overload, empty demand, large c and K, sensitivity, KaTeX parsing, trace references and legacy migration. These are software and numerical tests. Calibration and independent site validation are separate.

### Reproducible timing check

Run **node tests/analytical-benchmark.mjs** after dependency installation. The recorded run used Windows x64, Node 24.14.0, Intel Core Ultra 9 275HX and 31.43 GiB of visible RAM. The benchmark calls the engine including trace construction in one process, after 10 warm-up samples for each batch. Worker startup, rendering and export are excluded.

| Batch | Samples | Median batch time | P95 batch time | Process peak RSS through this batch |
|---|---:|---:|---:|---:|
| 29 analytical cases together | 100 | 20.70 ms | 23.02 ms | 104.4 MiB |
| One finite case with c = 2, K = 100,000, λ = 900, μ = 450 | 20 | 11.60 ms | 13.95 ms | 222.0 MiB |

Peak RSS includes Node, module loading, retained allocations and garbage collection. It is cumulative across the process and cannot isolate a single calculation. The sensitivity grid runs in a separate worker for K above 2,048 to keep the UI responsive. Capacity limits describe the tested numerical implementation, with no timing guarantee for other devices.

## Formula sources

The engine keeps these same reference identifiers in its trace. Source equations support mathematical model assumptions. They do not prescribe TIA approval criteria.

| ID | Source and inspected location | Use |
|---|---|---|
| Q1 | [W. Whitt, Columbia University, IEOR 6707, Homework 1e (2002)](https://www.columbia.edu/~ww2040/ErlangBandCFormulas.pdf), equations 1.1–1.2, 1.7, 2.1–2.5 and 2.7 | Offered load, Erlang recursion, stability, delay and Little's law |
| Q2 | [MIT 6.262 Lecture 13 (2011)](https://ocw.mit.edu/courses/6-262-discrete-stochastic-processes-spring-2011/444d1c582426b279a044253f2d116d41_MIT6_262S11_lec13.pdf), slides 10–15 | Little's law, M/G/1, M/D/1 and M/M/1 |
| Q3 | [MIT Urban Operations Research §4.5](https://www.mit.edu/course/other/urban_or_book/www/book/chapter4/4.5.html), equation 4.24 | Adjacent birth–death balance |
| Q4 | [MIT Urban Operations Research §4.6.4](https://www.mit.edu/course/other/urban_or_book/www/book/chapter4/4.6.4.html), finite-capacity case | Finite service population and rejected arrivals |
| Q5 | [Columbia University, CTMC notes §1.15](https://www.columbia.edu/~ks20/4106-18-Fall/Notes-CTMC.pdf#page=23) | Poisson arrivals and pre-arrival state probabilities |
| Q6 | [MIT 6.262 Lecture 5 (2011)](https://ocw.mit.edu/courses/6-262-discrete-stochastic-processes-spring-2011/9f76a2356ac8abdd15a8d06c151f723b_MIT6_262S11_lec05.pdf#page=5), splitting a Poisson process | Independent random assignment |
| Q7 | [The M/G/1 System, chapter 9](https://www.cs.emory.edu/~cheung/Courses/MyInterests/QueueingTheory/IvoAdan/h9.pdf#page=3), equations 1–4 | Departure-chain probabilities and generating function. Nonnegative recursions above are derived algebraically for this implementation |
