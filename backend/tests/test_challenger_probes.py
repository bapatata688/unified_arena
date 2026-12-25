"""Gate 2 Challenger adversarial regression probes (native Python assert, zero external runners)."""

import io
import os
import sys
import uuid
import warnings

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(TESTS_DIR, ".."))
RUNNER_DIR = os.path.join(BACKEND_DIR, "runners")

if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

import python_runner  # noqa: E402


def _run_silently(payload: dict) -> dict:
    orig_stdout = sys.stdout
    orig_dunder_stdout = sys.__stdout__
    orig_stderr = sys.stderr
    orig_dunder_stderr = sys.__stderr__
    sys.stdout = sys.__stdout__ = io.StringIO()
    sys.stderr = sys.__stderr__ = io.StringIO()
    try:
        return python_runner.run_payload(payload)
    finally:
        sys.stdout = orig_stdout
        sys.__stdout__ = orig_dunder_stdout
        sys.stderr = orig_stderr
        sys.__stderr__ = orig_dunder_stderr


def _pandas_payload(code: str, test_cases: list, **overrides) -> dict:
    payload = {
        "runNonce": uuid.uuid4().hex,
        "problemId": "challenger-pandas-probe",
        "functionName": "solve",
        "executionMode": "pandas",
        "userCode": code,
        "forbidLoops": True,
        "orderMatters": True,
        "timeLimitMs": 3000,
        "memoryLimitMb": 256,
        "testCases": test_cases,
    }
    payload.update(overrides)
    return payload


def test_pandas_ast_guard_bypass_regressions():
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

    # Regression 1: Aliased df.iterrows must be rejected by AST vectorization guard
    aliased_iterrows = """
import pandas as pd
def solve(df):
    it = df.iterrows
    out = []
    for _, r in it():
        out.append({"a": r["a"], "b": r["b"], "c": r["a"] + r["b"]})
    return pd.DataFrame(out)
"""
    rep_alias = _run_silently(_pandas_payload(aliased_iterrows, tc))
    assert rep_alias["status"] == "WRONG_ANSWER" and rep_alias["passedTests"] == 0, (
        f"AST guard bypassed by aliased df.iterrows: {rep_alias}"
    )

    # Regression 2: getattr(df, 'iterrows')() must be rejected by AST vectorization guard
    getattr_iterrows = """
import pandas as pd
def solve(df):
    out = []
    for _, r in getattr(df, "iterrows")():
        out.append({"a": r["a"], "b": r["b"], "c": r["a"] + r["b"]})
    return pd.DataFrame(out)
"""
    rep_getattr = _run_silently(_pandas_payload(getattr_iterrows, tc))
    assert rep_getattr["status"] == "WRONG_ANSWER" and rep_getattr["passedTests"] == 0, (
        f"AST guard bypassed by getattr(df, 'iterrows')(): {rep_getattr}"
    )

    # Non-bypass adversarial checks that must already hold
    apply_pos = """
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = out.apply(lambda r: r["a"] + r["b"], 1)
    return out
"""
    assert _run_silently(_pandas_payload(apply_pos, tc))["status"] == "WRONG_ANSWER"

    gen_iloc = """
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = list(df.iloc[i]["a"] + df.iloc[i]["b"] for i in [0, 1])
    return out
"""
    assert _run_silently(_pandas_payload(gen_iloc, tc))["status"] == "WRONG_ANSWER"
    print("[PASS] Pandas AST guard regression probes")


def test_pandas_edge_semantics():
    # Empty typed DataFrame, mixed pd.NA/np.nan/None, Int64/Float64/StringDtype, duplicate unordered rows
    empty_tc = [
        {
            "id": 1,
            "input": {
                "df": {
                    "__type__": "DataFrame",
                    "columns": ["id", "amt", "dt", "name"],
                    "dtypes": {"id": "Int64", "amt": "Float64", "dt": "datetime64[ns]", "name": "string"},
                    "rows": [],
                }
            },
            "expected": {"__type__": "DataFrame", "columns": ["id", "amt", "dt", "name"], "rows": []},
        }
    ]
    assert _run_silently(_pandas_payload("def solve(df):\n    return df.copy()\n", empty_tc))["status"] == "ACCEPTED"

    dup_tc = [
        {
            "id": 1,
            "input": {
                "df": {
                    "__type__": "DataFrame",
                    "columns": ["k", "v"],
                    "dtypes": {"k": "int64", "v": "str"},
                    "rows": [[1, "a"], [2, "b"], [1, "a"]],
                }
            },
            "expected": {"__type__": "DataFrame", "columns": ["k", "v"], "rows": [[1, "a"], [1, "a"], [2, "b"]]},
        }
    ]
    assert (
        _run_silently(
            _pandas_payload("def solve(df):\n    return df.iloc[[1, 2, 0]].copy()\n", dup_tc, orderMatters=False)
        )["status"]
        == "ACCEPTED"
    )
    assert (
        _run_silently(
            _pandas_payload(
                "import pandas as pd\ndef solve(df):\n    return pd.DataFrame({'k': [1, 2, 2], 'v': ['a', 'b', 'b']})\n",
                dup_tc,
                orderMatters=False,
            )
        )["status"]
        == "WRONG_ANSWER"
    )
    print("[PASS] Pandas empty/null/unordered-duplicate edge probes")


def test_rest_client_url_query_plus_params_regression():
    # Regression 3: requests.get("http://mockapi.local/items?role=eng", params={"active": "true"})
    # must merge URL query params with `params=` instead of overwriting `role=eng`.
    code = """
import requests
SESS = requests.Session()

def fetch_filtered():
    r = SESS.get("http://mockapi.local/items?role=eng", params={"active": "true"})
    return r.json()
"""
    payload = {
        "runNonce": uuid.uuid4().hex,
        "problemId": "challenger-rest-query-merge",
        "functionName": "fetch_filtered",
        "executionMode": "rest_client",
        "userCode": code,
        "mockApiSpec": {
            "routes": [
                {
                    "path": "/items",
                    "method": "GET",
                    "filterFields": ["role", "active"],
                    "items": [
                        {"id": 1, "role": "eng", "active": True},
                        {"id": 2, "role": "eng", "active": False},
                        {"id": 3, "role": "sales", "active": True},
                    ],
                }
            ]
        },
        "testCases": [{"id": 1, "input": {}, "expected": [{"id": 1, "role": "eng", "active": True}]}],
    }
    rep = _run_silently(payload)
    assert rep["status"] == "ACCEPTED", f"URL query string dropped when params= supplied: {rep}"
    print("[PASS] REST client URL query + params merge probe")


def test_rest_external_blocking_and_fastapi_edges():
    # Ensure localhost:5000 and metadata IP are blocked in rest_client mode
    for bad_url in [
        "http://localhost:5000/api/health",
        "http://169.254.169.254/latest/meta-data/",
        "https://example.com/api",
    ]:
        code = f'import requests\ndef run():\n    return requests.get("{bad_url}").json()\n'
        rep = _run_silently(
            {
                "runNonce": uuid.uuid4().hex,
                "problemId": "challenger-rest-block",
                "functionName": "run",
                "executionMode": "rest_client",
                "userCode": code,
                "mockApiSpec": {"routes": []},
                "testCases": [{"id": 1, "input": {}, "expected": {}}],
            }
        )
        assert rep["status"] == "RUNTIME_ERROR", f"External URL {bad_url} was not blocked: {rep}"

    # Ensure FastAPI handles syntax errors, missing app, non-FastAPI app, malformed JSON, and suppresses warnings
    simple_tc = [
        {"id": 1, "steps": [{"method": "GET", "path": "/ping", "expectedStatus": 200, "expectedJson": {"ok": True}}]}
    ]
    for bad_code in ["def broken(:\n  pass\n", "x = 1\n", "app = {'not': 'fastapi'}\n"]:
        rep = _run_silently(
            {
                "runNonce": uuid.uuid4().hex,
                "problemId": "challenger-fa-bad",
                "functionName": "app",
                "executionMode": "fastapi_app",
                "userCode": bad_code,
                "testCases": simple_tc,
            }
        )
        assert rep["status"] == "RUNTIME_ERROR", rep

    with warnings.catch_warnings():
        warnings.simplefilter("always", DeprecationWarning)
        rep_ok = _run_silently(
            {
                "runNonce": uuid.uuid4().hex,
                "problemId": "challenger-fa-ok",
                "functionName": "app",
                "executionMode": "fastapi_app",
                "userCode": "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/ping')\ndef ping():\n    return {'ok': True}\n",
                "testCases": simple_tc,
            }
        )
        assert rep_ok["status"] == "ACCEPTED" and not rep_ok.get("stackTrace"), rep_ok
    print("[PASS] REST external blocking & FastAPI edge probes")


if __name__ == "__main__":
    test_pandas_ast_guard_bypass_regressions()
    test_pandas_edge_semantics()
    test_rest_client_url_query_plus_params_regression()
    test_rest_external_blocking_and_fastapi_edges()
    print("\nALL CHALLENGER REGRESSION PROBES PASSED!")
