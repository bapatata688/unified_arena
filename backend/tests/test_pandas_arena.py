"""Native Python assert suite for Pandas Arena (24 problems, vectorization guard, 3.0.5 semantics)."""

import io
import json
import os
import sys
import uuid

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(TESTS_DIR, ".."))
RUNNER_DIR = os.path.join(BACKEND_DIR, "runners")
CURRICULUM_DIR = os.path.join(BACKEND_DIR, "curriculum")

if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

import python_runner  # noqa: E402


def _run_silently(payload: dict) -> dict:
    orig_stdout = sys.stdout
    orig_dunder_stdout = sys.__stdout__
    orig_stderr = sys.stderr
    orig_dunder_stderr = sys.__stderr__
    sink_out = io.StringIO()
    sink_err = io.StringIO()
    sys.stdout = sys.__stdout__ = sink_out
    sys.stderr = sys.__stderr__ = sink_err
    try:
        return python_runner.run_payload(payload)
    finally:
        sys.stdout = orig_stdout
        sys.__stdout__ = orig_dunder_stdout
        sys.stderr = orig_stderr
        sys.__stderr__ = orig_dunder_stderr


def _load_pandas_curriculum():
    topics_path = os.path.join(CURRICULUM_DIR, "pandas_topics.json")
    problems_path = os.path.join(CURRICULUM_DIR, "pandas_problems.json")
    with open(topics_path, "r", encoding="utf-8") as fh:
        topics = json.load(fh)
    with open(problems_path, "r", encoding="utf-8") as fh:
        problems = json.load(fh)
    return topics, problems


def _build_payload(problem: dict, user_code: str, test_cases: list | None = None, **overrides) -> dict:
    all_tests = test_cases if test_cases is not None else (
        list(problem.get("visibleTestCases", [])) + list(problem.get("hiddenTestCases", []))
    )
    payload = {
        "runNonce": uuid.uuid4().hex,
        "problemId": problem["id"],
        "functionName": problem["functionName"],
        "executionMode": problem.get("executionMode", "pandas"),
        "userCode": user_code,
        "forbidLoops": bool(problem.get("forbidLoops", True)),
        "orderMatters": bool(problem.get("orderMatters", True)),
        "timeLimitMs": int(problem.get("timeLimitMs", 3000)),
        "memoryLimitMb": int(problem.get("memoryLimitMb", 256)),
        "testCases": all_tests,
    }
    payload.update(overrides)
    return payload


def test_curriculum_inventory_and_all_24_solutions():
    topics, problems = _load_pandas_curriculum()
    assert len(topics) == 8, f"Expected 8 pandas topics, got {len(topics)}"
    assert len(problems) == 24, f"Expected 24 pandas problems, got {len(problems)}"

    topic_ids = {t["id"] for t in topics}
    per_topic = {tid: 0 for tid in topic_ids}

    for idx, prob in enumerate(problems, 1):
        assert prob.get("arena") == "pandas", f"{prob['id']} missing arena='pandas'"
        assert prob.get("executionMode") == "pandas", f"{prob['id']} missing executionMode='pandas'"
        assert prob["topicId"] in topic_ids, f"{prob['id']} references unknown topic {prob['topicId']}"
        per_topic[prob["topicId"]] += 1

        vis = prob.get("visibleTestCases") or []
        hid = prob.get("hiddenTestCases") or []
        assert len(vis) >= 1, f"{prob['id']} needs visibleTestCases"
        assert len(hid) >= 1, f"{prob['id']} needs hiddenTestCases"
        assert isinstance(prob.get("certTracks"), list) and len(prob["certTracks"]) >= 1
        assert isinstance(prob.get("referenceSolution"), str) and prob["referenceSolution"].strip()

        report = _run_silently(_build_payload(prob, prob["referenceSolution"]))
        assert report["status"] == "ACCEPTED", (
            f"[{idx}/24] {prob['id']} referenceSolution failed: "
            f"status={report['status']}, error={report.get('error')}, "
            f"failed={report.get('failedTestCase')}"
        )
        assert report["passedTests"] == report["totalTests"], (
            f"{prob['id']} passed {report['passedTests']}/{report['totalTests']}"
        )
        print(f"[PASS] ({idx}/24) {prob['id']} ({report['passedTests']}/{report['totalTests']} tests, {report['executionTimeMs']}ms)")

    for tid, count in per_topic.items():
        assert count == 3, f"Topic '{tid}' expected 3 problems, got {count}"


def test_rejections_and_antipattern_guard():
    _, problems = _load_pandas_curriculum()
    sample = next((p for p in problems if p.get("forbidLoops", True)), problems[0])
    fn = sample["functionName"]
    first_param = list(sample["visibleTestCases"][0]["input"].keys())[0]

    # 1. Empty / pass starterCode rejected
    empty_report = _run_silently(_build_payload(sample, sample["starterCode"]))
    assert empty_report["status"] != "ACCEPTED", "Empty pass solution must not be ACCEPTED"
    print(f"[PASS] Empty pass solution rejected ({empty_report['status']})")

    # 2. Wrong DataFrame output rejected
    wrong_code = f"""
import pandas as pd
def {fn}({first_param}):
    return pd.DataFrame({{"wrong_col": [999]}})
"""
    wrong_report = _run_silently(_build_payload(sample, wrong_code))
    assert wrong_report["status"] == "WRONG_ANSWER", f"Expected WRONG_ANSWER, got {wrong_report}"
    print("[PASS] Wrong DataFrame output rejected (WRONG_ANSWER)")

    # 3. Anti-pattern loop constructs rejected when forbidLoops=True
    anti_patterns = [
        (
            "iterrows",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    rows = [r for _, r in {first_param}.iterrows()]\n"
            f"    return pd.DataFrame(rows)\n",
        ),
        (
            "itertuples",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    rows = [r for r in {first_param}.itertuples()]\n"
            f"    return {first_param}\n",
        ),
        (
            "apply_axis_1_kw",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    _ = {first_param}.apply(lambda r: r, axis=1)\n"
            f"    return {first_param}\n",
        ),
        (
            "apply_axis_1_pos",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    _ = {first_param}.apply(lambda r: r, 1)\n"
            f"    return {first_param}\n",
        ),
        (
            "range_len_iloc",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    out = []\n"
            f"    for i in range(len({first_param})):\n"
            f"        out.append({first_param}.iloc[i])\n"
            f"    return pd.DataFrame(out)\n",
        ),
        (
            "list_comp_iloc",
            f"import pandas as pd\ndef {fn}({first_param}):\n"
            f"    _ = [{first_param}.iloc[i] for i in range(len({first_param}))]\n"
            f"    return {first_param}\n",
        ),
    ]

    for label, bad_code in anti_patterns:
        rep = _run_silently(_build_payload(sample, bad_code, forbidLoops=True))
        assert rep["status"] == "WRONG_ANSWER", f"Anti-pattern '{label}' must be WRONG_ANSWER, got {rep}"
        assert rep["passedTests"] == 0, f"Anti-pattern '{label}' must fail before test cases (passedTests=0)"
        print(f"[PASS] Anti-pattern '{label}' blocked (WRONG_ANSWER, passedTests=0)")


def test_pandas_semantics_and_allowed_column_loop():
    synthetic_problem = {
        "id": "synthetic-pd-semantics",
        "functionName": "clean_and_normalize",
        "executionMode": "pandas",
        "forbidLoops": True,
        "orderMatters": False,
        "timeLimitMs": 3000,
        "memoryLimitMb": 256,
    }
    tc = [
        {
            "id": 1,
            "input": {
                "df": {
                    "__type__": "DataFrame",
                    "columns": ["id", "score", "note"],
                    "dtypes": {"id": "Int64", "score": "Float64", "note": "str"},
                    "rows": [[2, None, "b"], [1, 10.5, None]],
                }
            },
            "expected": {
                "__type__": "DataFrame",
                "columns": ["id", "score", "note"],
                "rows": [[1, 10.5, ""], [2, 0.0, "b"]],
            },
        }
    ]
    # Legitimate column-name loop (no row indexing) + non-contiguous index (filtered/dropped)
    allowed_code = """
import pandas as pd
def clean_and_normalize(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    for col in ["score"]:
        out[col] = out[col].fillna(0.0)
    out["note"] = out["note"].fillna("")
    # Intentionally scramble index & row order (orderMatters=False)
    out.index = [100, 200]
    return out
"""
    rep = _run_silently(_build_payload(synthetic_problem, allowed_code, test_cases=tc, orderMatters=False))
    assert rep["status"] == "ACCEPTED", f"Expected allowed column loop + unordered match to pass: {rep}"

    rep_ordered = _run_silently(_build_payload(synthetic_problem, allowed_code, test_cases=tc, orderMatters=True))
    assert rep_ordered["status"] == "WRONG_ANSWER", "orderMatters=True should reject swapped rows"
    print("[PASS] Pandas 3.0.5 null normalization, index reset, orderMatters, and allowed column loops verified")


if __name__ == "__main__":
    test_curriculum_inventory_and_all_24_solutions()
    test_rejections_and_antipattern_guard()
    test_pandas_semantics_and_allowed_column_loop()
    print("\nALL PANDAS ARENA NATIVE PYTHON ASSERT TESTS PASSED!")
