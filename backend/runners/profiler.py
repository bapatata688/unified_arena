"""Windows-compatible stdlib profiler using tracemalloc and time.perf_counter_ns()."""

import time
import tracemalloc


def profile_execution(target_function, *args, memory_limit_mb: int = 128, **kwargs) -> dict:
    """
    Executes target_function with sub-microsecond timing and heap memory tracking.
    Catches BaseException to intercept SystemExit (sys.exit) and MemoryError.
    Enforces active memory limit evaluation against memory_limit_mb.
    """
    was_tracing = tracemalloc.is_tracing()
    if was_tracing:
        tracemalloc.stop()

    tracemalloc.start()
    start_time_ns = time.perf_counter_ns()

    try:
        result = target_function(*args, **kwargs)
        exception = None
    except BaseException as exc:
        result = None
        exception = exc
    finally:
        end_time_ns = time.perf_counter_ns()
        _, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

    execution_duration_ms = (end_time_ns - start_time_ns) / 1_000_000.0
    memory_limit_bytes = memory_limit_mb * 1024 * 1024

    if peak_bytes > memory_limit_bytes or isinstance(exception, MemoryError):
        status = "MEMORY_LIMIT_EXCEEDED"
    elif exception is not None:
        status = "RUNTIME_ERROR"
    else:
        status = "SUCCESS"

    return {
        "status": status,
        "result": result,
        "exception": exception,
        "executionTimeMs": round(execution_duration_ms, 3),
        "peakMemoryBytes": peak_bytes,
    }
