"""Native Python assert suite for Backend / FastAPI & REST API Arena (24 problems, mock transport, TestClient isolation)."""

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


def _load_backend_curriculum():
    topics_path = os.path.join(CURRICULUM_DIR, "backend_topics.json")
    problems_path = os.path.join(CURRICULUM_DIR, "backend_problems.json")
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
        "functionName": problem.get("functionName", "app"),
        "executionMode": problem["executionMode"],
        "userCode": user_code,
        "mockApiSpec": problem.get("mockApiSpec"),
        "unordered": bool(problem.get("unordered", False)),
        "timeLimitMs": int(problem.get("timeLimitMs", 3000)),
        "memoryLimitMb": int(problem.get("memoryLimitMb", 256)),
        "testCases": all_tests,
    }
    payload.update(overrides)
    return payload


def test_curriculum_inventory_and_all_24_solutions():
    topics, problems = _load_backend_curriculum()
    assert len(topics) == 8, f"Expected 8 backend topics, got {len(topics)}"
    assert len(problems) == 24, f"Expected 24 backend problems, got {len(problems)}"

    topic_ids = {t["id"] for t in topics}
    per_topic = {tid: 0 for tid in topic_ids}
    mode_counts = {"rest_client": 0, "fastapi_app": 0}

    for idx, prob in enumerate(problems, 1):
        assert prob.get("arena") == "backend", f"{prob['id']} missing arena='backend'"
        mode = prob.get("executionMode")
        assert mode in ("rest_client", "fastapi_app"), f"{prob['id']} invalid executionMode={mode}"
        mode_counts[mode] += 1

        assert prob["topicId"] in topic_ids, f"{prob['id']} references unknown topic {prob['topicId']}"
        per_topic[prob["topicId"]] += 1

        vis = prob.get("visibleTestCases") or []
        hid = prob.get("hiddenTestCases") or []
        assert len(vis) >= 1, f"{prob['id']} needs visibleTestCases"
        assert len(hid) >= 1, f"{prob['id']} needs hiddenTestCases"
        assert isinstance(prob.get("certTracks"), list) and len(prob["certTracks"]) >= 1
        assert isinstance(prob.get("referenceSolution"), str) and prob["referenceSolution"].strip()

        if mode == "rest_client":
            assert isinstance(prob.get("mockApiSpec"), dict), f"{prob['id']} missing mockApiSpec"

        report = _run_silently(_build_payload(prob, prob["referenceSolution"]))
        assert report["status"] == "ACCEPTED", (
            f"[{idx}/24] {prob['id']} ({mode}) referenceSolution failed: "
            f"status={report['status']}, error={report.get('error')}, "
            f"failed={report.get('failedTestCase')}, stack={report.get('stackTrace')}"
        )
        assert report["passedTests"] == report["totalTests"], (
            f"{prob['id']} passed {report['passedTests']}/{report['totalTests']}"
        )
        assert not report.get("stackTrace"), (
            f"{prob['id']} leaked stderr/stackTrace on clean ACCEPTED run: {report.get('stackTrace')}"
        )
        print(f"[PASS] ({idx}/24) {prob['id']} [{mode}] ({report['passedTests']}/{report['totalTests']} tests, {report['executionTimeMs']}ms)")

    assert mode_counts["rest_client"] == 12, f"Expected 12 rest_client problems, got {mode_counts}"
    assert mode_counts["fastapi_app"] == 12, f"Expected 12 fastapi_app problems, got {mode_counts}"
    for tid, count in per_topic.items():
        assert count == 3, f"Topic '{tid}' expected 3 problems, got {count}"


def test_rest_client_security_and_rejections():
    _, problems = _load_backend_curriculum()
    rest_prob = next(p for p in problems if p["executionMode"] == "rest_client")
    fn = rest_prob["functionName"]
    param_names = list(rest_prob["visibleTestCases"][0].get("input", {}).keys())
    sig_params = ", ".join(param_names) if param_names else ""

    # 1. External URLs blocked across requests, httpx, and urllib
    for lib_name, call_expr in [
        ("requests", 'import requests\n    return requests.get("https://example.com/api").json()'),
        ("httpx", 'import httpx\n    return httpx.get("https://example.com/api").json()'),
        ("urllib", 'import urllib.request\n    return urllib.request.urlopen("https://example.com/api").read()'),
    ]:
        evil_code = f"def {fn}({sig_params}):\n    {call_expr}\n"
        rep = _run_silently(_build_payload(rest_prob, evil_code))
        assert rep["status"] == "RUNTIME_ERROR", f"External {lib_name} URL must raise ConnectionError -> RUNTIME_ERROR, got {rep}"
        assert "ConnectionError" in (rep.get("error") or "") or "blocked" in (rep.get("error") or "").lower(), rep
        print(f"[PASS] External URL blocked for {lib_name} in rest_client mode")

    # 2. Empty / pass starterCode rejected
    empty_rep = _run_silently(_build_payload(rest_prob, rest_prob["starterCode"]))
    assert empty_rep["status"] != "ACCEPTED", "Empty pass rest_client solution must not be ACCEPTED"

    # 3. Wrong return value rejected
    wrong_code = f"def {fn}({sig_params}):\n    return {{'invalid': True}}\n"
    wrong_rep = _run_silently(_build_payload(rest_prob, wrong_code))
    assert wrong_rep["status"] == "WRONG_ANSWER", f"Expected WRONG_ANSWER, got {wrong_rep}"
    print("[PASS] Broken/wrong rest_client solutions rejected")


def test_fastapi_isolation_and_rejections():
    _, problems = _load_backend_curriculum()
    fastapi_prob = next(p for p in problems if p["executionMode"] == "fastapi_app")

    # 1. Broken/empty FastAPI starterCode rejected
    empty_rep = _run_silently(_build_payload(fastapi_prob, fastapi_prob["starterCode"]))
    assert empty_rep["status"] != "ACCEPTED", "Empty FastAPI starterCode must not be ACCEPTED"

    # 2. Wrong endpoint / status code rejected
    broken_app_code = """
from fastapi import FastAPI
app = FastAPI()

@app.get("/__nonexistent__")
def nope():
    return {"ok": False}
"""
    broken_rep = _run_silently(_build_payload(fastapi_prob, broken_app_code))
    assert broken_rep["status"] == "WRONG_ANSWER", f"Broken FastAPI app must be WRONG_ANSWER, got {broken_rep}"
    print("[PASS] Broken FastAPI endpoints/status codes rejected")

    # 3. Stateful TestClient isolation across test cases
    stateful_app_code = """
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()
DB = []

class Item(BaseModel):
    name: str

@app.post("/items", status_code=201)
def create_item(item: Item):
    DB.append(item.name)
    return {"count": len(DB), "name": item.name}

@app.get("/items")
def list_items():
    return {"items": list(DB)}
"""
    isolation_problem = {
        "id": "synthetic-fastapi-isolation",
        "executionMode": "fastapi_app",
        "functionName": "app",
        "timeLimitMs": 3000,
        "memoryLimitMb": 256,
    }
    isolation_tests = [
        {
            "id": 1,
            "steps": [
                {"method": "POST", "path": "/items", "json": {"name": "alpha"}, "expectedStatus": 201, "expectedJson": {"count": 1, "name": "alpha"}},
                {"method": "GET", "path": "/items", "expectedStatus": 200, "expectedJson": {"items": ["alpha"]}},
            ],
        },
        {
            "id": 2,
            # Must start with empty DB (alpha from test case 1 must NOT leak here)
            "steps": [
                {"method": "GET", "path": "/items", "expectedStatus": 200, "expectedJson": {"items": []}},
                {"method": "POST", "path": "/items", "json": {"name": "beta"}, "expectedStatus": 201, "expectedJson": {"count": 1, "name": "beta"}},
            ],
        },
    ]
    iso_rep = _run_silently(_build_payload(isolation_problem, stateful_app_code, test_cases=isolation_tests))
    assert iso_rep["status"] == "ACCEPTED", f"Stateful TestClient isolation failed: {iso_rep}"
    assert iso_rep["passedTests"] == 2
    print("[PASS] Per-testCase FastAPI TestClient state isolation verified")


if __name__ == "__main__":
    test_curriculum_inventory_and_all_24_solutions()
    test_rest_client_security_and_rejections()
    test_fastapi_isolation_and_rejections()
    print("\nALL BACKEND / FASTAPI ARENA NATIVE PYTHON ASSERT TESTS PASSED!")
