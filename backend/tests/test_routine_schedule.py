"""Native Python assert suite validating routine_2027.json (zero conflicts, hard constraints) and COE gap analysis doc."""

import json
import os
import re

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(TESTS_DIR, "..", ".."))
ROUTINE_JSON_PATH = os.path.join(REPO_ROOT, "backend", "curriculum", "routine_2027.json")
COE_DOC_PATH = os.path.abspath(os.path.join(REPO_ROOT, "..", "coe", "RUTINA_2027_Y_ANALISIS_BRECHAS.md"))

DAYS_ORDER = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
VALID_CATEGORIES = {
    "routine",
    "transit",
    "tigo",
    "lunch",
    "uopeople",
    "arena",
    "gym",
    "church",
    "career",
    "meal",
    "rest",
    "sleep",
}
HHMM_RE = re.compile(r"^([01]\d|2[0-4]):([0-5]\d)$")


def _parse_hhmm(value: str) -> int:
    assert isinstance(value, str), f"Expected HH:MM string, got {value!r}"
    m = HHMM_RE.match(value.strip())
    assert m, f"Invalid HH:MM timestamp: {value!r}"
    hours = int(m.group(1))
    minutes = int(m.group(2))
    total = hours * 60 + minutes
    assert 0 <= total <= 1440, f"Timestamp out of [00:00, 24:00] range: {value!r}"
    return total


def _normalize_day_timeline(day_key: str, blocks: list[dict]) -> list[tuple[int, int, int, dict]]:
    """
    Validates strict chronological 24h coverage (1440 min, zero overlaps, zero gaps).
    Supports both split-midnight (00:00..24:00) and overnight-wrap (e.g. 21:00..04:00) blocks.
    Returns list of (clock_start_min, clock_end_min_or_wrapped, duration_min, block).
    """
    assert isinstance(blocks, list) and len(blocks) >= 5, f"{day_key}: expected non-empty schedule blocks"

    seen_ids = set()
    parsed = []
    has_wrap = False
    for idx, blk in enumerate(blocks):
        assert isinstance(blk, dict), f"{day_key}[{idx}]: block must be a dict"
        blk_id = blk.get("id")
        assert isinstance(blk_id, str) and blk_id.strip(), f"{day_key}[{idx}]: missing id"
        assert blk_id not in seen_ids, f"{day_key}: duplicate block id '{blk_id}'"
        seen_ids.add(blk_id)

        cat = blk.get("category")
        assert cat in VALID_CATEGORIES, f"{day_key}[{blk_id}]: invalid category '{cat}'"
        assert isinstance(blk.get("title"), str) and blk["title"].strip(), f"{day_key}[{blk_id}]: missing title"

        s_min = _parse_hhmm(blk.get("start"))
        e_min = _parse_hhmm(blk.get("end"))
        if e_min <= s_min:
            has_wrap = True
            dur = (1440 - s_min) + e_min
        else:
            dur = e_min - s_min
        assert dur > 0, f"{day_key}[{blk_id}]: zero/negative duration"
        parsed.append((s_min, e_min, dur, blk))

    if not has_wrap:
        ordered = sorted(parsed, key=lambda x: (x[0], x[1]))
        assert ordered[0][0] == 0, f"{day_key}: split-midnight day must start at 00:00, starts at {ordered[0][0]}"
        for i in range(1, len(ordered)):
            prev_s, prev_e, _, prev_blk = ordered[i - 1]
            cur_s, cur_e, _, cur_blk = ordered[i]
            assert cur_s == prev_e, (
                f"{day_key}: gap or overlap between '{prev_blk['id']}' ({prev_blk['start']}-{prev_blk['end']}) "
                f"and '{cur_blk['id']}' ({cur_blk['start']}-{cur_blk['end']})"
            )
        assert ordered[-1][1] == 1440, f"{day_key}: split-midnight day must end at 24:00, ends at {ordered[-1][1]}"
        total_min = sum(x[2] for x in ordered)
        assert total_min == 1440, f"{day_key}: expected 1440 total minutes, got {total_min}"
        return ordered

    # Overnight wrap mode: preserve declared chronological cycle
    cursor = parsed[0][0]
    total_min = 0
    for s_min, e_min, dur, blk in parsed:
        adj_s = s_min if s_min >= cursor % 1440 else s_min + 1440
        expected_s = cursor if cursor < 1440 else cursor
        # Allow exact match modulo 1440 when wrapping
        assert (s_min % 1440) == (expected_s % 1440), (
            f"{day_key}: gap or overlap before '{blk['id']}' (expected {expected_s % 1440}, got {s_min})"
        )
        cursor += dur
        total_min += dur
    assert total_min == 1440, f"{day_key}: wrapped schedule must sum to 1440 minutes, got {total_min}"
    return parsed


def _clock_segments(blocks: list[dict]) -> list[tuple[int, int, dict]]:
    """Splits any overnight block into [0..end] and [start..1440] segments on the 24h clock."""
    segs = []
    for blk in blocks:
        s = _parse_hhmm(blk["start"])
        e = _parse_hhmm(blk["end"])
        if e > s:
            segs.append((s, e, blk))
        else:
            if s < 1440:
                segs.append((s, 1440, blk))
            if e > 0:
                segs.append((0, e, blk))
    return segs


def _is_window_covered(blocks: list[dict], start_hhmm: str, end_hhmm: str, predicate) -> bool:
    """Checks that every minute in [start_hhmm, end_hhmm) is covered by blocks satisfying predicate."""
    target_s = _parse_hhmm(start_hhmm)
    target_e = _parse_hhmm(end_hhmm)
    covered = [False] * (target_e - target_s)
    for s, e, blk in _clock_segments(blocks):
        if not predicate(blk):
            continue
        ov_s = max(s, target_s)
        ov_e = min(e, target_e)
        for m in range(ov_s, ov_e):
            covered[m - target_s] = True
    return all(covered)


def _block_text(blk: dict) -> str:
    return f"{blk.get('title', '')} {blk.get('notes', '')}".lower()


def test_routine_2027_json_constraints():
    assert os.path.isfile(ROUTINE_JSON_PATH), f"Missing {ROUTINE_JSON_PATH}"
    with open(ROUTINE_JSON_PATH, "r", encoding="utf-8") as fh:
        routine = json.load(fh)

    rules = routine.get("rules") or {}
    assert rules.get("weekdayWakeUp") == "04:00", f"Expected weekdayWakeUp 04:00, got {rules.get('weekdayWakeUp')}"
    assert rules.get("salvadorDelMundoArrival") == "06:00", (
        f"Expected salvadorDelMundoArrival 06:00, got {rules.get('salvadorDelMundoArrival')}"
    )
    assert rules.get("caffeineCutoff") == "11:30", f"Expected caffeineCutoff 11:30, got {rules.get('caffeineCutoff')}"
    assert float(rules.get("minSleepHours", 0)) >= 7.0, f"minSleepHours must be >= 7.0, got {rules.get('minSleepHours')}"
    assert int(rules.get("jobSearchActivationMonth", 0)) == 4, "jobSearchActivationMonth must be 4"

    nutrition = rules.get("nutritionTargets") or {}
    assert int(nutrition.get("kcal", 0)) == 2145, f"Expected 2145 kcal, got {nutrition.get('kcal')}"
    assert int(nutrition.get("proteinGrams", 0)) == 175, f"Expected 175g protein, got {nutrition.get('proteinGrams')}"
    assert float(nutrition.get("waterLiters", 0)) >= 3.5, f"Expected >= 3.5L water, got {nutrition.get('waterLiters')}"
    assert int(nutrition.get("startWeightLb", 0)) == 180, f"Expected startWeightLb 180, got {nutrition.get('startWeightLb')}"
    assert int(nutrition.get("targetWeightLb", 0)) == 164, f"Expected targetWeightLb 164, got {nutrition.get('targetWeightLb')}"

    phases = routine.get("quarterlyPhases") or []
    assert isinstance(phases, list) and len(phases) >= 2, "quarterlyPhases must define at least 2 phases"
    assert any(p.get("careerOpsActive") is False for p in phases), "Q1 phase must have careerOpsActive=false"
    assert any(p.get("careerOpsActive") is True for p in phases), "Month 4+ phase must have careerOpsActive=true"

    days = routine.get("days") or {}
    assert set(DAYS_ORDER).issubset(set(days.keys())), f"Missing days: {set(DAYS_ORDER) - set(days.keys())}"

    weekly_uopeople_min = 0
    weekly_arena_min = 0
    has_explicit_uopeople_cat = False
    has_explicit_arena_cat = False
    gym_days_actual = set()

    for day_key in DAYS_ORDER:
        blocks = days[day_key]
        parsed = _normalize_day_timeline(day_key, blocks)

        # Every night >= 7.0h (420 min) sleep
        sleep_min = sum(dur for _, _, dur, b in parsed if b["category"] == "sleep")
        assert sleep_min >= 420, f"{day_key}: sleep is {sleep_min} min (< 420 min / 7.0h)"

        # Realistic 4x/week Track B hypertrophy split (Mon, Thu, Fri, Sat >= 75 min; Tue/Wed/Sun recovery)
        gym_min = sum(dur for _, _, dur, b in parsed if b["category"] == "gym")
        if day_key in ("mon", "thu", "fri", "sat"):
            assert gym_min >= 75, f"{day_key}: expected Track B gym >= 75 min, got {gym_min} min"
            gym_days_actual.add(day_key)
        else:
            assert gym_min == 0, f"{day_key}: expected recovery day (0 min gym), got {gym_min} min"

        for _, _, dur, b in parsed:
            txt = _block_text(b)
            if b["category"] == "uopeople":
                has_explicit_uopeople_cat = True
            if b["category"] == "arena":
                has_explicit_arena_cat = True
            if b["category"] == "uopeople" or "uopeople" in txt:
                weekly_uopeople_min += dur
            if b["category"] == "arena" or "arena" in txt or "system design" in txt or "gcp pde" in txt:
                weekly_arena_min += dur

        # Mon-Fri constraints
        if day_key in ("mon", "tue", "wed", "thu", "fri"):
            assert any(
                b["start"] == "04:00" and b["category"] == "routine" for b in blocks
            ), f"{day_key}: must wake up at 04:00 with a routine block"

        # Mon, Tue, Wed, Fri Salvador del Mundo arrival at 06:00
        if day_key in ("mon", "tue", "wed", "fri"):
            assert any(
                b["category"] == "transit"
                and (b["end"] == "06:00" or b["start"] == "06:00")
                and "salvador del mundo" in _block_text(b)
                for b in blocks
            ), f"{day_key}: must include 06:00 Salvador del Mundo transit"

        # Mon-Wed Tigo on-site 08:00-17:00 + 12:00-14:00 lunch window
        if day_key in ("mon", "tue", "wed"):
            assert _is_window_covered(blocks, "08:00", "12:00", lambda b: b["category"] == "tigo"), (
                f"{day_key}: Tigo on-site morning 08:00-12:00 not covered"
            )
            assert _is_window_covered(blocks, "14:00", "17:00", lambda b: b["category"] == "tigo"), (
                f"{day_key}: Tigo on-site afternoon 14:00-17:00 not covered"
            )
            assert any(
                b["category"] == "lunch" and _parse_hhmm(b["start"]) >= 720 and _parse_hhmm(b["end"]) <= 840
                for b in blocks
            ), f"{day_key}: must include lunch within 12:00-14:00"
            assert not _is_window_covered(blocks, "12:00", "14:00", lambda b: b["category"] == "tigo"), (
                f"{day_key}: Tigo work must not overlap 12:00-14:00 lunch window"
            )

        # Thu Tigo remote 08:00-17:00 + 12:00-14:00 lunch window
        if day_key == "thu":
            assert _is_window_covered(blocks, "08:00", "12:00", lambda b: b["category"] == "tigo"), (
                "thu: Tigo remote morning 08:00-12:00 not covered"
            )
            assert _is_window_covered(blocks, "14:00", "17:00", lambda b: b["category"] == "tigo"), (
                "thu: Tigo remote afternoon 14:00-17:00 not covered"
            )
            assert any(
                b["category"] == "tigo" and ("remote" in _block_text(b) or "remoto" in _block_text(b))
                for b in blocks
            ), "thu: Tigo blocks must specify remote/remoto"
            assert any(
                b["category"] == "lunch" and _parse_hhmm(b["start"]) >= 720 and _parse_hhmm(b["end"]) <= 840
                for b in blocks
            ), "thu: must include lunch within 12:00-14:00"

        # Fri Tigo 08:00-14:00 continuous with NO lunch
        if day_key == "fri":
            assert _is_window_covered(blocks, "08:00", "14:00", lambda b: b["category"] == "tigo"), (
                "fri: continuous Tigo 08:00-14:00 not covered"
            )
            assert all(b["category"] != "lunch" for b in blocks), (
                "fri: Friday must have NO lunch block during Tigo shift (ends 14:00 without lunch)"
            )

    # Church / Culto exact windows
    assert _is_window_covered(days["wed"], "19:00", "20:15", lambda b: b["category"] == "church"), (
        "wed: church/culto 19:00-20:15 missing"
    )
    assert _is_window_covered(days["fri"], "19:00", "20:15", lambda b: b["category"] == "church"), (
        "fri: church/culto 19:00-20:15 missing"
    )
    assert _is_window_covered(days["sat"], "18:00", "19:15", lambda b: b["category"] == "church"), (
        "sat: church/culto 18:00-19:15 missing"
    )
    assert _is_window_covered(days["sun"], "09:00", "11:00", lambda b: b["category"] == "church"), (
        "sun: church/culto 09:00-11:00 missing"
    )

    assert gym_days_actual == {"mon", "thu", "fri", "sat"}, (
        f"Expected 4x/week Track B gym days {{'mon','thu','fri','sat'}}, got {gym_days_actual}"
    )
    assert has_explicit_uopeople_cat, "Schedule must contain explicit 'uopeople' category blocks"
    assert has_explicit_arena_cat, "Schedule must contain explicit 'arena' category blocks"
    assert weekly_uopeople_min >= 720, (
        f"UoPeople study time must be >= 12h/wk (720 min), got {weekly_uopeople_min} min"
    )
    assert weekly_arena_min >= 480, (
        f"Unified Arena study time must be >= 8h/wk (480 min), got {weekly_arena_min} min"
    )

    print(
        f"[PASS] routine_2027.json verified: 7/7 days exact 1440m zero-conflict, "
        f"UoPeople={weekly_uopeople_min/60:.2f}h/wk, Arena={weekly_arena_min/60:.2f}h/wk"
    )


def test_coe_gap_analysis_document():
    assert os.path.isfile(COE_DOC_PATH), f"Missing {COE_DOC_PATH}"
    with open(COE_DOC_PATH, "r", encoding="utf-8") as fh:
        doc = fh.read()

    assert len(doc) >= 8000, f"RUTINA_2027_Y_ANALISIS_BRECHAS.md too short ({len(doc)} chars)"

    required_citations = [
        "01_CVs_Produccion_Data_Engineering",
        "02_CVs_Publicaciones_AI_Investigacion",
        "03_CVs_Produccion_SWE_FullStack",
        "OntoTab",
        "Master Profile Doc",
        "Career Ops",
        "sql_arena_tracker",
        "Fitness Tracker",
        "bapatata688.github.io/resume/",
        "66/100",
        "11/36",
        "10/36",
        "180 lb",
        "164 lb",
        "100 kg",
        "2,145",
        "11:30",
        "TRN-013",
        "114",
        "89",
    ]
    missing = [token for token in required_citations if token.lower() not in doc.lower()]
    assert not missing, f"RUTINA_2027_Y_ANALISIS_BRECHAS.md missing required audit citations: {missing}"

    print(f"[PASS] RUTINA_2027_Y_ANALISIS_BRECHAS.md verified ({len(doc)} chars, all citations present)")


if __name__ == "__main__":
    test_routine_2027_json_constraints()
    test_coe_gap_analysis_document()
    print("\nALL 2027 ROUTINE & GAP ANALYSIS TESTS PASSED!")
