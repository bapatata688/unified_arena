"""Unified, Windows-compatible Python 3.12+ child runner for DSA, Pandas, and Backend/FastAPI Arenas."""

import bisect
import collections
import copy
import heapq
import io
import json
import math
import os
import sys
import traceback
import warnings
from typing import Any, Dict, List, Optional, Set, Tuple

# Ensure runner directory is importable regardless of cwd
RUNNER_DIR = os.path.dirname(os.path.abspath(__file__))
if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

from profiler import profile_execution


def read_inbound_payload() -> dict:
    raw_payload = sys.stdin.read()
    if not raw_payload.strip():
        raise ValueError("Empty execution payload received on stdin.")
    return json.loads(raw_payload)


def generate_diff(expected: Any, actual: Any) -> str:
    if type(expected) != type(actual):
        return f"Type Mismatch: Expected type '{type(expected).__name__}', but obtained '{type(actual).__name__}'"

    if isinstance(expected, (list, tuple)) and isinstance(actual, (list, tuple)):
        if len(expected) != len(actual):
            return (
                f"Length Mismatch: Expected {len(expected)} elements, but obtained {len(actual)} elements.\n"
                f"Expected: {expected}\nActual:   {actual}"
            )
        for idx, (exp_item, act_item) in enumerate(zip(expected, actual)):
            if exp_item != act_item:
                return (
                    f"Discrepancy at index [{idx}]:\n"
                    f"  Expected: {exp_item}\n"
                    f"  Obtained: {act_item}\n"
                    f"Full Expected: {expected}\n"
                    f"Full Actual:   {actual}"
                )

    if isinstance(expected, float) and isinstance(actual, float):
        if abs(expected - actual) > 1e-5:
            return (
                "Float Value Discrepancy (Tolerance 1e-5):\n"
                f"  Expected: {expected}\n"
                f"  Obtained: {actual}\n"
                f"  Delta:    {abs(expected - actual)}"
            )

    return f"Value Discrepancy:\n  Expected: {expected}\n  Obtained: {actual}"


def _canonical_sort_key(val: Any, inner_unordered: bool = False) -> Tuple:
    if val is None:
        return (0, "")
    if isinstance(val, bool):
        return (1, int(val))
    if isinstance(val, (int, float)):
        return (2, float(val))
    if isinstance(val, str):
        return (3, val)
    if isinstance(val, list):
        items = [_canonical_sort_key(x, inner_unordered=inner_unordered) for x in val]
        if inner_unordered:
            items = sorted(items)
        return (4, tuple(items))
    if isinstance(val, dict):
        return (
            5,
            tuple(
                sorted(
                    (str(k), _canonical_sort_key(v, inner_unordered=inner_unordered))
                    for k, v in val.items()
                )
            ),
        )
    return (6, str(val))


def _values_equal(
    expected: Any,
    actual: Any,
    unordered: Any = False,
    inner_unordered: bool = False,
) -> bool:
    if isinstance(expected, bool) or isinstance(actual, bool):
        return type(expected) is type(actual) and expected == actual
    if isinstance(expected, float) and isinstance(actual, (int, float)):
        return abs(float(expected) - float(actual)) <= 1e-5
    if isinstance(actual, float) and isinstance(expected, (int, float)):
        return abs(float(expected) - float(actual)) <= 1e-5
    if isinstance(expected, dict) and isinstance(actual, dict):
        if set(expected.keys()) != set(actual.keys()):
            return False
        return all(
            _values_equal(expected[k], actual[k], unordered=False, inner_unordered=False)
            for k in expected
        )
    outer_unordered = bool(unordered)
    deep_inner = bool(inner_unordered) or unordered == "deep"
    if outer_unordered and isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            return False
        try:
            norm_exp = sorted(expected, key=lambda x: _canonical_sort_key(x, inner_unordered=deep_inner))
            norm_act = sorted(actual, key=lambda x: _canonical_sort_key(x, inner_unordered=deep_inner))
            return all(
                _values_equal(e, a, unordered=deep_inner, inner_unordered=deep_inner)
                for e, a in zip(norm_exp, norm_act)
            )
        except Exception:
            return False
    if isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            return False
        return all(
            _values_equal(e, a, unordered=False, inner_unordered=False)
            for e, a in zip(expected, actual)
        )
    return expected == actual


def _build_base_namespace() -> dict:
    return {
        "__builtins__": __builtins__,
        "Optional": Optional,
        "List": List,
        "Dict": Dict,
        "Set": Set,
        "Tuple": Tuple,
        "Any": Any,
        "deque": collections.deque,
        "defaultdict": collections.defaultdict,
        "Counter": collections.Counter,
        "heapq": heapq,
        "bisect": bisect,
        "math": math,
        "collections": collections,
    }


def _resolve_callable(namespace: dict, function_name: str, execution_mode: str = "function"):
    if execution_mode == "class_design":
        if function_name in namespace and isinstance(namespace[function_name], type):
            cls = namespace[function_name]

            def run_design_ops(operations: list, args: list):
                obj = None
                results = []
                for op, op_args in zip(operations, args):
                    if op == function_name:
                        obj = cls(*op_args)
                        results.append(None)
                    else:
                        method = getattr(obj, op)
                        results.append(method(*op_args))
                return results

            return run_design_ops
        raise AttributeError(f"Class '{function_name}' not found in module scope.")

    if "Solution" in namespace and isinstance(namespace["Solution"], type):
        instance = namespace["Solution"]()
        if hasattr(instance, function_name):
            return getattr(instance, function_name)
    if function_name in namespace and callable(namespace[function_name]):
        return namespace[function_name]
    raise AttributeError(
        f"Entrypoint '{function_name}' not found on class Solution or module scope."
    )


def _run_dsa_mode(payload: dict) -> dict:
    from dsa_codecs import GraphNode, GraphNodeCodec, ListNode, ListNodeCodec, TreeNode, TreeNodeCodec
    from mutation_validator import InPlaceMutationValidator

    function_name = payload["functionName"]
    execution_mode = payload.get("executionMode", "function")
    user_code = payload["userCode"]
    codec = payload.get("codec", "primitive")
    is_in_place = bool(payload.get("isInPlace", False))
    in_place_param = payload.get("inPlaceParam", "nums")
    memory_limit_mb = int(payload.get("memoryLimitMb", 128))
    time_limit_ms = float(payload.get("timeLimitMs", 2000))
    test_cases = payload.get("testCases", [])
    unordered = payload.get("unordered", False)
    inner_unordered = bool(payload.get("innerUnordered", False))

    def deserialize_arg(key: str, value: Any, test_input: dict) -> Any:
        if codec == "linked_list":
            if key in ("head", "l1", "l2", "list1", "list2") and isinstance(value, list):
                pos = test_input.get("pos", -1) if key == "head" else -1
                return ListNodeCodec.deserialize(value, pos=pos)
            if key == "lists" and isinstance(value, list):
                return [ListNodeCodec.deserialize(item) for item in value]
        elif codec == "tree":
            if key in ("root", "p", "q", "subRoot") and isinstance(value, list):
                return TreeNodeCodec.deserialize(value)
        elif codec == "graph":
            if key in ("node",) and isinstance(value, list):
                return GraphNodeCodec.deserialize(value)
        return copy.deepcopy(value)

    def serialize_output(value: Any) -> Any:
        if isinstance(value, ListNode) or (codec == "linked_list" and value is None):
            vals, _ = ListNodeCodec.serialize(value)
            return vals
        if isinstance(value, TreeNode) or (codec == "tree" and value is None):
            return TreeNodeCodec.serialize(value)
        if isinstance(value, GraphNode) or (codec == "graph" and value is None):
            return GraphNodeCodec.serialize(value)
        return value

    namespace = _build_base_namespace()
    namespace.update({"ListNode": ListNode, "TreeNode": TreeNode, "GraphNode": GraphNode})

    compiled = compile(user_code, "<solution>", "exec")
    exec(compiled, namespace)
    target_fn = _resolve_callable(namespace, function_name, execution_mode)

    total_time_ms = 0.0
    peak_memory_bytes = 0
    passed_tests = 0

    for tc in test_cases:
        tc_input = tc.get("input", {})
        expected = tc.get("expected")
        tc_unordered = tc.get("unordered", unordered)
        tc_inner_unordered = bool(tc.get("innerUnordered", inner_unordered))

        if isinstance(tc_input, dict):
            call_kwargs = {
                k: deserialize_arg(k, v, tc_input)
                for k, v in tc_input.items()
                if not (codec == "linked_list" and k == "pos")
            }
        else:
            call_kwargs = {}

        if is_in_place:
            mutable_arg = call_kwargs.get(in_place_param)
            extra_args = [v for k, v in call_kwargs.items() if k != in_place_param]
            expected_state = deserialize_arg(in_place_param, expected, tc_input)
            expected_return = tc.get("expectedReturn", None)

            prof = profile_execution(
                InPlaceMutationValidator.validate,
                target_fn,
                mutable_arg,
                expected_state,
                *extra_args,
                expected_return=expected_return,
                user_code=user_code,
                param_name=in_place_param,
                memory_limit_mb=memory_limit_mb,
            )
        else:
            prof = profile_execution(
                target_fn,
                memory_limit_mb=memory_limit_mb,
                **call_kwargs,
            )

        total_time_ms += prof["executionTimeMs"]
        peak_memory_bytes = max(peak_memory_bytes, prof["peakMemoryBytes"])

        if prof["status"] == "MEMORY_LIMIT_EXCEEDED":
            return {
                "status": "MEMORY_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": (
                    f"Memory Limit Exceeded: Peak allocation {prof['peakMemoryBytes']} bytes "
                    f"exceeded {memory_limit_mb} MB ceiling."
                ),
                "stackTrace": None,
            }

        if prof["status"] == "RUNTIME_ERROR":
            exc = prof["exception"]
            return {
                "status": "RUNTIME_ERROR",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"{type(exc).__name__}: {exc}",
                "stackTrace": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            }

        if total_time_ms > time_limit_ms:
            return {
                "status": "TIME_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"Time Limit Exceeded: User execution took {round(total_time_ms, 1)}ms (> {time_limit_ms}ms).",
                "stackTrace": None,
            }

        if is_in_place:
            val_res = prof["result"]
            if not val_res["passed"]:
                return {
                    "status": "WRONG_ANSWER",
                    "executionTimeMs": round(total_time_ms, 3),
                    "peakMemoryBytes": peak_memory_bytes,
                    "passedTests": passed_tests,
                    "failedTestCase": {
                        "id": tc.get("id"),
                        "input": tc_input,
                        "expected": expected,
                        "diff": val_res["error"],
                    },
                    "error": val_res["error"],
                    "stackTrace": None,
                }
        else:
            actual = serialize_output(prof["result"])
            acceptable = tc.get("acceptableOutputs")
            if acceptable is not None:
                matched = any(
                    _values_equal(
                        cand,
                        actual,
                        unordered=tc_unordered,
                        inner_unordered=tc_inner_unordered,
                    )
                    for cand in acceptable
                )
            else:
                matched = _values_equal(
                    expected,
                    actual,
                    unordered=tc_unordered,
                    inner_unordered=tc_inner_unordered,
                )
            if not matched:
                diff_text = generate_diff(expected, actual)
                return {
                    "status": "WRONG_ANSWER",
                    "executionTimeMs": round(total_time_ms, 3),
                    "peakMemoryBytes": peak_memory_bytes,
                    "passedTests": passed_tests,
                    "failedTestCase": {
                        "id": tc.get("id"),
                        "input": tc_input,
                        "expected": expected,
                        "actual": actual,
                        "diff": diff_text,
                    },
                    "error": diff_text,
                    "stackTrace": None,
                }

        passed_tests += 1

    return {
        "status": "ACCEPTED",
        "executionTimeMs": round(total_time_ms, 3),
        "peakMemoryBytes": peak_memory_bytes,
        "passedTests": passed_tests,
        "failedTestCase": None,
        "error": None,
        "stackTrace": None,
    }


def _run_pandas_mode(payload: dict) -> dict:
    import numpy as np
    import pandas as pd
    from pandas_validator import (
        check_pandas_ast_antipatterns,
        deserialize_pandas_arg,
        validate_pandas_output,
    )

    function_name = payload["functionName"]
    user_code = payload["userCode"]
    forbid_loops = payload.get("forbidLoops", True)
    order_matters = payload.get("orderMatters", True)
    check_index = bool(payload.get("checkIndex", False))
    memory_limit_mb = int(payload.get("memoryLimitMb", 256))
    time_limit_ms = float(payload.get("timeLimitMs", 3000))
    test_cases = payload.get("testCases", [])

    if forbid_loops:
        lint_err = check_pandas_ast_antipatterns(user_code)
        if lint_err:
            first_tc = test_cases[0] if test_cases else {}
            return {
                "status": "WRONG_ANSWER",
                "executionTimeMs": 0.0,
                "peakMemoryBytes": 0,
                "passedTests": 0,
                "failedTestCase": {
                    "id": first_tc.get("id"),
                    "input": first_tc.get("input"),
                    "expected": first_tc.get("expected"),
                    "actual": None,
                    "diff": lint_err,
                },
                "error": lint_err,
                "stackTrace": None,
            }

    namespace = _build_base_namespace()
    namespace.update({"pd": pd, "np": np})

    compiled = compile(user_code, "<solution>", "exec")
    exec(compiled, namespace)
    target_fn = _resolve_callable(namespace, function_name, "function")

    total_time_ms = 0.0
    peak_memory_bytes = 0
    passed_tests = 0
    last_actual = None

    for tc in test_cases:
        tc_input = tc.get("input", {})
        expected = tc.get("expected")
        tc_order = tc.get("orderMatters", order_matters)
        tc_check_idx = bool(tc.get("checkIndex", check_index))

        call_kwargs = (
            {k: deserialize_pandas_arg(v) for k, v in tc_input.items()}
            if isinstance(tc_input, dict)
            else {}
        )

        prof = profile_execution(target_fn, memory_limit_mb=memory_limit_mb, **call_kwargs)
        total_time_ms += prof["executionTimeMs"]
        peak_memory_bytes = max(peak_memory_bytes, prof["peakMemoryBytes"])

        if prof["status"] == "MEMORY_LIMIT_EXCEEDED":
            return {
                "status": "MEMORY_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": (
                    f"Memory Limit Exceeded: Peak allocation {prof['peakMemoryBytes']} bytes "
                    f"exceeded {memory_limit_mb} MB ceiling."
                ),
                "stackTrace": None,
            }

        if prof["status"] == "RUNTIME_ERROR":
            exc = prof["exception"]
            return {
                "status": "RUNTIME_ERROR",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"{type(exc).__name__}: {exc}",
                "stackTrace": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            }

        if total_time_ms > time_limit_ms:
            return {
                "status": "TIME_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"Time Limit Exceeded: User execution took {round(total_time_ms, 1)}ms (> {time_limit_ms}ms).",
                "stackTrace": None,
            }

        val_res = validate_pandas_output(
            expected,
            prof["result"],
            order_matters=bool(tc_order),
            check_index=tc_check_idx,
        )
        last_actual = val_res["actualSerialized"]

        if not val_res["passed"]:
            return {
                "status": "WRONG_ANSWER",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {
                    "id": tc.get("id"),
                    "input": tc_input,
                    "expected": expected,
                    "actual": val_res["actualSerialized"],
                    "diff": val_res["error"],
                    "diffDetails": val_res["diff"],
                },
                "error": val_res["error"],
                "stackTrace": None,
            }

        passed_tests += 1

    return {
        "status": "ACCEPTED",
        "executionTimeMs": round(total_time_ms, 3),
        "peakMemoryBytes": peak_memory_bytes,
        "passedTests": passed_tests,
        "failedTestCase": None,
        "actualOutput": last_actual,
        "error": None,
        "stackTrace": None,
    }


def _run_rest_client_mode(payload: dict) -> dict:
    warnings.filterwarnings("ignore", message=r".*httpx2.*")
    warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"starlette(\..*)?")

    import httpx
    import requests
    from rest_mock_transport import install_mock_transport

    function_name = payload["functionName"]
    user_code = payload["userCode"]
    memory_limit_mb = int(payload.get("memoryLimitMb", 256))
    time_limit_ms = float(payload.get("timeLimitMs", 3000))
    test_cases = payload.get("testCases", [])
    unordered = payload.get("unordered", False)
    inner_unordered = bool(payload.get("innerUnordered", False))
    default_spec = payload.get("mockApiSpec")

    namespace = _build_base_namespace()
    namespace.update({"requests": requests, "httpx": httpx, "json": json})

    compiled = compile(user_code, "<solution>", "exec")
    exec(compiled, namespace)
    target_fn = _resolve_callable(namespace, function_name, "function")

    total_time_ms = 0.0
    peak_memory_bytes = 0
    passed_tests = 0
    last_actual = None

    for tc in test_cases:
        tc_input = tc.get("input", {})
        expected = tc.get("expected")
        tc_unordered = tc.get("unordered", unordered)
        tc_inner_unordered = bool(tc.get("innerUnordered", inner_unordered))
        spec = tc.get("mockApiSpec") or default_spec

        call_kwargs = copy.deepcopy(tc_input) if isinstance(tc_input, dict) else {}

        with install_mock_transport(spec):
            prof = profile_execution(target_fn, memory_limit_mb=memory_limit_mb, **call_kwargs)

        total_time_ms += prof["executionTimeMs"]
        peak_memory_bytes = max(peak_memory_bytes, prof["peakMemoryBytes"])

        if prof["status"] == "MEMORY_LIMIT_EXCEEDED":
            return {
                "status": "MEMORY_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": (
                    f"Memory Limit Exceeded: Peak allocation {prof['peakMemoryBytes']} bytes "
                    f"exceeded {memory_limit_mb} MB ceiling."
                ),
                "stackTrace": None,
            }

        if prof["status"] == "RUNTIME_ERROR":
            exc = prof["exception"]
            return {
                "status": "RUNTIME_ERROR",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"{type(exc).__name__}: {exc}",
                "stackTrace": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            }

        if total_time_ms > time_limit_ms:
            return {
                "status": "TIME_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc_input, "expected": expected},
                "error": f"Time Limit Exceeded: User execution took {round(total_time_ms, 1)}ms (> {time_limit_ms}ms).",
                "stackTrace": None,
            }

        actual = prof["result"]
        last_actual = actual
        acceptable = tc.get("acceptableOutputs")
        if acceptable is not None:
            matched = any(
                _values_equal(
                    cand,
                    actual,
                    unordered=tc_unordered,
                    inner_unordered=tc_inner_unordered,
                )
                for cand in acceptable
            )
        else:
            matched = _values_equal(
                expected,
                actual,
                unordered=tc_unordered,
                inner_unordered=tc_inner_unordered,
            )

        if not matched:
            diff_text = generate_diff(expected, actual)
            return {
                "status": "WRONG_ANSWER",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {
                    "id": tc.get("id"),
                    "input": tc_input,
                    "expected": expected,
                    "actual": actual,
                    "diff": diff_text,
                },
                "error": diff_text,
                "stackTrace": None,
            }

        passed_tests += 1

    return {
        "status": "ACCEPTED",
        "executionTimeMs": round(total_time_ms, 3),
        "peakMemoryBytes": peak_memory_bytes,
        "passedTests": passed_tests,
        "failedTestCase": None,
        "actualOutput": last_actual,
        "error": None,
        "stackTrace": None,
    }


def _run_fastapi_mode(payload: dict) -> dict:
    warnings.filterwarnings("ignore", message=r".*httpx2.*")
    warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"starlette(\..*)?")

    from fastapi_validator import run_fastapi_test_case

    function_name = payload.get("functionName", "app")
    user_code = payload["userCode"]
    memory_limit_mb = int(payload.get("memoryLimitMb", 256))
    time_limit_ms = float(payload.get("timeLimitMs", 3000))
    test_cases = payload.get("testCases", [])

    compiled = compile(user_code, "<solution>", "exec")

    total_time_ms = 0.0
    peak_memory_bytes = 0
    passed_tests = 0
    all_traces: List[Dict[str, Any]] = []

    for tc in test_cases:
        prof = profile_execution(
            run_fastapi_test_case,
            compiled,
            tc,
            function_name,
            memory_limit_mb=memory_limit_mb,
        )

        total_time_ms += prof["executionTimeMs"]
        peak_memory_bytes = max(peak_memory_bytes, prof["peakMemoryBytes"])

        if prof["status"] == "MEMORY_LIMIT_EXCEEDED":
            return {
                "status": "MEMORY_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc.get("steps"), "expected": None},
                "error": (
                    f"Memory Limit Exceeded: Peak allocation {prof['peakMemoryBytes']} bytes "
                    f"exceeded {memory_limit_mb} MB ceiling."
                ),
                "stackTrace": None,
            }

        if prof["status"] == "RUNTIME_ERROR":
            exc = prof["exception"]
            return {
                "status": "RUNTIME_ERROR",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc.get("steps"), "expected": None},
                "error": f"{type(exc).__name__}: {exc}",
                "stackTrace": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            }

        if total_time_ms > time_limit_ms:
            return {
                "status": "TIME_LIMIT_EXCEEDED",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "failedTestCase": {"id": tc.get("id"), "input": tc.get("steps"), "expected": None},
                "error": f"Time Limit Exceeded: User execution took {round(total_time_ms, 1)}ms (> {time_limit_ms}ms).",
                "stackTrace": None,
            }

        passed, trace, err_msg = prof["result"]
        all_traces.append({"testId": tc.get("id"), "steps": trace})

        if not passed:
            return {
                "status": "WRONG_ANSWER",
                "executionTimeMs": round(total_time_ms, 3),
                "peakMemoryBytes": peak_memory_bytes,
                "passedTests": passed_tests,
                "httpTrace": trace,
                "failedTestCase": {
                    "id": tc.get("id"),
                    "input": tc.get("steps"),
                    "expected": trace[-1].get("expectedStatus") if trace else None,
                    "actual": trace[-1].get("responseBody") if trace else None,
                    "diff": err_msg,
                },
                "error": err_msg,
                "stackTrace": None,
            }

        passed_tests += 1

    return {
        "status": "ACCEPTED",
        "executionTimeMs": round(total_time_ms, 3),
        "peakMemoryBytes": peak_memory_bytes,
        "passedTests": passed_tests,
        "httpTrace": all_traces[-1]["steps"] if all_traces else [],
        "failedTestCase": None,
        "error": None,
        "stackTrace": None,
    }


def run_payload(payload: dict, emit_report: bool = True) -> dict:
    run_nonce = payload.get("runNonce", "")
    execution_mode = payload.get("executionMode", "function")
    test_cases = payload.get("testCases", [])

    begin_marker = f"---JSON_REPORT_BEGIN_{run_nonce}---" if run_nonce else ""
    end_marker = f"---JSON_REPORT_END_{run_nonce}---" if run_nonce else ""

    real_stdout = sys.__stdout__
    real_stderr = sys.__stderr__
    captured_stdout = io.StringIO()
    captured_stderr = io.StringIO()

    sys.stdout = sys.__stdout__ = captured_stdout
    sys.stderr = sys.__stderr__ = captured_stderr

    result = {
        "status": "RUNTIME_ERROR",
        "executionTimeMs": 0.0,
        "peakMemoryBytes": 0,
        "passedTests": 0,
        "failedTestCase": None,
        "error": "Unknown error",
        "stackTrace": None,
    }

    try:
        if execution_mode == "pandas":
            result = _run_pandas_mode(payload)
        elif execution_mode == "rest_client":
            result = _run_rest_client_mode(payload)
        elif execution_mode == "fastapi_app":
            result = _run_fastapi_mode(payload)
        else:
            result = _run_dsa_mode(payload)
    except BaseException as exc:
        result = {
            "status": "RUNTIME_ERROR",
            "executionTimeMs": 0.0,
            "peakMemoryBytes": 0,
            "passedTests": 0,
            "failedTestCase": None,
            "error": f"{type(exc).__name__}: {exc}",
            "stackTrace": traceback.format_exc(),
        }
    finally:
        raw_stdout = captured_stdout.getvalue()
        raw_stderr = captured_stderr.getvalue()
        if run_nonce:
            sanitized_stdout = raw_stdout.replace(begin_marker, "").replace(end_marker, "")
            sanitized_stderr = raw_stderr.replace(begin_marker, "").replace(end_marker, "")
        else:
            sanitized_stdout = raw_stdout
            sanitized_stderr = raw_stderr

        sys.stdout = sys.__stdout__ = real_stdout
        sys.stderr = sys.__stderr__ = real_stderr

        stack_trace = result.get("stackTrace")
        if sanitized_stderr and not stack_trace:
            stack_trace = sanitized_stderr

        report = {
            "status": result["status"],
            "executionTimeMs": result.get("executionTimeMs", 0.0),
            "peakMemoryBytes": result.get("peakMemoryBytes", 0),
            "userStdout": sanitized_stdout,
            "totalTests": len(test_cases),
            "passedTests": result.get("passedTests", 0),
            "failedTestCase": result.get("failedTestCase"),
            "error": result.get("error"),
            "stackTrace": stack_trace,
        }
        if "httpTrace" in result:
            report["httpTrace"] = result["httpTrace"]
        if "actualOutput" in result:
            report["actualOutput"] = result["actualOutput"]

        if emit_report and real_stdout is not None:
            real_stdout.write(f"{begin_marker}\n")
            real_stdout.write(json.dumps(report, default=str) + "\n")
            real_stdout.write(f"{end_marker}\n")
            real_stdout.flush()

    return report


if __name__ == "__main__":
    inbound = read_inbound_payload()
    run_payload(inbound)
