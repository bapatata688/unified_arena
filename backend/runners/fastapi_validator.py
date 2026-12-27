"""In-process Starlette/FastAPI TestClient runner & multi-step HTTP assertion engine."""

import warnings

warnings.filterwarnings("ignore", message=r".*httpx2.*")
warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"starlette(\..*)?")

from typing import Any, Dict, List, Optional, Tuple

import fastapi
from fastapi import APIRouter, Body, Depends, FastAPI, Header, HTTPException, Path, Query, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from starlette.testclient import TestClient


def build_fastapi_namespace() -> Dict[str, Any]:
    """Provides a rich FastAPI + Pydantic v2 module namespace for student server code."""
    return {
        "__builtins__": __builtins__,
        "fastapi": fastapi,
        "FastAPI": FastAPI,
        "APIRouter": APIRouter,
        "HTTPException": HTTPException,
        "Query": Query,
        "Path": Path,
        "Body": Body,
        "Header": Header,
        "Depends": Depends,
        "Response": Response,
        "JSONResponse": JSONResponse,
        "status": status,
        "BaseModel": BaseModel,
        "ConfigDict": ConfigDict,
        "Field": Field,
        "field_validator": field_validator,
        "model_validator": model_validator,
        "Optional": Optional,
        "List": List,
        "Dict": Dict,
        "Any": Any,
    }


def _find_fastapi_app(namespace: Dict[str, Any], preferred_name: str = "app") -> FastAPI:
    candidate = namespace.get(preferred_name)
    if isinstance(candidate, FastAPI):
        return candidate
    if isinstance(namespace.get("app"), FastAPI):
        return namespace["app"]
    for val in namespace.values():
        if isinstance(val, FastAPI):
            return val
    raise AttributeError(
        "No FastAPI instance found. Define `app = FastAPI(...)` at module scope."
    )


def _find_forbidden_keys(payload: Any, forbidden: List[str], path: str = "$") -> Optional[str]:
    if not forbidden:
        return None
    forbidden_set = set(forbidden)
    if isinstance(payload, dict):
        for k, v in payload.items():
            if k in forbidden_set:
                return f"Forbidden key '{k}' leaked at '{path}.{k}'"
            nested = _find_forbidden_keys(v, forbidden, f"{path}.{k}")
            if nested:
                return nested
    elif isinstance(payload, list):
        for idx, item in enumerate(payload):
            nested = _find_forbidden_keys(item, forbidden, f"{path}[{idx}]")
            if nested:
                return nested
    return None


def _check_subset(actual: Any, subset: Any, path: str = "$") -> Optional[str]:
    if isinstance(subset, dict):
        if not isinstance(actual, dict):
            return f"Expected dict at '{path}', got {type(actual).__name__}"
        for k, v in subset.items():
            if k not in actual:
                return f"Missing expected key '{k}' at '{path}'"
            err = _check_subset(actual[k], v, f"{path}.{k}")
            if err:
                return err
        return None
    if isinstance(subset, list):
        if not isinstance(actual, list) or len(actual) != len(subset):
            return f"List mismatch at '{path}': expected length {len(subset)}, got {len(actual) if isinstance(actual, list) else type(actual).__name__}"
        for idx, (a_item, s_item) in enumerate(zip(actual, subset)):
            err = _check_subset(a_item, s_item, f"{path}[{idx}]")
            if err:
                return err
        return None
    if isinstance(subset, bool) or isinstance(actual, bool):
        if type(subset) is not type(actual) or actual != subset:
            return f"Boolean mismatch at '{path}': expected {subset!r}, got {actual!r}"
        return None
    if isinstance(subset, float) and isinstance(actual, (int, float)):
        if abs(float(subset) - float(actual)) > 1e-4:
            return f"Float mismatch at '{path}': expected {subset}, got {actual}"
        return None
    if actual != subset:
        return f"Value mismatch at '{path}': expected {subset!r}, got {actual!r}"
    return None


def _normalize_steps(test_case: Dict[str, Any]) -> List[Dict[str, Any]]:
    if isinstance(test_case.get("steps"), list) and len(test_case["steps"]) > 0:
        return test_case["steps"]
    tc_input = test_case.get("input", {})
    if isinstance(tc_input, dict) and "method" in tc_input and "path" in tc_input:
        return [
            {
                **tc_input,
                "expectedStatus": test_case.get("expectedStatus", tc_input.get("expectedStatus", 200)),
                "expectedJson": test_case.get("expectedJson", test_case.get("expected")),
                "expectedSubset": test_case.get("expectedSubset"),
                "expectedKeys": test_case.get("expectedKeys"),
                "forbiddenKeys": test_case.get("forbiddenKeys"),
            }
        ]
    raise ValueError("FastAPI test case must provide non-empty 'steps' array.")


def run_fastapi_test_case(
    compiled_code: Any,
    test_case: Dict[str, Any],
    preferred_name: str = "app",
) -> Tuple[bool, List[Dict[str, Any]], Optional[str]]:
    """
    Re-executes compiled student code in a fresh namespace and runs all HTTP steps
    against a fresh TestClient(app) instance for strict per-test-case state isolation.
    """
    namespace = build_fastapi_namespace()
    exec(compiled_code, namespace)
    app = _find_fastapi_app(namespace, preferred_name)
    steps = _normalize_steps(test_case)
    trace: List[Dict[str, Any]] = []

    with TestClient(app, raise_server_exceptions=False) as client:
        for idx, step in enumerate(steps):
            method = str(step.get("method", "GET")).upper()
            path = str(step.get("path", "/"))
            req_kwargs: Dict[str, Any] = {}
            if step.get("params") is not None:
                req_kwargs["params"] = step["params"]
            if step.get("headers") is not None:
                req_kwargs["headers"] = step["headers"]
            if step.get("json") is not None:
                req_kwargs["json"] = step["json"]
            elif step.get("data") is not None:
                req_kwargs["data"] = step["data"]

            resp = client.request(method, path, **req_kwargs)
            try:
                resp_body = resp.json()
            except Exception:
                resp_body = resp.text

            step_error = None
            expected_status = step.get("expectedStatus")
            if expected_status is not None:
                allowed = expected_status if isinstance(expected_status, list) else [expected_status]
                if resp.status_code not in allowed:
                    step_error = (
                        f"Step {idx + 1} ({method} {path}): Expected HTTP status {expected_status}, "
                        f"got {resp.status_code}. Body: {resp_body}"
                    )

            if step_error is None and "expectedJson" in step and step["expectedJson"] is not None:
                if resp_body != step["expectedJson"]:
                    step_error = (
                        f"Step {idx + 1} ({method} {path}): JSON body mismatch.\n"
                        f"  Expected: {step['expectedJson']}\n"
                        f"  Obtained: {resp_body}"
                    )

            if step_error is None and step.get("expectedSubset") is not None:
                subset_err = _check_subset(resp_body, step["expectedSubset"])
                if subset_err:
                    step_error = f"Step {idx + 1} ({method} {path}): {subset_err}"

            if step_error is None and isinstance(step.get("expectedKeys"), list):
                keys = step["expectedKeys"]
                if resp.status_code >= 400 and not isinstance(resp_body, dict):
                    step_error = (
                        f"Step {idx + 1} ({method} {path}): Expected JSON object containing keys "
                        f"{keys} on HTTP {resp.status_code}, got {type(resp_body).__name__}."
                    )
                else:
                    target_items = resp_body if isinstance(resp_body, list) else [resp_body]
                    if len(target_items) == 0 and len(keys) > 0 and step.get("allowEmptyList") is False:
                        step_error = (
                            f"Step {idx + 1} ({method} {path}): Expected non-empty JSON array containing keys {keys}."
                        )
                    for item in target_items:
                        if step_error is not None:
                            break
                        if not isinstance(item, dict):
                            step_error = f"Step {idx + 1} ({method} {path}): Expected JSON object containing keys {keys}."
                            break
                        missing = [k for k in keys if k not in item]
                        if missing:
                            step_error = f"Step {idx + 1} ({method} {path}): Missing required response keys {missing}."
                            break

            if step_error is None and isinstance(step.get("forbiddenKeys"), list):
                leak = _find_forbidden_keys(resp_body, step["forbiddenKeys"])
                if leak:
                    step_error = f"Step {idx + 1} ({method} {path}): {leak}"

            if step_error is None and isinstance(step.get("expectedHeaders"), dict):
                lower_headers = {k.lower(): v for k, v in resp.headers.items()}
                for hk, hv in step["expectedHeaders"].items():
                    actual_hv = lower_headers.get(hk.lower())
                    if actual_hv is None or str(hv) not in str(actual_hv):
                        step_error = (
                            f"Step {idx + 1} ({method} {path}): Expected header '{hk}' containing {hv!r}, got {actual_hv!r}"
                        )
                        break

            trace.append(
                {
                    "stepIndex": idx + 1,
                    "method": method,
                    "path": path,
                    "statusCode": resp.status_code,
                    "expectedStatus": expected_status,
                    "responseBody": resp_body,
                    "passed": step_error is None,
                    "error": step_error,
                }
            )

            if step_error is not None:
                return False, trace, step_error

    return True, trace, None
