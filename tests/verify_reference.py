"""Read local QA2 fixtures on explicit request. Never rewrite or bundle the supplied files."""
from hashlib import sha256
import json
from math import isclose
from pathlib import Path
import subprocess
import sys

from analytical_oracle import checks
from des_oracle import fixed_count_oracle


def main():
    tests = Path(__file__).resolve().parent
    data = tests.parent / "QA2"
    baseline = json.loads((tests / "analytical_oracle.json").read_text(encoding="utf-8"))
    assert checks() == baseline, "Analytical oracle mismatch"
    draw = fixed_count_oracle()
    expected = json.loads((tests / "des_oracle.json").read_text(encoding="utf-8"))
    assert draw["matches"] == expected["matches"], "Timestamp mismatch"
    for key in ("mean", "n", "risk", "sd"):
        assert isclose(draw[key], expected[key], rel_tol=1e-12, abs_tol=1e-12), key
    print("Reproduced analytical and DES fixtures with independent Python calculations.")
    if "--with-qa2" not in sys.argv:
        return
    entries = (data / "SHA256SUMS.txt").read_text(encoding="utf-8-sig").splitlines()
    for entry in entries:
        digest, name = entry.split(None, 1)
        path = (data / name).resolve()
        assert path.is_relative_to(data) and sha256(path.read_bytes()).hexdigest() == digest, name
    print(len(entries), "reference files matched supplied checksums.")

    def execute(name):
        return subprocess.check_output([sys.executable, "-B", name], cwd=data, text=True)

    golden = json.loads((data / "golden.json").read_text(encoding="utf-8-sig"))
    assert json.loads(execute("check.py")) == golden, "Golden fixture mismatch"
    mean, risk = map(float, execute("random_check.py").split())
    assert isclose(mean, draw["mean"], rel_tol=1e-12)
    assert isclose(risk, draw["risk"], rel_tol=1e-12)
    print("Supplied deterministic results matched. Fixed-count mean", mean, "s, probability", risk)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without Python optimization flags so all checks execute.")
    main()
