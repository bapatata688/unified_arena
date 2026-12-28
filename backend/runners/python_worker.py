"""Persistent NDJSON Python runner worker with POSIX fork isolation and Windows warm-module hygiene."""

import gc
import io
import json
import os
import sys
import traceback
import warnings
from typing import Any, Dict, Optional, Set

# Prevent OpenBLAS / OpenMP / MKL / NumExpr thread-pool deadlocks across os.fork() on POSIX.
if os.name != "nt":
    os.environ["OMP_NUM_THREADS"] = "1"
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    os.environ["MKL_NUM_THREADS"] = "1"
    os.environ["NUMEXPR_NUM_THREADS"] = "1"

RUNNER_DIR = os.path.dirname(os.path.abspath(__file__))
if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

# Duplicate worker stdout FD before redirecting fd 1 and sys.stdout so user prints/writes
# can never corrupt NDJSON framing.
_worker_stdout_fd = os.dup(sys.stdout.fileno())
_worker_stdout = os.fdopen(_worker_stdout_fd, "w", encoding="utf-8", buffering=1)
_worker_stdin = sys.stdin

try:
    _devnull_fd = os.open(os.devnull, os.O_WRONLY)
    try:
        os.dup2(_devnull_fd, 1)
    finally:
        os.close(_devnull_fd)
except OSError:
    pass

sys.stdout = sys.__stdout__ = io.StringIO()

import python_runner  # noqa: E402

WINDOWS_MAX_JOBS = 25
_preloaded_modes: Set[str] = set()


def _write_message(msg: Dict[str, Any]) -> None:
    _worker_stdout.write(json.dumps(msg, default=str) + "\n")
    _worker_stdout.flush()


def _ensure_preloaded(execution_mode: str) -> bool:
    """Lazily preloads mode dependencies once in the warm parent. Returns True if new modules loaded."""
    imported_new = False

    if "dsa" not in _preloaded_modes:
        import dsa_codecs  # noqa: F401
        import mutation_validator  # noqa: F401
        _preloaded_modes.add("dsa")
        imported_new = True

    if execution_mode == "pandas" and "pandas" not in _preloaded_modes:
        import numpy  # noqa: F401
        import pandas  # noqa: F401
        try:
            import pyarrow  # noqa: F401
        except ImportError:
            pass
        import pandas_validator  # noqa: F401
        _preloaded_modes.add("pandas")
        imported_new = True

    if execution_mode in ("rest_client", "fastapi_app") and "backend" not in _preloaded_modes:
        warnings.filterwarnings("ignore", message=r".*httpx2.*")
        warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"starlette(\..*)?")
        import fastapi  # noqa: F401
        import httpx  # noqa: F401
        import pydantic  # noqa: F401
        import requests  # noqa: F401
        import starlette  # noqa: F401
        import fastapi_validator  # noqa: F401
        import rest_mock_transport  # noqa: F401
        _preloaded_modes.add("backend")
        imported_new = True

    return imported_new


def _handle_posix(req_id: str, payload: Dict[str, Any]) -> None:
    execution_mode = payload.get("executionMode", "function")
    _ensure_preloaded(execution_mode)

    read_fd, write_fd = os.pipe()
    _worker_stdout.flush()
    try:
        sys.stderr.flush()
    except Exception:
        pass

    pid = os.fork()
    if pid == 0:
        try:
            os.close(read_fd)
            try:
                os.close(_worker_stdout_fd)
            except OSError:
                pass
            os.setsid()
            sys.stdout = sys.__stdout__ = io.StringIO()
            sys.stderr = sys.__stderr__ = io.StringIO()
            report = python_runner.run_payload(payload, emit_report=False)
            out_bytes = json.dumps({"ok": True, "report": report}, default=str).encode("utf-8")
            with os.fdopen(write_fd, "wb") as wf:
                wf.write(out_bytes)
                wf.flush()
        except BaseException as exc:
            try:
                err_bytes = json.dumps(
                    {
                        "ok": False,
                        "error": f"{type(exc).__name__}: {exc}",
                        "stackTrace": traceback.format_exc(),
                    },
                    default=str,
                ).encode("utf-8")
                with os.fdopen(write_fd, "wb") as wf:
                    wf.write(err_bytes)
                    wf.flush()
            except Exception:
                pass
        finally:
            os._exit(0)

    os.close(write_fd)
    _write_message({"id": req_id, "childPid": pid})

    chunks = []
    with os.fdopen(read_fd, "rb") as rf:
        while True:
            chunk = rf.read(65536)
            if not chunk:
                break
            chunks.append(chunk)

    _, wait_status = os.waitpid(pid, 0)
    raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
    if not raw:
        _write_message(
            {
                "id": req_id,
                "ok": False,
                "error": f"Forked runner child exited without report (status={wait_status}).",
                "stackTrace": None,
            }
        )
        return

    try:
        child_res = json.loads(raw)
    except Exception as exc:
        _write_message(
            {
                "id": req_id,
                "ok": False,
                "error": f"Invalid child runner JSON: {exc}",
                "stackTrace": None,
            }
        )
        return

    if child_res.get("ok"):
        _write_message({"id": req_id, "ok": True, "report": child_res["report"]})
    else:
        _write_message(
            {
                "id": req_id,
                "ok": False,
                "error": child_res.get("error", "Worker child failed"),
                "stackTrace": child_res.get("stackTrace"),
            }
        )


def _handle_windows(
    req_id: str,
    payload: Dict[str, Any],
    baseline_modules: Set[str],
    job_count: int,
) -> bool:
    execution_mode = payload.get("executionMode", "function")
    if _ensure_preloaded(execution_mode):
        baseline_modules.update(sys.modules.keys())

    saved_cwd = os.getcwd()
    saved_reclimit = sys.getrecursionlimit()
    saved_path = list(sys.path)
    saved_meta_path = list(sys.meta_path)
    saved_warnings = list(warnings.filters)
    saved_env = dict(os.environ)

    sys.stdout = sys.__stdout__ = io.StringIO()
    sys.stderr = sys.__stderr__ = io.StringIO()

    needs_recycle = False
    try:
        report = python_runner.run_payload(payload, emit_report=False)
    except BaseException as exc:
        _write_message(
            {
                "id": req_id,
                "ok": False,
                "error": f"{type(exc).__name__}: {exc}",
                "stackTrace": traceback.format_exc(),
                "recycle": True,
            }
        )
        return True
    finally:
        added_mods = [m for m in list(sys.modules.keys()) if m not in baseline_modules]
        loaded_native = False
        for mod_name in added_mods:
            mod = sys.modules.get(mod_name)
            mod_file = getattr(mod, "__file__", None) or ""
            if isinstance(mod_file, str) and mod_file.lower().endswith((".pyd", ".dll", ".so")):
                loaded_native = True
            sys.modules.pop(mod_name, None)

        try:
            os.chdir(saved_cwd)
        except OSError:
            pass
        try:
            sys.setrecursionlimit(saved_reclimit)
        except Exception:
            pass
        sys.path[:] = saved_path
        sys.meta_path[:] = saved_meta_path
        warnings.filters[:] = saved_warnings
        os.environ.clear()
        os.environ.update(saved_env)
        sys.stdout = sys.__stdout__ = io.StringIO()
        sys.stderr = sys.__stderr__ = io.StringIO()
        gc.collect()

    err_str = report.get("error") or ""
    status = report.get("status")
    needs_recycle = (
        loaded_native
        or status in ("TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED")
        or "SystemExit" in err_str
        or job_count >= WINDOWS_MAX_JOBS
    )

    _write_message(
        {
            "id": req_id,
            "ok": True,
            "report": report,
            "recycle": needs_recycle,
        }
    )
    return needs_recycle


def main() -> None:
    is_windows = os.name == "nt"
    baseline_modules: Optional[Set[str]] = set(sys.modules.keys()) if is_windows else None
    job_count = 0

    while True:
        line = _worker_stdin.readline()
        if not line:
            break
        line = line.strip()
        if not line:
            continue

        req_id = ""
        try:
            envelope = json.loads(line)
            req_id = str(envelope.get("id") or "")
            payload = envelope.get("payload")
            if not isinstance(payload, dict):
                raise ValueError("Missing payload object in worker request.")
        except Exception as exc:
            _write_message(
                {
                    "id": req_id,
                    "ok": False,
                    "error": f"Worker protocol error: {exc}",
                    "stackTrace": None,
                    "recycle": is_windows,
                }
            )
            if is_windows:
                break
            continue

        job_count += 1
        if is_windows:
            assert baseline_modules is not None
            should_exit = _handle_windows(req_id, payload, baseline_modules, job_count)
            if should_exit:
                break
        else:
            _handle_posix(req_id, payload)


if __name__ == "__main__":
    main()
