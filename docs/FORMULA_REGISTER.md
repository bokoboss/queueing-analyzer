# Formula and reference register · QA2 2.0.0

The tables identify which record to inspect in CalculationSteps, what population is measured, and where the method is justified. The expanded derivations, limits, input units, numerical methods and reference locations are in [Analytical Q1–Q7](ANALYTICAL.md) and the [event protocol](DES.md). Engineering definitions specific to this application are identified below. Review the [operating assumptions](ENGINEERING_ASSUMPTIONS.md) for each site. No benchmark doubles as an acceptance threshold.

## Steady-state queue

Rates are hourly, time outputs are seconds and vehicle or person counts use the selected unit. Set $\mu=3600/E[S_s]$, $a=\lambda/\mu$, $\rho=a/c$. For independent uniform Poisson splitting use $\lambda=\lambda_{total}/c$ and solve each identical lane with one server. The pooled result is different.

| Record or family | Model and calculation | Basis |
|---|---|---|
| capacity, rho, P0, Pwait | M/M/c, unlimited. Erlang B starts at 1 and iterates $B_j=aB_{j-1}/(j+aB_{j-1})$. $P_w=B_c/(1-\rho+\rho B_c)$. Normalize Poisson weights up to $c-1$ and the geometric tail starting at $c$ to get $P_0$. At $c=1$, $P_w=\rho$ | Q1, Q2 |
| Wq, Lq, W, L | $W_q=3600 P_w/(c\mu-\lambda)$, $W=W_q+3600/\mu$, $L_q=\lambda W_q/3600$, $L=\lambda W/3600$ for stable M/M/c. Unlimited models with $\rho\ge1$ have no reported stationary delay means | Q1, Q2 |
| Second moment and waiting | M/G/1 with Poisson arrivals, independent finite-variance services. $E[S_h^2]=(E[S_s]^2+\sigma_s^2)/3600^2$. $W_q=3600\lambda E[S_h^2]/(2(1-\rho))$. Constant service gives M/D/1. Two moments alone cannot recover the full distribution | Q2, Q7 |
| Pblock, throughput, utilization | M/M/c/K, including one server. States $0\ldots K$. Relative weights $w_0=1$, $w_n=w_{n-1}\lambda/(\min(n,c)\mu)$, normalized in log space. Blocked share $P_K$, admitted rate $\lambda_e=\lambda\sum_{n<K}P_n$. Sum state-weighted $n$, $\max(n-c,0)$ and $\min(n,c)/c$ to obtain L, Lq and utilization. Waiting probability conditions on admission. Use admitted rate in Little's law | Q3–Q5 |
| Pn, tails and percentiles | $Q=(N-c)^+$ for pooled service. Preserve the probability above the displayed state range. Use the smallest state at which the CDF reaches the requested probability. For M/D/1 see the nonnegative departure-chain recursion and supported range | Q1, Q3–Q5, Q7 |
| Capacity and demand sweeps | Re-evaluate each valid point with its own stability check. Singular or unsupported cells have no finite estimate | Same model as the selected point |

## Event and storage calculations

These definitions implement the QA2 event protocol. Symbols $a_v,b_v,d_v$ mean arrival, service start and departure of vehicle $v$. Each state applies after the complete batch of simultaneous events. Evaluate nonempty intervals in the measurement window only. Warm-up sets initial state and follow-up completes cohorts. D/D/1 uses periodic arrivals and constant service in this finite event model.

| Record or family | Calculation and units | Evidence |
|---|---|---|
| State and flow | $N=N_0+A-D-R=Q+B$. $A$ includes rejected offers $R$. $B$ counts occupied positions, including paused services. Throughput $3600D/T$ veh/h. Occupied working time divided by available channel time excludes paused work | Events, Queue History, Lanes |
| Wait, system, probability of wait | $w_v=b_v-a_v$, $u_v=d_v-a_v$ in seconds. Use admitted arrivals in $[0,T)$ and include zero waits. Never silently discard censored vehicles to estimate the full cohort. Histograms count observed waits in $[k,k+1)$ | Vehicle Records, Wait Histogram |
| Means and quantiles | $\overline Y=\sum_i Y_i\Delta t_i/T$. Weighted quantile is the first sorted value reaching $p\sum w_i$ in cumulative weight. State weights are durations, pre-arrival and wait samples use one unit per applicable vehicle, replication maxima use one per run | Queue History, Vehicle Records, Replications |
| Geometry | For path $j$, pitch mode uses $X_j=n_jp+o_j$. Actual mode uses $X_j=\sum l_v+\sum_{v=2}^n g_v+o_j$. Empty paths measure zero. Apply the stated lead offset or shared trunk setback once. Compare each path to net storage $S_j=S_{gross,j}-reserve$. Site peak length is the longest path over time | Storage Assessment, Lanes, snapshot, [TxDOT §4.5.5](https://www.txdot.gov/content/txdotoms/us/en/manuals/des/tsp/chapter-4-traffic-analysis-methodology--tools--and/4-5-moes/4-5-5-queue-length.html) for context. The path rules are application conventions |
| Excess and episodes | $E_i=\max_j(0,X_{ij}-S_j)$. Sum $\Delta t_i$ once where $E_i>0$. Merge adjacent intervals before counting episodes. Divide elapsed duration by $T$ for time fraction. Sum the count of vehicle rears over the limit times interval length for excess vehicle-seconds. Upstream waiting excludes service positions | Spillback Events, Exceedance, Queue History |
| Quarter hours | Split at $0,900,1800,\ldots,T$ seconds. Count events once in $[a,b)$ and preserve $N(a^-)$, $N(b^-)$. Clip state intervals to that window. The last window may be shorter | Period Results |
| Residual and clearance | $N(T^-)$ and $Q(T^-)$ report the left limit. Clearance measures seconds from the end until empty. If tracking stops first, clearance is unavailable | Vehicle Records, Queue History |
| Risk, peak survival | Count one hit per replication with positive exceedance duration. For a single common distance $x$, empirical survival is $100\sum_r 1[X_{\max,r}>x]/R$ percent. Different lane boundaries require the per-path exceedance definition. Deterministic outcomes only indicate occurrence | Replications, Peak Survival |
| Sampling uncertainty | Wilson 95% interval for run hits, fixed number of confirmation runs. For P95 of run peaks and mean of run waits, resample entire runs with replacement 1,000 times, using order statistics 25 and 975. Sparse tails can be misleading. See [NIST §7.2.4.1](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm), [NIST §1.3.3.4](https://www.itl.nist.gov/div898/handbook/eda/section3/eda334.htm) and [FHWA Ch. 6](https://ops.fhwa.dot.gov/publications/fhwahop18036/chapter6.htm) | Statistical Analysis, Replications, DES protocol |

## Design search and interpretation

Each submitted criterion stores the quantity, population, threshold, strict or inclusive comparison, unit, status and source. The measurement window belongs to the scenario. Absolute difference is $x-x_0$. Relative change is $100(x-x_0)/x_0$ percent, unavailable at zero baseline. Compare compatible units and scope. Inspect the underlying days, demand, cohorts and lane rules independently.

The grid enumerates at most 200 points. Choose the smallest tested gross storage or channel count, or the largest tested constant headway or demand factor satisfying the criterion. Scaling multiplies rates directly and rounds each count, including platoon size, once. Supplied observed times and locked platoon totals are held fixed. Changing the common service or storage with conflicting overrides is unsupported. A sampled worst case describes the tested replications only.

For stochastic searches the pilot screens candidates. One selected candidate uses a separate confirmation stream with a fixed run count. No second candidate is tried after observing confirmation. For an upper risk limit, check the upper Wilson bound and achieved precision. A straddling interval is inconclusive. A user can estimate sample size with a pilot before freezing the study. Independent streams cannot correct misspecified input distributions or repeated discretionary screening. A passing calculation applies only to the stated project criterion.
