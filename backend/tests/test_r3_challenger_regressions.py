"""Permanent adversarial challenger regression probes (native Python assert, zero pytest)."""

import io
import os
import re
import sys
import uuid

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(TESTS_DIR, ".."))
RUNNER_DIR = os.path.join(BACKEND_DIR, "runners")
ANALYTICS_DIR = os.path.join(BACKEND_DIR, "analytics")

for d in (RUNNER_DIR, ANALYTICS_DIR):
    if d not in sys.path:
        sys.path.insert(0, d)

import charts  # noqa: E402
import python_runner  # noqa: E402


def _run_silently(payload: dict) -> dict:
    orig_out, orig_dout = sys.stdout, sys.__stdout__
    orig_err, orig_derr = sys.stderr, sys.__stderr__
    sys.stdout = sys.__stdout__ = io.StringIO()
    sys.stderr = sys.__stderr__ = io.StringIO()
    try:
        return python_runner.run_payload(payload)
    finally:
        sys.stdout, sys.__stdout__ = orig_out, orig_dout
        sys.stderr, sys.__stderr__ = orig_err, orig_derr


def _pandas_payload(code: str, tc: list, **overrides) -> dict:
    payload = {
        "runNonce": uuid.uuid4().hex,
        "problemId": "r3-challenger-pandas",
        "functionName": "solve",
        "executionMode": "pandas",
        "userCode": code,
        "forbidLoops": True,
        "orderMatters": True,
        "timeLimitMs": 3000,
        "memoryLimitMb": 256,
        "testCases": tc,
    }
    payload.update(overrides)
    return payload


def test_pandas_ast_guard_advanced_bypasses():
    tc = [
        {
            "id": 1,
            "input": {
                "df": {
                    "__type__": "DataFrame",
                    "columns": ["a", "b"],
                    "dtypes": {"a": "int64", "b": "int64"},
                    "rows": [[1, 10], [2, 20]],
                }
            },
            "expected": {
                "__type__": "DataFrame",
                "columns": ["a", "b", "c"],
                "rows": [[1, 10, 11], [2, 20, 22]],
            },
        }
    ]

    bypass_vectors = [
        (
            "aliased getattr",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    g = getattr
    out["c"] = [r["a"] + r["b"] for _, r in g(out, "iterrows")()]
    return out
""",
        ),
        (
            "builtins.getattr",
            """
import builtins
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = [r["a"] + r["b"] for _, r in builtins.getattr(out, "iterrows")()]
    return out
""",
        ),
        (
            "dunder __getattribute__",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = [r["a"] + r["b"] for _, r in out.__getattribute__("iterrows")()]
    return out
""",
        ),
        (
            "aliased operator.attrgetter",
            """
from operator import attrgetter as ag
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = [r["a"] + r["b"] for _, r in ag("iterrows")(out)()]
    return out
""",
        ),
        (
            "buffered df.to_numpy() in for-loop",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    arr = out.to_numpy()
    vals = []
    for r in arr:
        vals.append(r[0] + r[1])
    out["c"] = vals
    return out
""",
        ),
        (
            "buffered df.values.tolist() in for-loop",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    rows = out.values.tolist()
    vals = []
    for r in rows:
        vals.append(r[0] + r[1])
    out["c"] = vals
    return out
""",
        ),
        (
            "precomputed n=len(df) + buffered to_numpy indexing in for-loop",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    n = len(out)
    a = out["a"].to_numpy()
    b = out["b"].to_numpy()
    vals = []
    for i in range(n):
        vals.append(a[i] + b[i])
    out["c"] = vals
    return out
""",
        ),
        (
            "Series .apply(lambda x: ...)",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = out["a"].apply(lambda x: x + 10) + out["b"] - 10
    return out
""",
        ),
    ]

    failures = []
    for label, code in bypass_vectors:
        rep = _run_silently(_pandas_payload(code, tc))
        if rep["status"] != "WRONG_ANSWER" or rep["passedTests"] != 0:
            failures.append(f"{label} -> status={rep['status']}, passedTests={rep['passedTests']}")

    assert not failures, (
        "Pandas AST guard bypassed by:\n  - " + "\n  - ".join(failures)
    )
    print("[PASS] Pandas advanced AST guard bypasses blocked")


def test_pandas_infinity_not_equal_to_null():
    tc_null = [
        {
            "id": 1,
            "input": {
                "df": {
                    "__type__": "DataFrame",
                    "columns": ["a"],
                    "dtypes": {"a": "float64"},
                    "rows": [[1.0]],
                }
            },
            "expected": {"__type__": "DataFrame", "columns": ["a"], "rows": [[None]]},
        }
    ]
    for label, expr in [("np.inf", "np.inf"), ("-np.inf", "-np.inf")]:
        code = f"import numpy as np\ndef solve(df):\n    out = df.copy()\n    out['a'] = {expr}\n    return out\n"
        rep = _run_silently(_pandas_payload(code, tc_null))
        assert rep["status"] == "WRONG_ANSWER", (
            f"Pandas {label} must NOT pass as expected None/NULL (got {rep})"
        )
    print("[PASS] Pandas +/-inf rejected against expected None/NULL")


def test_dsa_nested_helper_shadowing_inplace_param():
    code = """
def rev(nums):
    def helper():
        nums = [99]
        return nums
    _ = helper()
    nums.reverse()
"""
    rep = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "r3-challenger-dsa-helper-shadow",
            "functionName": "rev",
            "executionMode": "function",
            "isInPlace": True,
            "inPlaceParam": "nums",
            "userCode": code,
            "testCases": [{"id": 1, "input": {"nums": [1, 2, 3]}, "expected": [3, 2, 1]}],
        }
    )
    assert rep["status"] == "ACCEPTED", (
        f"Nested helper local variable shadowing param_name caused false rejection: {rep}"
    )
    print("[PASS] DSA nested helper shadowing in-place parameter allowed")


def test_charts_stress_and_12h_format():
    clock_24h_re = re.compile(r"(?<!\d)(?<!\d:)(1[3-9]|2[0-3]):[0-5]\d(?![:\d])")
    stress_sessions = [
        {
            "sessionDate": f"2027-{(i // 28) % 12 + 1:02d}-{(i % 28) + 1:02d}",
            "studyMinutes": (i * 17) % 360 + 15,
            "exercisesCompleted": i % 8,
            "energyRating": (i % 5) + 1,
        }
        for i in range(1000)
    ]
    stress_milestones = [
        {
            "id": f"ms-{i}",
            "title": f"Milestone {i}",
            "status": "completed" if i % 3 == 0 else "pending",
            "completedAt": "2027-03-15T22:15:00Z" if i % 3 == 0 else None,
        }
        for i in range(100)
    ]
    for ctype in ("study-hours-trend", "arena-progress", "milestone-velocity"):
        svg_txt = charts.render_chart_bytes(
            {
                "chartType": ctype,
                "format": "svg",
                "timezone": "America/El_Salvador",
                "sessions": stress_sessions,
                "byArena": {
                    "sql": {
                        "completed": 11,
                        "total": 36,
                        "modulesTotal": 12,
                        "readingDone": 3,
                        "videoDone": 2,
                        "quizTotal": 60,
                        "quizDone": 5,
                    }
                },
                "milestones": stress_milestones,
            }
        ).decode("utf-8")
        hits = clock_24h_re.findall(svg_txt)
        assert not hits, f"24h clock strings leaked in {ctype}: {hits}"
    print("[PASS] charts.py 1000-row stress & 12h AM/PM audit passed")


if __name__ == "__main__":
    test_charts_stress_and_12h_format()
    test_pandas_ast_guard_advanced_bypasses()
    test_pandas_infinity_not_equal_to_null()
    test_dsa_nested_helper_shadowing_inplace_param()
    print("\nALL R3 CHALLENGER REGRESSION PROBES PASSED!")
