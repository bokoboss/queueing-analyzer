"""Independent queue and interval-union oracle. Requires NumPy, no application code."""
from pathlib import Path
import json
import numpy as np


def fixed_count_oracle():
    rng = np.random.default_rng(20261229)
    arrivals = np.sort(rng.uniform(0, 3600, (10_000, 300)), axis=1)
    offset = np.arange(300) * 8
    departures = np.maximum.accumulate(arrivals - offset, axis=1) + offset + 8
    ends = np.minimum(3600, departures[:, :-5])
    starts = np.maximum(arrivals[:, 5:], np.column_stack((np.zeros(len(arrivals)), ends[:, :-1])))
    seconds = np.maximum(0, ends - starts).sum(axis=1)
    matches = []
    for row in arrivals[:100]:
        stamps = np.round(row * 1000).astype(int).clip(0, 3_599_999)
        prev = 0
        intervals = []
        for i, a in enumerate(stamps):
            prev = max(prev, int(a)) + 8000
            if i + 5 < len(stamps):
                ends_at = min(prev, 3_600_000)
                if ends_at > stamps[i + 5]:
                    intervals.append((int(stamps[i + 5]), ends_at))
        covered = 0
        until = 0
        for start, end in intervals:
            covered += max(end - max(start, until), 0)
            until = max(until, end)
        matches.append(dict(ms=stamps.tolist(), exceed=covered))
    return dict(
        n=len(arrivals), risk=float((seconds > 0).mean()),
        mean=float(seconds.mean()), sd=float(seconds.std(ddof=1)), matches=matches
    )


if __name__ == "__main__":
    path = Path(__file__).with_suffix(".json")
    path.write_text(json.dumps(fixed_count_oracle(), separators=(",", ":")) + "\n", encoding="utf-8")
