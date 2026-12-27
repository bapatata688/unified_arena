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


def test_pandas_new_ast_bypasses():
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

    bypass_probes = [
        (
            "for x in df[col]",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    vals = []
    for x in out["a"]:
        vals.append(x + 10)
    out["c"] = vals
    return out
""",
        ),
        (
            "for r in df.values",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    vals = []
    for r in out.values:
        vals.append(r[0] + r[1])
    out["c"] = vals
    return out
""",
        ),
        (
            "for r in df.to_numpy()",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    vals = []
    for r in out.to_numpy():
        vals.append(r[0] + r[1])
    out["c"] = vals
    return out
""",
        ),
        (
            "while indexing .values",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    i = 0
    vals = []
    while i < len(out):
        vals.append(out.values[i][0] + out.values[i][1])
        i += 1
    out["c"] = vals
    return out
""",
        ),
        (
            "while indexing buffered .to_numpy()",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    arr = out.to_numpy()
    i = 0
    vals = []
    while i < len(arr):
        vals.append(arr[i][0] + arr[i][1])
        i += 1
    out["c"] = vals
    return out
""",
        ),
        (
            "while indexing buffered .tolist()",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    rows = out.values.tolist()
    i = 0
    vals = []
    while i < len(rows):
        vals.append(rows[i][0] + rows[i][1])
        i += 1
    out["c"] = vals
    return out
""",
        ),
        (
            "non-constant getattr",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    fn = getattr(out, "iter" + "rows")
    out["c"] = [r["a"] + r["b"] for _, r in fn()]
    return out
""",
        ),
        (
            "operator.attrgetter",
            """
import operator
import pandas as pd
def solve(df):
    out = df.copy()
    getter = operator.attrgetter("iterrows")
    out["c"] = [r["a"] + r["b"] for _, r in getter(out)()]
    return out
""",
        ),
        (
            "np.vectorize",
            """
import numpy as np
import pandas as pd
def solve(df):
    out = df.copy()
    fn = np.vectorize(lambda x, y: x + y)
    out["c"] = fn(out["a"], out["b"])
    return out
""",
        ),
        (
            "map(lambda ..., df[...])",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    out["c"] = list(map(lambda x: x + 10, out["a"]))
    return out
""",
        ),
        (
            "non-constant axis in .apply",
            """
import pandas as pd
def solve(df):
    out = df.copy()
    ax = 1
    out["c"] = out.apply(lambda r: r["a"] + r["b"], axis=ax)
    return out
""",
        ),
    ]

    for label, code in bypass_probes:
        rep = _run_silently(_pandas_payload(code, tc))
        assert rep["status"] == "WRONG_ANSWER" and rep["passedTests"] == 0, (
            f"Pandas AST guard bypassed by [{label}]: {rep}"
        )

    # Confirm legitimate column-name loop & vectorized arithmetic still pass
    legit_code = """
import pandas as pd
def solve(df):
    out = df.copy()
    for col in ["a", "b"]:
        out[col] = out[col].fillna(0)
    out["c"] = out["a"] + out["b"]
    return out
"""
    assert _run_silently(_pandas_payload(legit_code, tc))["status"] == "ACCEPTED"
    print("[PASS] Pandas new AST loop-guard bypass probes (11 vectors + 1 legit)")


def test_dsa_boolean_inplace_and_ordering_strictness():
    # 1. True != 1 / False != 0 boolean strictness in DSA comparisons
    bool_cases = [
        ("expected=1, actual=True", "def f(x):\n    return True\n", 1, "WRONG_ANSWER"),
        ("expected=True, actual=1", "def f(x):\n    return 1\n", True, "WRONG_ANSWER"),
        ("expected=0, actual=False", "def f(x):\n    return False\n", 0, "WRONG_ANSWER"),
        ("expected=False, actual=0", "def f(x):\n    return 0\n", False, "WRONG_ANSWER"),
        ("expected=True, actual=True", "def f(x):\n    return True\n", True, "ACCEPTED"),
        ("expected=False, actual=False", "def f(x):\n    return False\n", False, "ACCEPTED"),
    ]
    for label, code, expected, want_status in bool_cases:
        rep = _run_silently(
            {
                "runNonce": uuid.uuid4().hex,
                "problemId": "challenger-dsa-bool",
                "functionName": "f",
                "executionMode": "function",
                "userCode": code,
                "testCases": [{"id": 1, "input": {"x": 1}, "expected": expected}],
            }
        )
        assert rep["status"] == want_status, f"DSA bool strictness [{label}] got {rep}"

    # 2. InPlaceMutationValidator must reject non-None return when expected_return is None
    inplace_non_none = """
def reverse_in_place(nums):
    nums.reverse()
    return nums
"""
    rep_ret = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-dsa-inplace-ret",
            "functionName": "reverse_in_place",
            "executionMode": "function",
            "isInPlace": True,
            "inPlaceParam": "nums",
            "userCode": inplace_non_none,
            "testCases": [{"id": 1, "input": {"nums": [1, 2, 3]}, "expected": [3, 2, 1]}],
        }
    )
    assert rep_ret["status"] == "WRONG_ANSWER", f"Expected WRONG_ANSWER on non-None return, got {rep_ret}"
    assert "Return Contract Violation" in (rep_ret.get("error") or ""), rep_ret

    # 3. Inner vs outer list ordering strictness (unordered=True, innerUnordered=False)
    rep_outer_ok = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-dsa-order-outer",
            "functionName": "pairs",
            "executionMode": "function",
            "unordered": True,
            "innerUnordered": False,
            "userCode": "def pairs():\n    return [[3, 4], [1, 2]]\n",
            "testCases": [{"id": 1, "input": {}, "expected": [[1, 2], [3, 4]]}],
        }
    )
    assert rep_outer_ok["status"] == "ACCEPTED", rep_outer_ok

    rep_inner_reject = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-dsa-order-inner",
            "functionName": "pairs",
            "executionMode": "function",
            "unordered": True,
            "innerUnordered": False,
            "userCode": "def pairs():\n    return [[2, 1], [3, 4]]\n",
            "testCases": [{"id": 1, "input": {}, "expected": [[1, 2], [3, 4]]}],
        }
    )
    assert rep_inner_reject["status"] == "WRONG_ANSWER", (
        f"Inner list order must remain strict when innerUnordered=False: {rep_inner_reject}"
    )

    rep_inner_ok = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-dsa-order-deep",
            "functionName": "pairs",
            "executionMode": "function",
            "unordered": True,
            "innerUnordered": True,
            "userCode": "def pairs():\n    return [[2, 1], [4, 3]]\n",
            "testCases": [{"id": 1, "input": {}, "expected": [[1, 2], [3, 4]]}],
        }
    )
    assert rep_inner_ok["status"] == "ACCEPTED", rep_inner_ok
    print("[PASS] DSA boolean strictness, in-place None return contract & inner/outer ordering probes")


def test_backend_4xx_expected_keys_and_subset_enforcement():
    tc_keys = [
        {
            "id": 1,
            "steps": [
                {
                    "method": "GET",
                    "path": "/items/999",
                    "expectedStatus": 404,
                    "expectedKeys": ["detail"],
                }
            ],
        }
    ]
    for label, stub_code in [
        (
            "404 empty dict",
            "from fastapi import FastAPI, Response\napp = FastAPI()\n@app.get('/items/{item_id}')\ndef get_item(item_id: int, response: Response):\n    response.status_code = 404\n    return {}\n",
        ),
        (
            "404 plain text",
            "from fastapi import FastAPI, Response\napp = FastAPI()\n@app.get('/items/{item_id}')\ndef get_item(item_id: int):\n    return Response(content='', status_code=404)\n",
        ),
        (
            "404 wrong key",
            "from fastapi import FastAPI\nfrom fastapi.responses import JSONResponse\napp = FastAPI()\n@app.get('/items/{item_id}')\ndef get_item(item_id: int):\n    return JSONResponse(status_code=404, content={'error': 'missing'})\n",
        ),
    ]:
        rep = _run_silently(
            {
                "runNonce": uuid.uuid4().hex,
                "problemId": "challenger-fa-4xx-stub",
                "functionName": "app",
                "executionMode": "fastapi_app",
                "userCode": stub_code,
                "testCases": tc_keys,
            }
        )
        assert rep["status"] == "WRONG_ANSWER", f"Stub [{label}] passed 4xx expectedKeys check: {rep}"

    good_404 = (
        "from fastapi import FastAPI, HTTPException\n"
        "app = FastAPI()\n"
        "@app.get('/items/{item_id}')\n"
        "def get_item(item_id: int):\n"
        "    raise HTTPException(status_code=404, detail='Item not found')\n"
    )
    rep_good = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-fa-4xx-good",
            "functionName": "app",
            "executionMode": "fastapi_app",
            "userCode": good_404,
            "testCases": tc_keys,
        }
    )
    assert rep_good["status"] == "ACCEPTED", rep_good

    # expectedSubset on 422
    tc_subset = [
        {
            "id": 1,
            "steps": [
                {
                    "method": "POST",
                    "path": "/orders",
                    "json": {"qty": -1},
                    "expectedStatus": 422,
                    "expectedSubset": {"detail": "invalid qty"},
                }
            ],
        }
    ]
    stub_422 = (
        "from fastapi import FastAPI\n"
        "from fastapi.responses import JSONResponse\n"
        "app = FastAPI()\n"
        "@app.post('/orders')\n"
        "def create_order(payload: dict):\n"
        "    return JSONResponse(status_code=422, content={})\n"
    )
    rep_422_stub = _run_silently(
        {
            "runNonce": uuid.uuid4().hex,
            "problemId": "challenger-fa-422-stub",
            "functionName": "app",
            "executionMode": "fastapi_app",
            "userCode": stub_422,
            "testCases": tc_subset,
        }
    )
    assert rep_422_stub["status"] == "WRONG_ANSWER", rep_422_stub
    print("[PASS] Backend 4xx expectedKeys & expectedSubset stub-rejection probes")


if __name__ == "__main__":
    test_pandas_ast_guard_bypass_regressions()
    test_pandas_edge_semantics()
    test_rest_client_url_query_plus_params_regression()
    test_rest_external_blocking_and_fastapi_edges()
    test_pandas_new_ast_bypasses()
    test_dsa_boolean_inplace_and_ordering_strictness()
    test_backend_4xx_expected_keys_and_subset_enforcement()
    print("\nALL CHALLENGER REGRESSION PROBES PASSED!")
