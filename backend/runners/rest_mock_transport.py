"""Offline deterministic ASGI mock transport for REST API client exercises."""

import warnings

warnings.filterwarnings("ignore", message=r".*httpx2.*")
warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"starlette(\..*)?")

import base64
import contextlib
import copy
import io
import math
import urllib.error
import urllib.parse
import urllib.request
from email.message import Message
from typing import Any, Dict, List, Optional

import httpx
import requests
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.testclient import TestClient


def _decode_cursor(cursor_val: Optional[str]) -> int:
    if not cursor_val:
        return 0
    try:
        decoded = base64.urlsafe_b64decode(cursor_val.encode("ascii")).decode("ascii")
        if decoded.startswith("offset:"):
            return max(0, int(decoded.split(":", 1)[1]))
    except Exception:
        pass
    try:
        return max(0, int(cursor_val))
    except Exception:
        return 0


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(f"offset:{offset}".encode("ascii")).decode("ascii")


def _matches_filter(item_val: Any, query_val: str) -> bool:
    if item_val is None:
        return query_val.lower() in ("null", "none", "")
    if isinstance(item_val, bool):
        return str(item_val).lower() == query_val.lower()
    return str(item_val) == str(query_val)


def build_mock_app(mock_api_spec: Optional[Dict[str, Any]]) -> FastAPI:
    """Compiles a mockApiSpec dictionary into an in-memory FastAPI ASGI application."""
    mock_app = FastAPI(title="Unified Arena Mock API")
    spec = mock_api_spec or {}
    routes: List[Dict[str, Any]] = spec.get("routes", [])

    for route in routes:
        route_cfg = copy.deepcopy(route)
        path = route_cfg.get("path", "/")
        method = str(route_cfg.get("method", "GET")).upper()
        state = {
            "calls": 0,
            "items": copy.deepcopy(route_cfg.get("items", [])),
        }

        def make_endpoint(cfg: Dict[str, Any], route_state: Dict[str, Any]):
            async def endpoint(request: Request):
                call_idx = route_state["calls"]
                route_state["calls"] += 1

                req_headers = cfg.get("requiredHeaders")
                if isinstance(req_headers, dict) and req_headers:
                    incoming_lower = {k.lower(): v for k, v in request.headers.items()}
                    for hk, hv in req_headers.items():
                        if incoming_lower.get(hk.lower()) != str(hv):
                            return JSONResponse(
                                status_code=401,
                                content={"detail": f"Unauthorized: missing or invalid header '{hk}'"},
                            )

                status_seq = cfg.get("statusSequence")
                if isinstance(status_seq, list) and len(status_seq) > 0:
                    code = int(status_seq[min(call_idx, len(status_seq) - 1)])
                    if code >= 400:
                        headers = {}
                        if code in (429, 503):
                            headers["Retry-After"] = str(cfg.get("retryAfter", 0))
                        detail = cfg.get(
                            "errorMessage",
                            "Rate limit exceeded" if code == 429 else "Mock API error",
                        )
                        return JSONResponse(
                            status_code=code,
                            content={"detail": detail},
                            headers=headers,
                        )

                if cfg.get("staticResponse") is not None:
                    return JSONResponse(
                        status_code=int(cfg.get("staticStatus", 200)),
                        content=copy.deepcopy(cfg["staticResponse"]),
                    )

                if request.method == "POST" and cfg.get("appendOnPost"):
                    try:
                        payload = await request.json()
                    except Exception:
                        payload = {}
                    new_item = dict(payload)
                    if "id" not in new_item:
                        new_item["id"] = len(route_state["items"]) + 1
                    route_state["items"].append(new_item)
                    return JSONResponse(status_code=201, content=new_item)

                items = list(route_state["items"])
                qp = request.query_params

                # Path parameter matching (e.g. /users/{user_id})
                if request.path_params:
                    matched = []
                    for it in items:
                        if not isinstance(it, dict):
                            continue
                        ok = True
                        for pk, pv in request.path_params.items():
                            item_val = it.get(pk, it.get("id"))
                            if str(item_val) != str(pv):
                                ok = False
                                break
                        if ok:
                            matched.append(it)
                    if cfg.get("singleObject", True):
                        if not matched:
                            return JSONResponse(status_code=404, content={"detail": "Not found"})
                        return JSONResponse(status_code=200, content=matched[0])
                    items = matched

                # Query filtering
                for f_field in cfg.get("filterFields", []):
                    if f_field in qp and qp[f_field] != "":
                        target_val = qp[f_field]
                        items = [
                            it
                            for it in items
                            if isinstance(it, dict) and _matches_filter(it.get(f_field), target_val)
                        ]

                # Sorting
                sort_param = cfg.get("sortParam", "sort_by")
                order_param = cfg.get("orderParam", "order")
                sort_fields = cfg.get("sortFields", [])
                requested_sort = qp.get(sort_param)
                if requested_sort and requested_sort in sort_fields:
                    reverse = str(qp.get(order_param, "asc")).lower() == "desc"
                    items.sort(
                        key=lambda it: (
                            it.get(requested_sort) is None,
                            it.get(requested_sort, ""),
                        ),
                        reverse=reverse,
                    )

                if cfg.get("notFoundOnEmpty") and len(items) == 0:
                    return JSONResponse(status_code=404, content={"detail": "Not found"})

                pagination_type = cfg.get("paginationType", "none")
                page_size = int(cfg.get("pageSize", 10))
                envelope_key = cfg.get("envelopeKey", "data")

                if pagination_type == "page":
                    page_param = cfg.get("pageParam", "page")
                    per_page_param = cfg.get("perPageParam", "per_page")
                    try:
                        page = max(1, int(qp.get(page_param, 1)))
                    except ValueError:
                        page = 1
                    try:
                        per_page = max(1, int(qp.get(per_page_param, page_size)))
                    except ValueError:
                        per_page = page_size
                    total = len(items)
                    total_pages = math.ceil(total / per_page) if total > 0 else 0
                    start = (page - 1) * per_page
                    page_items = items[start : start + per_page]
                    return JSONResponse(
                        status_code=200,
                        content={
                            "page": page,
                            "per_page": per_page,
                            "total": total,
                            "total_pages": total_pages,
                            envelope_key: page_items,
                        },
                    )

                if pagination_type == "cursor":
                    cursor_param = cfg.get("cursorParam", "cursor")
                    limit_param = cfg.get("limitParam", "limit")
                    offset = _decode_cursor(qp.get(cursor_param))
                    try:
                        limit = max(1, int(qp.get(limit_param, page_size)))
                    except ValueError:
                        limit = page_size
                    page_items = items[offset : offset + limit]
                    next_offset = offset + limit
                    next_cursor = _encode_cursor(next_offset) if next_offset < len(items) else None
                    return JSONResponse(
                        status_code=200,
                        content={
                            envelope_key: page_items,
                            "next_cursor": next_cursor,
                            "has_more": next_cursor is not None,
                            "total": len(items),
                        },
                    )

                # Non-paginated response
                if cfg.get("envelopeKey"):
                    return JSONResponse(status_code=200, content={cfg["envelopeKey"]: items})
                return JSONResponse(status_code=200, content=items)

            return endpoint

        mock_app.add_api_route(path, make_endpoint(route_cfg, state), methods=[method])

    return mock_app


class SyncASGITransport(httpx.BaseTransport):
    """Synchronous httpx transport delegating http://mockapi.local/* requests to TestClient(mock_app)."""

    def __init__(self, test_client: TestClient):
        self._client = test_client

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        if (request.url.host or "").lower() != "mockapi.local":
            raise httpx.ConnectError(
                f"Offline Sandbox Error: External host '{request.url.host}' is blocked. Use http://mockapi.local."
            )
        target = request.url.raw_path.decode("ascii") if isinstance(request.url.raw_path, bytes) else str(request.url.raw_path)
        headers = {k: v for k, v in request.headers.items() if k.lower() != "host"}
        body = request.read()
        resp = self._client.request(
            method=request.method,
            url=target,
            headers=headers,
            content=body if body else None,
        )
        return httpx.Response(
            status_code=resp.status_code,
            headers=list(resp.headers.items()),
            content=resp.content,
            request=request,
        )


class _BlockedAsyncTransport(httpx.AsyncBaseTransport):
    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(
            f"Offline Sandbox Error: External host '{request.url.host}' is blocked. Use http://mockapi.local."
        )


class _UrllibMockResponse:
    def __init__(self, url: str, status: int, headers: Dict[str, str], body: bytes):
        self.url = url
        self.status = status
        self.code = status
        self._body = io.BytesIO(body)
        msg = Message()
        for k, v in headers.items():
            msg[k] = v
        self.headers = msg

    def read(self, amt: int = -1) -> bytes:
        return self._body.read(amt)

    def getcode(self) -> int:
        return self.status

    def geturl(self) -> str:
        return self.url

    def info(self) -> Message:
        return self.headers

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        return False


@contextlib.contextmanager
def install_mock_transport(mock_api_spec: Optional[Dict[str, Any]]):
    """
    Context manager installing scoped in-process interceptors for requests,
    httpx (sync & async), and urllib.request targeting http://mockapi.local/*.
    """
    mock_app = build_mock_app(mock_api_spec)

    orig_requests_request = requests.Session.request
    orig_httpx_sync_transport = httpx.Client._transport_for_url
    orig_httpx_async_transport = httpx.AsyncClient._transport_for_url
    orig_urllib_urlopen = urllib.request.urlopen

    with TestClient(mock_app, raise_server_exceptions=False) as test_client:
        sync_transport = SyncASGITransport(test_client)
        async_transport = httpx.ASGITransport(app=mock_app)
        blocked_async = _BlockedAsyncTransport()

        def mocked_requests_request(self, method, url, *args, **kwargs):
            parsed = urllib.parse.urlparse(str(url))
            if (parsed.hostname or "").lower() != "mockapi.local":
                raise requests.exceptions.ConnectionError(
                    f"Offline Sandbox Error: External host '{parsed.hostname}' is blocked. Use http://mockapi.local."
                )

            query_pairs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
            extra_params = kwargs.get("params")
            if extra_params:
                if isinstance(extra_params, dict):
                    for k, v in extra_params.items():
                        if v is None:
                            continue
                        if isinstance(v, (list, tuple)):
                            for item in v:
                                query_pairs.append((str(k), str(item)))
                        else:
                            query_pairs.append((str(k), str(v)))
                elif isinstance(extra_params, (list, tuple)):
                    for k, v in extra_params:
                        if v is not None:
                            query_pairs.append((str(k), str(v)))
                elif isinstance(extra_params, str):
                    query_pairs.extend(urllib.parse.parse_qsl(extra_params, keep_blank_values=True))

            target = parsed.path or "/"
            if query_pairs:
                target = f"{target}?{urllib.parse.urlencode(query_pairs, doseq=True)}"

            req_headers = dict(self.headers or {})
            if kwargs.get("headers"):
                req_headers.update(kwargs["headers"])
            req_headers.pop("Host", None)
            req_headers.pop("host", None)

            tc_kwargs: Dict[str, Any] = {
                "method": str(method).upper(),
                "url": target,
                "headers": req_headers,
            }
            if kwargs.get("json") is not None:
                tc_kwargs["json"] = kwargs["json"]
            elif kwargs.get("data") is not None:
                tc_kwargs["data"] = kwargs["data"]

            tc_resp = test_client.request(**tc_kwargs)

            r = requests.Response()
            r.status_code = tc_resp.status_code
            r.reason = tc_resp.reason_phrase
            r._content = tc_resp.content
            r.encoding = "utf-8"
            r.url = str(tc_resp.url)
            r.headers = requests.structures.CaseInsensitiveDict(tc_resp.headers)
            prep = requests.PreparedRequest()
            prep.prepare(
                method=tc_kwargs["method"],
                url=str(url),
                headers=req_headers,
                params=kwargs.get("params"),
            )
            r.request = prep
            return r

        def mocked_httpx_sync_transport(self, url):
            if self is test_client:
                return orig_httpx_sync_transport(self, url)
            return sync_transport

        def mocked_httpx_async_transport(self, url):
            if (url.host or "").lower() == "mockapi.local":
                return async_transport
            return blocked_async

        def mocked_urlopen(url_or_req, data=None, timeout=None, **kwargs):
            if isinstance(url_or_req, urllib.request.Request):
                full_url = url_or_req.full_url
                method = url_or_req.get_method()
                headers = dict(url_or_req.header_items())
                body = url_or_req.data if url_or_req.data is not None else data
            else:
                full_url = str(url_or_req)
                method = "POST" if data is not None else "GET"
                headers = {}
                body = data

            parsed = urllib.parse.urlparse(full_url)
            if (parsed.hostname or "").lower() != "mockapi.local":
                raise urllib.error.URLError(
                    f"Offline Sandbox Error: External host '{parsed.hostname}' is blocked. Use http://mockapi.local."
                )

            target = parsed.path or "/"
            if parsed.query:
                target = f"{target}?{parsed.query}"

            tc_resp = test_client.request(
                method=method,
                url=target,
                headers=headers,
                content=body,
            )
            if tc_resp.status_code >= 400:
                msg = Message()
                for k, v in tc_resp.headers.items():
                    msg[k] = v
                raise urllib.error.HTTPError(
                    full_url,
                    tc_resp.status_code,
                    tc_resp.reason_phrase,
                    msg,
                    io.BytesIO(tc_resp.content),
                )
            return _UrllibMockResponse(
                url=full_url,
                status=tc_resp.status_code,
                headers=dict(tc_resp.headers),
                body=tc_resp.content,
            )

        requests.Session.request = mocked_requests_request
        httpx.Client._transport_for_url = mocked_httpx_sync_transport
        httpx.AsyncClient._transport_for_url = mocked_httpx_async_transport
        urllib.request.urlopen = mocked_urlopen
        try:
            yield test_client
        finally:
            requests.Session.request = orig_requests_request
            httpx.Client._transport_for_url = orig_httpx_sync_transport
            httpx.AsyncClient._transport_for_url = orig_httpx_async_transport
            urllib.request.urlopen = orig_urllib_urlopen
