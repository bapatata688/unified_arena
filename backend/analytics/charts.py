"""Headless Matplotlib chart renderer for Unified Arena progress analytics.

Uses the non-interactive Agg backend, dark-slate (#020617 / #0f172a) styling,
12-hour AM/PM clock formatting, and graceful empty-state rendering.
"""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import gc
import io
import json
import os
import sys
import tempfile

os.environ.setdefault(
    "MPLCONFIGDIR",
    os.path.join(tempfile.gettempdir(), "unified_arena_mpl"),
)
os.makedirs(os.environ["MPLCONFIGDIR"], exist_ok=True)

import matplotlib  # noqa: E402

matplotlib.use("Agg")

from matplotlib.gridspec import GridSpec  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None  # type: ignore[assignment]

VALID_CHART_TYPES = ("study-hours-trend", "arena-progress", "milestone-velocity")
VALID_FORMATS = ("svg", "png")

BG_CANVAS = "#020617"
BG_CARD = "#0f172a"
BG_ELEVATED = "#1e293b"
BORDER = "#334155"
GRID = "#263349"
TEXT_PRIMARY = "#f8fafc"
TEXT_SECONDARY = "#cbd5e1"
TEXT_MUTED = "#94a3b8"

CYAN = "#22d3ee"
SKY = "#0ea5e9"
EMERALD = "#10b981"
VIOLET = "#a855f7"
AMBER = "#f59e0b"
INDIGO = "#6366f1"

ARENA_ORDER = [
    ("sql", "SQL Arena"),
    ("pandas", "Pandas"),
    ("backend", "Backend / FastAPI"),
    ("dsa", "DSA (Blind 75)"),
    ("system-design", "System Design"),
    ("data-eng", "Data Eng Core"),
    ("gcp-de", "GCP Data Eng"),
]

EMPTY_STATE_MESSAGE = (
    "Sin sesiones registradas aún — Registra tu primer bloque para ver tendencias"
)


def _configure_theme() -> None:
    plt.rcParams.update(
        {
            "figure.facecolor": BG_CANVAS,
            "axes.facecolor": BG_CARD,
            "axes.edgecolor": BORDER,
            "axes.labelcolor": TEXT_SECONDARY,
            "axes.titlecolor": TEXT_PRIMARY,
            "xtick.color": TEXT_SECONDARY,
            "ytick.color": TEXT_SECONDARY,
            "text.color": TEXT_PRIMARY,
            "grid.color": GRID,
            "grid.linestyle": "--",
            "grid.linewidth": 0.7,
            "font.family": "sans-serif",
            "font.sans-serif": [
                "Inter",
                "Segoe UI",
                "DejaVu Sans",
                "Arial",
                "Helvetica",
                "sans-serif",
            ],
            "font.size": 11.5,
            "svg.fonttype": "none",
        }
    )


def _resolve_tz(tz_name: str | None):
    if ZoneInfo is not None and tz_name:
        try:
            return ZoneInfo(tz_name)
        except Exception:
            pass
    return timezone(timedelta(hours=-6), name="CST")


def format_time_12h(dt: datetime) -> str:
    hour_24 = dt.hour
    minute = dt.minute
    period = "AM" if hour_24 < 12 else "PM"
    hour_12 = hour_24 % 12
    if hour_12 == 0:
        hour_12 = 12
    return f"{hour_12}:{minute:02d} {period}"


def format_iso_time_12h(iso_str: str | None, tz_name: str | None = "America/El_Salvador") -> str:
    if not iso_str or not isinstance(iso_str, str):
        return ""
    raw = iso_str.strip()
    if not raw:
        return ""
    try:
        normalized = raw.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        local_dt = dt.astimezone(_resolve_tz(tz_name))
        return f"{local_dt.strftime('%d/%m')} {format_time_12h(local_dt)}"
    except Exception:
        return raw[:10]


def _now_label_12h(tz_name: str | None) -> str:
    now_local = datetime.now(timezone.utc).astimezone(_resolve_tz(tz_name))
    return format_time_12h(now_local)


def _style_axis(ax) -> None:
    ax.set_facecolor(BG_CARD)
    for spine in ("top", "right"):
        ax.spines[spine].set_visible(False)
    for spine in ("left", "bottom"):
        ax.spines[spine].set_color(BORDER)
        ax.spines[spine].set_linewidth(1.0)
    ax.tick_params(colors=TEXT_SECONDARY, labelsize=10.5, length=4)
    ax.grid(True, linestyle="--", linewidth=0.7, color=GRID, alpha=0.85)
    ax.set_axisbelow(True)


def _short_date(date_str: str) -> str:
    s = str(date_str or "").strip()
    if len(s) >= 10 and s[4] == "-" and s[7] == "-":
        return f"{s[8:10]}/{s[5:7]}"
    return s[:8] or "—"


def _render_empty_state(title: str, subtitle: str, tz_name: str) -> plt.Figure:
    fig, ax = plt.subplots(figsize=(8.8, 4.7), dpi=150)
    fig.patch.set_facecolor(BG_CANVAS)
    _style_axis(ax)
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 5)
    ax.set_xticks([2, 4, 6, 8])
    ax.set_xticklabels(["Sem 1", "Sem 2", "Sem 3", "Sem 4"], color=TEXT_SECONDARY, fontsize=10.5)
    ax.set_yticks([1, 2, 3, 4])
    ax.set_yticklabels(["1h", "2h", "3h", "4h"], color=TEXT_SECONDARY, fontsize=10.5)

    # Subtle placeholder baseline
    ax.plot([0.5, 9.5], [1.2, 1.2], color=BORDER, linestyle=":", linewidth=1.2, alpha=0.7)

    ax.text(
        5.0,
        2.95,
        EMPTY_STATE_MESSAGE,
        ha="center",
        va="center",
        fontsize=12.0,
        fontweight="bold",
        color=TEXT_PRIMARY,
        bbox=dict(
            boxstyle="round,pad=0.65",
            facecolor=BG_ELEVATED,
            edgecolor=CYAN,
            linewidth=1.2,
            alpha=0.95,
        ),
    )
    ax.text(
        5.0,
        1.8,
        subtitle,
        ha="center",
        va="center",
        fontsize=10.5,
        color=TEXT_SECONDARY,
    )

    plt.subplots_adjust(left=0.08, right=0.97, top=0.81, bottom=0.14)
    fig.text(
        0.05,
        0.92,
        title,
        fontsize=15.5,
        fontweight="bold",
        color=TEXT_PRIMARY,
    )
    fig.text(
        0.05,
        0.03,
        f"Corte diario: 4:00 AM - 10:00 PM | Actualizado: {_now_label_12h(tz_name)} ({tz_name})",
        fontsize=10.0,
        color=TEXT_MUTED,
    )
    return fig


def _render_study_hours_trend(payload: dict) -> plt.Figure:
    tz_name = str(payload.get("timezone") or "America/El_Salvador")
    raw_sessions = payload.get("sessions") or []
    sessions = [
        s for s in raw_sessions if isinstance(s, dict) and (s.get("sessionDate") or s.get("date"))
    ]
    sessions.sort(key=lambda s: str(s.get("sessionDate") or s.get("date") or ""))

    total_minutes = sum(max(0, int(s.get("studyMinutes") or 0)) for s in sessions)
    total_exercises = sum(max(0, int(s.get("exercisesCompleted") or 0)) for s in sessions)

    if not sessions or (total_minutes == 0 and total_exercises == 0):
        return _render_empty_state(
            "Tendencia de Horas de Estudio y Energía",
            "Registra tus bloques de estudio en la Bitácora Diaria (ej. 6:00 AM o 7:00 PM) para visualizar tu curva.",
            tz_name,
        )

    dates = [_short_date(str(s.get("sessionDate") or s.get("date"))) for s in sessions]
    hours = [max(0.0, float(s.get("studyMinutes") or 0) / 60.0) for s in sessions]
    exercises = [max(0, int(s.get("exercisesCompleted") or 0)) for s in sessions]
    energies = []
    for s in sessions:
        val = s.get("energyRating")
        if val is None or val == "":
            energies.append(None)
        else:
            try:
                num = float(val)
                energies.append(min(5.0, max(1.0, num)))
            except (TypeError, ValueError):
                energies.append(None)

    # 3-day trailing moving average
    ma3: list[float] = []
    for idx in range(len(hours)):
        window = hours[max(0, idx - 2) : idx + 1]
        ma3.append(sum(window) / len(window))

    fig = plt.figure(figsize=(8.8, 4.7), dpi=150)
    fig.patch.set_facecolor(BG_CANVAS)
    gs = GridSpec(2, 1, figure=fig, height_ratios=[1.0, 2.15], hspace=0.22, top=0.79, bottom=0.14, left=0.09, right=0.97)

    ax_top = fig.add_subplot(gs[0])
    ax_bot = fig.add_subplot(gs[1], sharex=ax_top)
    _style_axis(ax_top)
    _style_axis(ax_bot)

    x_idx = list(range(len(dates)))

    # Top panel: Energy rating (1-5)
    valid_pts = [(x, e) for x, e in zip(x_idx, energies) if e is not None]
    ax_top.set_ylim(0.6, 5.4)
    ax_top.set_yticks([1, 2, 3, 4, 5])
    ax_top.set_yticklabels(["1 Bajo", "2", "3 Medio", "4", "5 Óptimo"], fontsize=10.0)
    ax_top.set_ylabel("Energía", fontsize=11.5, fontweight="bold", color=AMBER)
    if valid_pts:
        vx = [p[0] for p in valid_pts]
        vy = [p[1] for p in valid_pts]
        avg_energy = sum(vy) / len(vy)
        ax_top.plot(vx, vy, color=AMBER, linewidth=2.2, marker="o", markersize=6.0, markerfacecolor="#fbbf24", markeredgecolor=BG_CANVAS, zorder=4, label="Energía diaria")
        ax_top.fill_between(vx, 0.8, vy, color=AMBER, alpha=0.14)
        ax_top.axhline(avg_energy, color=AMBER, linestyle=":", linewidth=1.1, alpha=0.7)
        ax_top.text(
            0.99,
            0.88,
            f"Energía media: {avg_energy:.1f}/5",
            transform=ax_top.transAxes,
            ha="right",
            va="top",
            fontsize=10.5,
            fontweight="bold",
            color=AMBER,
            bbox=dict(boxstyle="round,pad=0.28", facecolor=BG_ELEVATED, edgecolor=AMBER, linewidth=0.8),
        )
    else:
        ax_top.text(
            0.5,
            0.5,
            "Sin calificación de energía registrada en estas sesiones",
            transform=ax_top.transAxes,
            ha="center",
            va="center",
            fontsize=10.5,
            color=TEXT_MUTED,
        )
    plt.setp(ax_top.get_xticklabels(), visible=False)

    # Bottom panel: Daily study hours bars + 3-day moving average line
    bar_colors = [EMERALD if h >= 2.0 else SKY for h in hours]
    bar_width = 0.62 if len(x_idx) <= 20 else 0.75
    bars = ax_bot.bar(
        x_idx,
        hours,
        width=bar_width,
        color=bar_colors,
        edgecolor="#082f49",
        linewidth=0.8,
        alpha=0.92,
        zorder=3,
        label="Horas de estudio",
    )
    ax_bot.plot(
        x_idx,
        ma3,
        color=VIOLET,
        linewidth=2.5,
        marker="o",
        markersize=5.5,
        markerfacecolor=TEXT_PRIMARY,
        markeredgecolor=VIOLET,
        markeredgewidth=1.5,
        zorder=5,
        label="Media móvil (3 días)",
    )

    max_h = max(hours) if hours else 1.0
    y_ceil = max(2.5, max_h * 1.32)
    ax_bot.set_ylim(0, y_ceil)
    ax_bot.set_ylabel("Horas (h)", fontsize=11.5, fontweight="bold", color=CYAN)

    if len(x_idx) <= 14:
        for bar, h_val, ex_cnt in zip(bars, hours, exercises):
            if h_val > 0 or ex_cnt > 0:
                lbl = f"{h_val:.1f}h" if ex_cnt == 0 else f"{h_val:.1f}h\n({ex_cnt} ej)"
                ax_bot.text(
                    bar.get_x() + bar.get_width() / 2.0,
                    h_val + y_ceil * 0.025,
                    lbl,
                    ha="center",
                    va="bottom",
                    fontsize=10.0,
                    fontweight="bold",
                    color=TEXT_PRIMARY,
                )

    step = 1 if len(dates) <= 12 else max(2, len(dates) // 9)
    tick_positions = x_idx[::step]
    tick_labels = [dates[i] for i in tick_positions]
    ax_bot.set_xticks(tick_positions)
    ax_bot.set_xticklabels(
        tick_labels,
        rotation=20 if len(dates) > 7 else 0,
        ha="right" if len(dates) > 7 else "center",
        fontsize=10.5,
    )

    leg = ax_bot.legend(
        loc="upper left",
        frameon=True,
        facecolor=BG_ELEVATED,
        edgecolor=BORDER,
        fontsize=10.2,
    )
    for txt in leg.get_texts():
        txt.set_color(TEXT_PRIMARY)

    # Header & KPIs
    total_h = total_minutes / 60.0
    avg_h = total_h / len(sessions)
    fig.text(
        0.05,
        0.925,
        "Tendencia de Estudio Diario y Energía",
        fontsize=15.5,
        fontweight="bold",
        color=TEXT_PRIMARY,
    )
    fig.text(
        0.05,
        0.855,
        f"Total: {total_h:.1f}h  |  Promedio: {avg_h:.2f}h/día  |  Ejercicios: {total_exercises}  |  Sesiones: {len(sessions)}",
        fontsize=11.5,
        fontweight="semibold",
        color=CYAN,
    )
    fig.text(
        0.05,
        0.025,
        f"Bloques: 4:00 AM - 11:30 AM (cafeína) - 10:00 PM | Renderizado: {_now_label_12h(tz_name)} ({tz_name})",
        fontsize=10.0,
        color=TEXT_MUTED,
    )
    return fig


def _extract_arena_breakdown(arena_key: str, raw: dict | None) -> dict:
    d = raw if isinstance(raw, dict) else {}

    ex_total = int(
        d.get("total")
        or d.get("totalProblems")
        or d.get("totalQuestions")
        or d.get("exercisesTotal")
        or 0
    )
    ex_done = int(
        d.get("completed")
        if d.get("completed") is not None
        else (d.get("solvedCount") if d.get("solvedCount") is not None else d.get("correctCount") or 0)
    )

    mod_total = int(d.get("modulesTotal") or d.get("totalModules") or 0)
    read_total = int(d.get("readingTotal") or mod_total or 0)
    read_done = int(d.get("readingDone") if d.get("readingDone") is not None else d.get("readingCompleted") or 0)

    vid_total = int(d.get("videoTotal") or mod_total or 0)
    vid_done = int(d.get("videoDone") if d.get("videoDone") is not None else d.get("videoCompleted") or 0)

    quiz_total = int(d.get("quizTotal") or d.get("miniQuizzesTotal") or 0)
    quiz_done = int(
        d.get("quizDone")
        if d.get("quizDone") is not None
        else (d.get("miniQuizzesDone") or 0)
    )
    if quiz_total == 0 and (d.get("videoQuizTotal") or d.get("postQuizTotal")):
        quiz_total = int(d.get("videoQuizTotal") or 0) + int(d.get("postQuizTotal") or 0)
        quiz_done = int(d.get("videoQuizPassed") or 0) + int(d.get("postQuizPassed") or 0)
    elif quiz_total == 0 and (d.get("videoQuizTotalCount") or d.get("postQuizTotalCount")):
        quiz_total = int(d.get("videoQuizTotalCount") or 0) + int(d.get("postQuizTotalCount") or 0)
        quiz_done = int(d.get("videoQuizPassedCount") or 0) + int(d.get("postQuizPassedCount") or 0)

    def _pct(done: int, total: int) -> float:
        if total <= 0:
            return 0.0
        return min(100.0, max(0.0, (done / total) * 100.0))

    read_pct = _pct(read_done, read_total)
    vid_pct = _pct(vid_done, vid_total)
    ex_pct = _pct(ex_done, ex_total)
    quiz_pct = _pct(quiz_done, quiz_total)

    overall_pct = (read_pct + vid_pct + ex_pct + quiz_pct) / 4.0
    total_activity = read_done + vid_done + ex_done + quiz_done

    return {
        "arena": arena_key,
        "readDone": read_done,
        "readTotal": read_total,
        "readPct": read_pct,
        "vidDone": vid_done,
        "vidTotal": vid_total,
        "vidPct": vid_pct,
        "exDone": ex_done,
        "exTotal": ex_total,
        "exPct": ex_pct,
        "quizDone": quiz_done,
        "quizTotal": quiz_total,
        "quizPct": quiz_pct,
        "overallPct": overall_pct,
        "totalActivity": total_activity,
    }


def _render_arena_progress(payload: dict) -> plt.Figure:
    tz_name = str(payload.get("timezone") or "America/El_Salvador")
    by_arena = payload.get("byArena") or {}
    if not isinstance(by_arena, dict):
        by_arena = {}

    rows = []
    for key, label in ARENA_ORDER:
        info = _extract_arena_breakdown(key, by_arena.get(key))
        info["label"] = label
        rows.append(info)

    total_activity = sum(r["totalActivity"] for r in rows)
    if not by_arena or total_activity == 0:
        return _render_empty_state(
            "Progreso Multidimensional por Arena (7 Arenas)",
            "Completa lecturas, videos, ejercicios o mini-quizzes en cualquiera de las 7 arenas para ver tu avance.",
            tz_name,
        )

    # Plot top-to-bottom in ARENA_ORDER
    rows_rev = list(reversed(rows))
    y_pos = list(range(len(rows_rev)))

    fig, ax = plt.subplots(figsize=(9.2, 5.0), dpi=150)
    fig.patch.set_facecolor(BG_CANVAS)
    _style_axis(ax)

    # Each of the 4 pillars contributes 25% of the 100% arena bar
    r_seg = [r["readPct"] * 0.25 for r in rows_rev]
    v_seg = [r["vidPct"] * 0.25 for r in rows_rev]
    e_seg = [r["exPct"] * 0.25 for r in rows_rev]
    q_seg = [r["quizPct"] * 0.25 for r in rows_rev]

    # Background track bar (0..100%)
    ax.barh(y_pos, [100.0] * len(rows_rev), height=0.58, color=BG_ELEVATED, edgecolor=BORDER, linewidth=0.8, zorder=1)

    ax.barh(y_pos, r_seg, height=0.54, color=CYAN, edgecolor=BG_CANVAS, linewidth=0.6, zorder=2, label="Lectura (25%)")
    left_v = r_seg
    ax.barh(y_pos, v_seg, left=left_v, height=0.54, color=VIOLET, edgecolor=BG_CANVAS, linewidth=0.6, zorder=2, label="Video (25%)")
    left_e = [a + b for a, b in zip(left_v, v_seg)]
    ax.barh(y_pos, e_seg, left=left_e, height=0.54, color=EMERALD, edgecolor=BG_CANVAS, linewidth=0.6, zorder=2, label="Ejercicios (25%)")
    left_q = [a + b for a, b in zip(left_e, e_seg)]
    ax.barh(y_pos, q_seg, left=left_q, height=0.54, color=AMBER, edgecolor=BG_CANVAS, linewidth=0.6, zorder=2, label="Mini-Quizzes (25%)")

    ax.set_xlim(0, 185)
    ax.set_xticks([0, 25, 50, 75, 100])
    ax.set_xticklabels(["0%", "25%", "50%", "75%", "100%"], fontsize=10.5)
    ax.set_yticks(y_pos)
    ax.set_yticklabels([r["label"] for r in rows_rev], fontsize=11.0, fontweight="bold", color=TEXT_PRIMARY)

    for y, r in zip(y_pos, rows_rev):
        summary_txt = (
            f"{r['overallPct']:5.1f}%   "
            f"L {r['readDone']}/{r['readTotal']} · "
            f"V {r['vidDone']}/{r['vidTotal']} · "
            f"E {r['exDone']}/{r['exTotal']} · "
            f"Q {r['quizDone']}/{r['quizTotal']}"
        )
        ax.text(
            102.5,
            y,
            summary_txt,
            va="center",
            ha="left",
            fontsize=10.0,
            fontweight="semibold",
            color=TEXT_PRIMARY if r["overallPct"] > 0 else TEXT_MUTED,
        )

    avg_overall = sum(r["overallPct"] for r in rows) / len(rows)
    leg = ax.legend(
        loc="upper right",
        ncol=4,
        frameon=True,
        facecolor=BG_ELEVATED,
        edgecolor=BORDER,
        fontsize=10.0,
        bbox_to_anchor=(1.0, 1.13),
    )
    for txt in leg.get_texts():
        txt.set_color(TEXT_PRIMARY)

    plt.subplots_adjust(left=0.20, right=0.97, top=0.77, bottom=0.13)
    fig.text(
        0.04,
        0.93,
        "Desglose de Dominio por Arena (Lectura · Video · Ejercicios · Quizzes)",
        fontsize=15.0,
        fontweight="bold",
        color=TEXT_PRIMARY,
    )
    fig.text(
        0.04,
        0.865,
        f"Maestría Global Promedio: {avg_overall:.1f}%  |  7 Arenas Activas  |  238 Ítems Totales",
        fontsize=11.5,
        fontweight="semibold",
        color=EMERALD,
    )
    fig.text(
        0.04,
        0.025,
        f"Rutina 2027: 4:00 AM - 10:00 PM | Actualizado: {_now_label_12h(tz_name)} ({tz_name})",
        fontsize=10.0,
        color=TEXT_MUTED,
    )
    return fig


def _render_milestone_velocity(payload: dict) -> plt.Figure:
    tz_name = str(payload.get("timezone") or "America/El_Salvador")
    raw_milestones = payload.get("milestones") or []
    milestones = [m for m in raw_milestones if isinstance(m, dict)]
    raw_sessions = payload.get("sessions") or []
    sessions = [
        s for s in raw_sessions if isinstance(s, dict) and (s.get("sessionDate") or s.get("date"))
    ]
    sessions.sort(key=lambda s: str(s.get("sessionDate") or s.get("date") or ""))

    completed_ms = [
        m for m in milestones if str(m.get("status") or "").lower() == "completed"
    ]
    total_ex = sum(max(0, int(s.get("exercisesCompleted") or 0)) for s in sessions)
    total_mins = sum(max(0, int(s.get("studyMinutes") or 0)) for s in sessions)

    if (not sessions and not completed_ms) or (total_ex == 0 and total_mins == 0 and not completed_ms):
        return _render_empty_state(
            "Velocidad de Hitos y Curva de Maestría Acumulada",
            "Marca hitos completados o registra sesiones diarias para trazar tu trayectoria de checkpoints.",
            tz_name,
        )

    fig, ax = plt.subplots(figsize=(8.8, 4.7), dpi=150)
    fig.patch.set_facecolor(BG_CANVAS)
    _style_axis(ax)

    if sessions and (total_ex > 0 or total_mins > 0):
        labels = [_short_date(str(s.get("sessionDate") or s.get("date"))) for s in sessions]
        cum_ex = []
        running = 0
        for s in sessions:
            ex = max(0, int(s.get("exercisesCompleted") or 0))
            if ex == 0 and int(s.get("studyMinutes") or 0) > 0:
                ex = 1  # count active study block toward velocity when exercises aren't logged
            running += ex
            cum_ex.append(running)

        x_idx = list(range(len(labels)))
        max_y = max(cum_ex[-1], 1)

        ax.plot(
            x_idx,
            cum_ex,
            color=CYAN,
            linewidth=2.8,
            drawstyle="steps-post",
            marker="o",
            markersize=6.5,
            markerfacecolor=EMERALD,
            markeredgecolor=BG_CANVAS,
            markeredgewidth=1.4,
            zorder=4,
            label="Ejercicios acumulados",
        )
        ax.fill_between(x_idx, 0, cum_ex, step="post", color=CYAN, alpha=0.15)

        # Overlay milestone callout badges along trajectory
        ms_to_annotate = completed_ms[:5]
        for idx, m in enumerate(ms_to_annotate):
            pos_x = min(len(x_idx) - 1, max(0, int((idx + 1) * len(x_idx) / (len(ms_to_annotate) + 1))))
            pos_y = cum_ex[pos_x]
            short_title = str(m.get("title") or m.get("id") or "Hito")[:22]
            ts_12h = format_iso_time_12h(m.get("completedAt"), tz_name)
            badge_text = f"{short_title}\n({ts_12h})" if ts_12h else short_title
            offset_y = (max_y * 0.16) if idx % 2 == 0 else -(max_y * 0.18)
            target_y = max(0.5, min(max_y * 1.18, pos_y + offset_y))
            ax.annotate(
                badge_text,
                xy=(pos_x, pos_y),
                xytext=(pos_x, target_y),
                ha="center",
                va="center",
                fontsize=10.0,
                fontweight="bold",
                color=TEXT_PRIMARY,
                bbox=dict(boxstyle="round,pad=0.35", facecolor=BG_ELEVATED, edgecolor=EMERALD, linewidth=1.1),
                arrowprops=dict(arrowstyle="->", color=EMERALD, lw=1.1),
                zorder=6,
            )

        step = 1 if len(labels) <= 10 else max(2, len(labels) // 8)
        ticks = x_idx[::step]
        ax.set_xticks(ticks)
        ax.set_xticklabels(
            [labels[i] for i in ticks],
            rotation=20 if len(labels) > 7 else 0,
            ha="right" if len(labels) > 7 else "center",
            fontsize=10.5,
        )
        ax.set_ylim(0, max(5, max_y * 1.32))
        ax.set_ylabel("Progreso Acumulado (ítems)", fontsize=11.5, fontweight="bold", color=CYAN)
    else:
        # Milestone-only trajectory
        ordered_ms = milestones[:12]
        x_idx = list(range(len(ordered_ms)))
        cum_pct = []
        done_so_far = 0
        total_ms = max(1, len(ordered_ms))
        for m in ordered_ms:
            if str(m.get("status") or "").lower() == "completed":
                done_so_far += 1
            cum_pct.append((done_so_far / total_ms) * 100.0)

        ax.plot(
            x_idx,
            cum_pct,
            color=INDIGO,
            linewidth=2.6,
            drawstyle="steps-post",
            zorder=3,
            label="Trayectoria de hitos",
        )
        ax.fill_between(x_idx, 0, cum_pct, step="post", color=INDIGO, alpha=0.18)
        for idx, (m, y_val) in enumerate(zip(ordered_ms, cum_pct)):
            st = str(m.get("status") or "pending").lower()
            node_col = EMERALD if st == "completed" else (AMBER if st == "in_progress" else TEXT_MUTED)
            ax.scatter([idx], [y_val], s=85, color=node_col, edgecolor=BG_CANVAS, linewidth=1.4, zorder=5)
            if st == "completed":
                short_title = str(m.get("title") or m.get("id") or "")[:18]
                ts_12h = format_iso_time_12h(m.get("completedAt"), tz_name)
                lbl = f"{short_title} ({ts_12h})" if ts_12h else short_title
                ax.annotate(
                    lbl,
                    xy=(idx, y_val),
                    xytext=(idx, min(108, y_val + (14 if idx % 2 == 0 else -16))),
                    ha="center",
                    fontsize=10.0,
                    fontweight="bold",
                    color=TEXT_PRIMARY,
                    bbox=dict(boxstyle="round,pad=0.32", facecolor=BG_ELEVATED, edgecolor=EMERALD, linewidth=1.0),
                    arrowprops=dict(arrowstyle="->", color=EMERALD, lw=1.0),
                )
        ax.set_xticks(x_idx)
        ax.set_xticklabels(
            [str(m.get("id") or f"M{i+1}")[:14] for i, m in enumerate(ordered_ms)],
            rotation=24,
            ha="right",
            fontsize=10.0,
        )
        ax.set_ylim(-5, 118)
        ax.set_ylabel("Avance de Hitos (%)", fontsize=11.5, fontweight="bold", color=CYAN)

    plt.subplots_adjust(left=0.09, right=0.97, top=0.79, bottom=0.15)
    total_ms_count = len(milestones)
    done_ms_count = len(completed_ms)
    vel = (total_ex / max(1, len(sessions))) if sessions else 0.0
    fig.text(
        0.05,
        0.925,
        "Velocidad de Hitos y Trayectoria de Checkpoints",
        fontsize=15.5,
        fontweight="bold",
        color=TEXT_PRIMARY,
    )
    fig.text(
        0.05,
        0.855,
        f"Hitos Completados: {done_ms_count}/{total_ms_count}  |  Velocidad: {vel:.1f} ítems/sesión  |  Ventana: 4:00 AM - 10:00 PM",
        fontsize=11.5,
        fontweight="semibold",
        color=EMERALD,
    )
    fig.text(
        0.05,
        0.025,
        f"Actualizado: {_now_label_12h(tz_name)} ({tz_name})",
        fontsize=10.0,
        color=TEXT_MUTED,
    )
    return fig


def render_chart_bytes(payload: dict) -> bytes:
    if not isinstance(payload, dict):
        raise ValueError("Payload must be a JSON object.")

    chart_type = str(payload.get("chartType") or "").strip()
    if chart_type not in VALID_CHART_TYPES:
        raise ValueError(f"Invalid chartType '{chart_type}'. Expected one of {VALID_CHART_TYPES}.")

    fmt = str(payload.get("format") or "svg").strip().lower()
    if fmt not in VALID_FORMATS:
        raise ValueError(f"Invalid format '{fmt}'. Expected one of {VALID_FORMATS}.")

    _configure_theme()

    if chart_type == "study-hours-trend":
        fig = _render_study_hours_trend(payload)
    elif chart_type == "arena-progress":
        fig = _render_arena_progress(payload)
    else:
        fig = _render_milestone_velocity(payload)

    buf = io.BytesIO()
    try:
        fig.savefig(
            buf,
            format=fmt,
            dpi=150,
            facecolor=BG_CANVAS,
            edgecolor="none",
            bbox_inches="tight",
            pad_inches=0.12,
        )
    finally:
        plt.close(fig)

    return buf.getvalue()


def _write_worker_line(out_stream, obj: dict) -> None:
    out_stream.write(json.dumps(obj, separators=(",", ":")) + "\n")
    out_stream.flush()


def run_worker() -> int:
    protocol_out = sys.__stdout__
    sys.stdout = sys.stderr
    _configure_theme()

    while True:
        line = sys.stdin.readline()
        if not line:
            break
        raw = line.strip()
        if not raw:
            continue

        req_id = None
        try:
            envelope = json.loads(raw)
        except json.JSONDecodeError as exc:
            _write_worker_line(
                protocol_out,
                {
                    "id": req_id,
                    "ok": False,
                    "status": 400,
                    "code": "INVALID_CHART_REQUEST",
                    "error": f"Invalid JSON input: {exc}",
                },
            )
            continue

        if isinstance(envelope, dict) and "payload" in envelope:
            req_id = envelope.get("id")
            payload = envelope.get("payload")
        else:
            if isinstance(envelope, dict):
                req_id = envelope.get("id")
            payload = envelope

        try:
            data = render_chart_bytes(payload)
            b64 = base64.b64encode(data).decode("ascii")
            fmt = str((payload or {}).get("format") or "svg").strip().lower()
            if fmt == "png":
                gc.collect()
            _write_worker_line(
                protocol_out,
                {"id": req_id, "ok": True, "b64": b64},
            )
        except ValueError as exc:
            _write_worker_line(
                protocol_out,
                {
                    "id": req_id,
                    "ok": False,
                    "status": 400,
                    "code": "INVALID_CHART_REQUEST",
                    "error": f"Validation error: {exc}",
                },
            )
        except Exception as exc:
            _write_worker_line(
                protocol_out,
                {
                    "id": req_id,
                    "ok": False,
                    "status": 500,
                    "code": "CHART_RENDER_FAILED",
                    "error": f"Chart render error: {exc}",
                },
            )

    return 0


def main() -> int:
    if "--worker" in sys.argv[1:]:
        return run_worker()

    raw = sys.stdin.read()
    try:
        payload = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        sys.stderr.write(f"Invalid JSON input: {exc}\n")
        return 2

    try:
        data = render_chart_bytes(payload)
    except ValueError as exc:
        sys.stderr.write(f"Validation error: {exc}\n")
        return 2
    except Exception as exc:
        sys.stderr.write(f"Chart render error: {exc}\n")
        return 1

    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
