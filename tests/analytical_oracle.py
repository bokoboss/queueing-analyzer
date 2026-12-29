"""Independent high-precision queue checks. No application imports or dependencies.

Run python tests/analytical_oracle.py --check to reproduce the fixture.
Run with no flag for the full JSON on stdout.
"""
from decimal import Decimal as D, getcontext
from pathlib import Path
import json
import sys

getcontext().prec = 90
MU = D(450)
RHOS = [D(x) for x in ("0.1", "0.5", "0.8", "0.95")]


def stationary(rate, c, K=None):
    """Direct birth-death weights. Infinite states stop by a geometric remainder bound."""
    weights = [D(1)]
    n = 0
    while K is None or n < K:
        n += 1
        weights.append(weights[-1] * rate / (min(c, n) * MU))
        if K is None and n > c and weights[-1] < D("1e-75"):
            break
    total = sum(weights)
    L = sum(n * w for n, w in enumerate(weights)) / total
    Lq = sum(max(0, n - c) * w for n, w in enumerate(weights)) / total
    if K is None:
        return dict(c=c, model="M/M/c", rate=float(rate), Lq=float(Lq),
                    Wq=float(3600 * Lq / rate), L=float(L))
    pk = weights[-1] / total
    return dict(c=c, K=K, model="M/M/1/K" if c == 1 else "M/M/c/K",
                rate=float(rate), Pblock=float(pk), L=float(L), Lq=float(Lq),
                Wq=float(3600 * Lq / (rate * (1 - pk))))


def deterministic(rho):
    """At departures N' = (N-1)^+ + A, A ~ Pois(rho).
    Equality of the first two stationary moments gives the mean occupancy below.
    Separately invert the departure transition equations for the first 16 states.
    """
    rate = rho * MU
    occupancy = (2 * rho - rho ** 2) / (2 * (1 - rho))
    arrivals = [(-rho).exp()]
    pn = [1 - rho]
    for i in range(15):
        arrivals.append(arrivals[-1] * rho / (i + 1))
        remainder = pn[i] - sum(pn[i + 1 - j] * arrivals[j] for j in range(1, i + 1))
        pn.append((remainder - pn[0] * arrivals[i]) / arrivals[0])
    return dict(c=1, model="M/D/1", rate=float(rate),
                Wq=float((occupancy - rho) * 3600 / rate),
                pn=list(map(float, pn)), tail=float(1 - sum(pn)))


def checks():
    main = [stationary(r * MU * c, c) for c in (1, 2, 3, 5) for r in RHOS]
    main += [deterministic(r) for r in RHOS]
    main += [stationary(r * MU, 1, k) for k in (1, 5, 10)
             for r in (D("0.5"), D(1), D("1.2"))]
    assert len(main) == 29
    near = [stationary(MU + D(delta), 1, 5)
            for delta in ("-0.000001", "0", "0.000001")]
    multi = [stationary(r * MU * c, c, k) for c, k in ((2, 2), (3, 10), (70, 110))
             for r in (D("0.75"), D(1), D("1.5"))]
    return dict(main=main, near=near, multi=multi)


if __name__ == "__main__":
    output = checks()
    if "--check" in sys.argv:
        expected = json.loads(Path(__file__).with_suffix(".json").read_text(encoding="utf-8"))
        if output != expected:
            raise SystemExit("Independent oracle differs from the committed fixture")
        print("29 analytical + 3 critical + 9 finite multi-server cases reproduced")
    else:
        print(json.dumps(output, indent=2))
