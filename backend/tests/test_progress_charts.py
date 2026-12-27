"""Native Python assert test suite for Milestone 3 progress visualization charts (zero pytest)."""

import json
import os
import subprocess
import sys

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(TESTS_DIR, ".."))
REPO_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))
CHARTS_SCRIPT = os.path.join(BACKEND_DIR, "analytics", "charts.py")
CHART_SERVICE_JS = os.path.join(BACKEND_DIR, "analytics", "chart_service.js")

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from analytics import charts  # noqa: E402

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
CHART_TYPES = ("study-hours-trend", "arena-progress", "milestone-velocity")
FORMATS = ("svg", "png")


def _run_charts_cli(payload: dict) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        [sys.executable, CHARTS_SCRIPT],
        input=json.dumps(payload).encode("utf-8"),
        capture_output=True,
        timeout=20,
        check=False,
    )


def _sample_populated_payload(chart_type: str, fmt: str) -> dict:
    return {
        "chartType": chart_type,
        "format": fmt,
        "timezone": "America/El_Salvador",
        "sessions": [
            {
                "sessionDate": "2026-12-20",
                "studyMinutes": 95,
                "exercisesCompleted": 3,
                "energyRating": 4,
                "completedBlocks": ["Arena", "Gym"],
            },
            {
                "sessionDate": "2026-12-21",
                "studyMinutes": 140,
                "exercisesCompleted": 5,
                "energyRating": 5,
                "completedBlocks": ["Arena", "UoPeople"],
            },
            {
                "sessionDate": "2026-12-22",
                "studyMinutes": 65,
                "exercisesCompleted": 2,
                "energyRating": None,
                "completedBlocks": ["Arena"],
            },
            {
                "sessionDate": "2026-12-23",
                "studyMinutes": 125,
                "exercisesCompleted": 4,
                "energyRating": 4,
                "completedBlocks": ["Arena", "UoPeople", "Gym"],
            },
            {
                "sessionDate": "2026-12-24",
                "studyMinutes": 150,
                "exercisesCompleted": 6,
                "energyRating": 5,
                "completedBlocks": ["Arena", "Gym"],
            },
        ],
        "byArena": {
            "sql": {
                "completed": 14,
                "total": 36,
                "readingDone": 5,
                "videoDone": 4,
                "quizDone": 12,
                "quizTotal": 36,
                "modulesTotal": 12,
            },
            "pandas": {
                "completed": 6,
                "total": 24,
                "readingDone": 3,
                "videoDone": 2,
                "quizDone": 5,
                "quizTotal": 24,
                "modulesTotal": 8,
            },
            "backend": {
                "completed": 3,
                "total": 24,
                "readingDone": 2,
                "videoDone": 1,
                "quizDone": 2,
                "quizTotal": 24,
                "modulesTotal": 8,
            },
            "dsa": {
                "completed": 8,
                "total": 44,
                "readingDone": 3,
                "videoDone": 2,
                "quizDone": 6,
                "quizTotal": 44,
                "modulesTotal": 12,
            },
            "system-design": {
                "completed": 10,
                "total": 40,
                "readingDone": 2,
                "videoDone": 2,
                "quizDone": 8,
                "quizTotal": 40,
                "modulesTotal": 8,
            },
            "data-eng": {
                "completed": 5,
                "total": 30,
                "readingDone": 1,
                "videoDone": 1,
                "quizDone": 4,
                "quizTotal": 30,
                "modulesTotal": 6,
            },
            "gcp-de": {
                "completed": 4,
                "total": 40,
                "readingDone": 1,
                "videoDone": 1,
                "quizDone": 3,
                "quizTotal": 40,
                "modulesTotal": 8,
            },
        },
        "milestones": [
            {
                "id": "hr-sql-basic",
                "title": "HackerRank SQL Basic",
                "arena": "sql",
                "status": "completed",
                "completedAt": "2026-12-21T15:30:00Z",
                "threshold": 12,
            },
            {
                "id": "hr-sql-intermediate",
                "title": "HackerRank SQL Interm.",
                "arena": "sql",
                "status": "completed",
                "completedAt": "2026-12-24T22:15:00Z",
                "threshold": 24,
            },
            {
                "id": "q1-bairesdev-gate",
                "title": "BairesDev Q1 Gate",
                "arena": "sql",
                "status": "in_progress",
                "completedAt": None,
                "threshold": 24,
            },
        ],
    }


def _sample_empty_payload(chart_type: str, fmt: str) -> dict:
    return {
        "chartType": chart_type,
        "format": fmt,
        "timezone": "America/El_Salvador",
        "sessions": [],
        "byArena": {},
        "milestones": [],
    }


def _assert_valid_output(raw: bytes, fmt: str, label: str, expect_empty_banner: bool = False) -> None:
    assert len(raw) > 500, f"{label}: expected non-trivial output, got {len(raw)} bytes"
    if fmt == "png":
        assert raw.startswith(PNG_MAGIC), f"{label}: invalid PNG magic bytes: {raw[:12]!r}"
        assert len(raw) > 2000, f"{label}: PNG too small ({len(raw)} bytes)"
    else:
        text = raw.decode("utf-8")
        assert "<svg" in text and "</svg>" in text, f"{label}: missing <svg>...</svg> markers"
        assert ("AM" in text or "PM" in text), f"{label}: expected 12h AM/PM annotation in SVG"
        if expect_empty_banner:
            assert "Sin sesiones registradas" in text, f"{label}: missing empty-state guidance text"


def test_populated_charts() -> None:
    for chart_type in CHART_TYPES:
        for fmt in FORMATS:
            res = _run_charts_cli(_sample_populated_payload(chart_type, fmt))
            assert res.returncode == 0, (
                f"Populated {chart_type}.{fmt} failed (rc={res.returncode}): "
                f"{res.stderr.decode('utf-8', errors='replace')}"
            )
            _assert_valid_output(res.stdout, fmt, f"populated:{chart_type}.{fmt}")
    print("[PASS] Populated charts verified across all 3 types in SVG and PNG")


def test_empty_state_charts() -> None:
    for chart_type in CHART_TYPES:
        for fmt in FORMATS:
            res = _run_charts_cli(_sample_empty_payload(chart_type, fmt))
            assert res.returncode == 0, (
                f"Empty {chart_type}.{fmt} failed (rc={res.returncode}): "
                f"{res.stderr.decode('utf-8', errors='replace')}"
            )
            _assert_valid_output(
                res.stdout,
                fmt,
                f"empty:{chart_type}.{fmt}",
                expect_empty_banner=True,
            )

    # Also verify zeroed-count byArena does not raise ZeroDivisionError
    zeroed_arena = {
        "chartType": "arena-progress",
        "format": "svg",
        "timezone": "America/El_Salvador",
        "sessions": [],
        "byArena": {
            "sql": {"completed": 0, "total": 0, "readingDone": 0, "videoDone": 0, "quizDone": 0, "modulesTotal": 0}
        },
        "milestones": [],
    }
    res_zero = _run_charts_cli(zeroed_arena)
    assert res_zero.returncode == 0, f"Zeroed byArena failed: {res_zero.stderr.decode('utf-8', errors='replace')}"
    _assert_valid_output(res_zero.stdout, "svg", "zeroed:arena-progress.svg", expect_empty_banner=True)
    print("[PASS] Empty-state & zero-count charts verified across all 3 types in SVG and PNG")


def test_validation_errors() -> None:
    bad_type = _run_charts_cli({"chartType": "non-existent", "format": "svg"})
    assert bad_type.returncode != 0, "Expected non-zero exit for invalid chartType"

    bad_fmt = _run_charts_cli({"chartType": "study-hours-trend", "format": "jpg"})
    assert bad_fmt.returncode != 0, "Expected non-zero exit for invalid format"
    print("[PASS] Chart CLI validation rejects invalid chartType and format")


def test_node_chart_service_esm_contract() -> None:
    service_url = "file:///" + CHART_SERVICE_JS.replace("\\", "/")
    node_script = f"""
import assert from 'node:assert/strict';
import {{ renderProgressChart }} from '{service_url}';

const svgRes = await renderProgressChart({{
  chartType: 'study-hours-trend',
  format: 'svg',
  sessions: [{{ sessionDate: '2026-12-24', studyMinutes: 120, exercisesCompleted: 4, energyRating: 4 }}],
}});
assert.equal(svgRes.contentType, 'image/svg+xml');
assert.ok(Buffer.isBuffer(svgRes.bodyBuffer));
assert.ok(svgRes.bodyBuffer.toString('utf8').includes('<svg'));

const pngRes = await renderProgressChart({{
  chartType: 'milestone-velocity',
  format: 'png',
  sessions: [],
  milestones: [],
}});
assert.equal(pngRes.contentType, 'image/png');
assert.ok(Buffer.isBuffer(pngRes.bodyBuffer));
assert.equal(pngRes.bodyBuffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

await assert.rejects(
  () => renderProgressChart({{ chartType: 'bad-type', format: 'svg' }}),
  (err) => err && err.status === 400
);
await assert.rejects(
  () => renderProgressChart({{ chartType: 'arena-progress', format: 'webp' }}),
  (err) => err && err.status === 400
);
console.log('NODE_SERVICE_CONTRACT_OK');
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        cwd=REPO_ROOT,
        capture_output=True,
        timeout=30,
        check=False,
    )
    stdout_txt = proc.stdout.decode("utf-8", errors="replace")
    stderr_txt = proc.stderr.decode("utf-8", errors="replace")
    assert proc.returncode == 0 and "NODE_SERVICE_CONTRACT_OK" in stdout_txt, (
        f"Node chart_service.js contract check failed (rc={proc.returncode}):\n"
        f"STDOUT: {stdout_txt}\nSTDERR: {stderr_txt}"
    )
    print("[PASS] Node ESM chart_service.js contract verified (SVG, PNG, 400 validation)")


def test_telemetry_real_schema_mini_quizzes() -> None:
    payload = {
        "chartType": "arena-progress",
        "format": "svg",
        "timezone": "America/El_Salvador",
        "sessions": [],
        "byArena": {
            "sql": {
                "kind": "code",
                "totalProblems": 36,
                "solvedCount": 11,
                "modulesTotal": 12,
                "readingDone": 4,
                "videoDone": 3,
                "videoQuizPassed": 2,
                "videoQuizTotal": 6,
                "postQuizPassed": 3,
                "postQuizTotal": 10,
            }
        },
        "milestones": [],
    }
    svg_bytes = charts.render_chart_bytes(payload)
    svg_text = svg_bytes.decode("utf-8")
    assert "<svg" in svg_text and "</svg>" in svg_text, "Expected valid SVG output"
    assert "Q 5/16" in svg_text, (
        f"Expected telemetry.js mini-quiz counts ('Q 5/16') in arena-progress SVG"
    )
    print("[PASS] telemetry.js real schema mini-quiz counts verified in arena-progress SVG")


if __name__ == "__main__":
    test_populated_charts()
    test_empty_state_charts()
    test_validation_errors()
    test_node_chart_service_esm_contract()
    test_telemetry_real_schema_mini_quizzes()
    print("ALL PROGRESS CHART TESTS PASSED!")
