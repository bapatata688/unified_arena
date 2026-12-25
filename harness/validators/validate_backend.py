"""Native Python assert validator for Backend/FastAPI Arena topics and problems (ZERO pytest, ZERO matplotlib)."""

import argparse
import io
import json
import os
import re
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
RUNNER_DIR = os.path.join(REPO_ROOT, "backend", "runners")
CURRICULUM_DIR = os.path.join(REPO_ROOT, "backend", "curriculum")

if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

from python_runner import run_payload  # noqa: E402

REQUIRED_BACKEND_HEADINGS = [
    "## 1. Fundamentos Teóricos de HTTP, REST y ASGI",
    "## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode",
    "## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2",
    "## 4. Patrones de Producción y Modismos Canónicos",
    "## 5. Antipatrones Reales de Producción y Escenarios de Falla",
    "## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank",
]


def validate_backend_topics() -> int:
    topics_path = os.path.join(CURRICULUM_DIR, "backend_topics.json")
    assert os.path.exists(topics_path), f"Missing {topics_path}"
    with open(topics_path, "r", encoding="utf-8") as f:
        topics = json.load(f)

    assert isinstance(topics, list) and len(topics) == 8, f"Expected 8 Backend topics, got {len(topics)}"

    for topic in topics:
        tid = topic.get("id", "<unknown>")
        md = topic.get("guideMarkdown") or topic.get("guide") or ""
        assert topic.get("id") and topic.get("title"), f"Topic missing id or title: {topic}"
        assert isinstance(topic.get("certTracks"), list) and len(topic["certTracks"]) > 0, (
            f"Topic {tid} missing certTracks"
        )
        for heading in REQUIRED_BACKEND_HEADINGS:
            assert heading in md, f"Topic {tid} missing mandatory heading: {heading}"
        assert len(md) >= 2000, f"Topic {tid} guide too short ({len(md)} < 2000 chars)"
        has_ascii = bool(re.search(r"[┌│─┼└]", md) or re.search(r"```(text|ascii)", md))
        assert has_ascii, f"Topic {tid} missing ASCII/Unicode visual diagram"
        assert "```python" in md, f"Topic {tid} missing ```python canonical code block"
        print(f"[PASS] [Backend Topic] {tid:<28} ({len(md)} chars, 6 sections)")

    return len(topics)


def validate_backend_problems(target_id: str | None = None) -> int:
    problems_path = os.path.join(CURRICULUM_DIR, "backend_problems.json")
    assert os.path.exists(problems_path), f"Missing {problems_path}"
    with open(problems_path, "r", encoding="utf-8") as f:
        problems = json.load(f)

    if target_id:
        problems = [p for p in problems if p.get("id") == target_id]
        assert len(problems) == 1, f"Backend problem '{target_id}' not found"
    else:
        assert isinstance(problems, list) and len(problems) == 24, (
            f"Expected 24 Backend problems, got {len(problems)}"
        )

    seen_ids = set()
    real_stdout = sys.stdout
    for prob in problems:
        pid = prob.get("id")
        assert pid and pid not in seen_ids, f"Missing or duplicate problem id: {pid}"
        seen_ids.add(pid)
        mode = prob.get("executionMode")
        assert mode in ("rest_client", "fastapi_app"), f"Problem {pid} invalid executionMode '{mode}'"
        for field in ("topicId", "title", "difficulty", "starterCode", "referenceSolution"):
            assert prob.get(field), f"Problem {pid} missing field '{field}'"
        assert prob.get("difficulty") in ("Easy", "Medium", "Hard"), f"Invalid difficulty on {pid}"
        assert isinstance(prob.get("certTracks"), list) and len(prob["certTracks"]) > 0, (
            f"Problem {pid} missing certTracks"
        )
        visible = prob.get("visibleTestCases") or []
        hidden = prob.get("hiddenTestCases") or []
        assert len(visible) >= 1 and len(hidden) >= 1, f"Problem {pid} must have visible and hidden test cases"

        all_tests = visible + hidden
        payload = {
            "runNonce": f"val-{pid}",
            "functionName": prob.get("functionName", "app"),
            "executionMode": mode,
            "userCode": prob["referenceSolution"],
            "mockApiSpec": prob.get("mockApiSpec"),
            "unordered": bool(prob.get("unordered", False)),
            "timeLimitMs": prob.get("timeLimitMs", 3000),
            "memoryLimitMb": prob.get("memoryLimitMb", 256),
            "testCases": all_tests,
        }

        sys.stdout = sys.__stdout__ = io.StringIO()
        try:
            report = run_payload(payload)
        finally:
            sys.stdout = sys.__stdout__ = real_stdout

        assert report["status"] == "ACCEPTED", (
            f"Problem {pid} failed reference validation: {report['status']} - {report.get('error')}"
        )
        assert report["passedTests"] == len(all_tests), (
            f"Problem {pid} passed {report['passedTests']}/{len(all_tests)}"
        )
        assert not report.get("stackTrace"), (
            f"Problem {pid} leaked stderr/stackTrace on ACCEPTED run: {report.get('stackTrace')}"
        )
        print(
            f"[PASS] [Backend:{mode}] {pid:<14} ({report['passedTests']}/{report['totalTests']} tests, "
            f"{report['executionTimeMs']}ms)"
        )

    return len(problems)


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate Backend/FastAPI Arena curriculum")
    parser.add_argument("--lint-topics-only", action="store_true")
    parser.add_argument("--problem", type=str, default=None)
    args = parser.parse_args()

    try:
        if args.problem:
            validate_backend_problems(args.problem)
        elif args.lint_topics_only:
            validate_backend_topics()
        else:
            t_count = validate_backend_topics()
            p_count = validate_backend_problems()
            print(f"\n[PASS] Backend Arena validated: {t_count} topics, {p_count} problems.")
        return 0
    except AssertionError as exc:
        print(f"[FAIL] Backend validation failed: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"[FAIL] Backend validator error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
