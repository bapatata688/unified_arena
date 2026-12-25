"""Vectorized Pandas 3 / PyArrow validator, AST loop linter, and DataFrame diff engine."""

import ast
import datetime as dt
import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd


def deserialize_pandas_arg(value: Any) -> Any:
    """Deserializes __type__: DataFrame / Series payloads into fresh Pandas objects."""
    if not isinstance(value, dict) or "__type__" not in value:
        return value

    kind = value["__type__"]
    if kind == "DataFrame":
        columns = value.get("columns", [])
        rows = value.get("rows", [])
        dtypes = value.get("dtypes", {}) or {}

        if not rows:
            df = pd.DataFrame(columns=columns)
        else:
            df = pd.DataFrame(rows, columns=columns)

        for col, dtype_str in dtypes.items():
            if col not in df.columns:
                continue
            dt_lower = str(dtype_str).lower()
            if dt_lower.startswith("datetime"):
                df[col] = pd.to_datetime(df[col])
            elif dtype_str == "Int64":
                df[col] = pd.array(df[col], dtype="Int64")
            elif dtype_str == "Float64":
                df[col] = pd.array(df[col], dtype="Float64")
            elif dt_lower in ("string", "str"):
                # Keep nullable strings clean across Pandas 3 StringDtype / object
                df[col] = df[col].astype("string" if dt_lower == "string" else object)
                if dt_lower == "str":
                    # Restore None where pd.isna
                    df[col] = df[col].where(df[col].notna(), None)
            elif dt_lower in ("boolean",):
                df[col] = pd.array(df[col], dtype="boolean")
            elif dt_lower == "category":
                df[col] = df[col].astype("category")
            else:
                try:
                    df[col] = df[col].astype(dtype_str)
                except Exception:
                    pass
        return df.copy(deep=True)

    if kind == "Series":
        data = value.get("data", [])
        name = value.get("name")
        dtype_str = value.get("dtype")
        s = pd.Series(data, name=name)
        if dtype_str:
            try:
                if str(dtype_str).lower().startswith("datetime"):
                    s = pd.to_datetime(s)
                else:
                    s = s.astype(dtype_str)
            except Exception:
                pass
        return s.copy(deep=True)

    return value


def _contains_row_indexing_or_iter(node: ast.AST) -> Optional[str]:
    """Inspects an AST subtree for row-iteration methods or .iloc/.loc/.at/.iat indexing."""
    for child in ast.walk(node):
        if isinstance(child, ast.Attribute) and child.attr in ("iterrows", "itertuples", "iteritems"):
            return f"Forbidden row iteration method '.{child.attr}()' detected."
        if isinstance(child, ast.Subscript):
            val = child.value
            if isinstance(val, ast.Attribute) and val.attr in ("iloc", "loc", "at", "iat"):
                return f"Row-by-row DataFrame indexing '.{val.attr}[...]' inside loop/comprehension is forbidden."
    return None


def _is_row_loop_iter(iter_node: ast.AST) -> Optional[str]:
    """Detects `for i in range(len(df))`, `for idx in df.index`, `for r in df.to_dict('records')`, `zip(df[...])`."""
    if isinstance(iter_node, ast.Call):
        func = iter_node.func
        if isinstance(func, ast.Name) and func.id == "range":
            for arg in iter_node.args:
                for sub in ast.walk(arg):
                    if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) and sub.func.id == "len":
                        return "Forbidden 'for i in range(len(...))' row loop detected. Use vectorized operations."
        if isinstance(func, ast.Name) and func.id == "zip":
            for arg in iter_node.args:
                if isinstance(arg, ast.Subscript):
                    return "Forbidden row-wise 'zip(df[col], ...)' iteration detected. Use vectorized column operations."
        if isinstance(func, ast.Attribute):
            if func.attr in ("iterrows", "itertuples", "iteritems"):
                return f"Forbidden row iteration '.{func.attr}()' detected."
            if func.attr == "to_dict":
                return "Forbidden '.to_dict(...)' row-iteration pattern detected."
    if isinstance(iter_node, ast.Attribute) and iter_node.attr == "index":
        return "Forbidden iteration over '.index' detected. Use vectorized operations."
    return None


def _is_row_axis_apply_call(call_node: ast.Call) -> bool:
    for kw in call_node.keywords:
        if kw.arg == "axis" and isinstance(kw.value, ast.Constant):
            if kw.value.value in (1, "columns"):
                return True
    if len(call_node.args) >= 2 and isinstance(call_node.args[1], ast.Constant):
        if call_node.args[1].value in (1, "columns"):
            return True
    return False


def check_pandas_ast_antipatterns(user_code: str) -> Optional[str]:
    """
    Parses user_code AST and returns a diagnostic error string if row-iteration
    anti-patterns are present; returns None when code passes vectorized lint.
    Allows column-name loops like `for col in ['a', 'b']: df[col] = df[col].fillna(0)`.
    """
    try:
        tree = ast.parse(user_code)
    except SyntaxError:
        return None  # Let normal compile/exec report the SyntaxError cleanly

    parent_map: Dict[int, ast.AST] = {}
    for parent in ast.walk(tree):
        for child in ast.iter_child_nodes(parent):
            parent_map[id(child)] = parent

    for node in ast.walk(tree):
        # 1. Any attribute access (inline OR aliased) to row-iteration methods
        if isinstance(node, ast.Attribute) and node.attr in ("iterrows", "itertuples", "iteritems"):
            return (
                f"Vectorization Guardrail: Forbidden '.{node.attr}' row iteration detected. "
                "Replace with vectorized Pandas/NumPy operations."
            )

        # 2. getattr(df, "iterrows" | "itertuples" | "iteritems" | "apply") bypasses
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "getattr"
            and len(node.args) >= 2
            and isinstance(node.args[1], ast.Constant)
            and isinstance(node.args[1].value, str)
        ):
            attr_name = node.args[1].value
            if attr_name in ("iterrows", "itertuples", "iteritems"):
                return (
                    f"Vectorization Guardrail: Forbidden dynamic getattr(..., '{attr_name}') "
                    "row iteration detected. Replace with vectorized Pandas/NumPy operations."
                )
            if attr_name == "apply":
                parent = parent_map.get(id(node))
                if not (
                    isinstance(parent, ast.Call)
                    and parent.func is node
                    and not _is_row_axis_apply_call(parent)
                ):
                    return (
                        "Vectorization Guardrail: Forbidden dynamic getattr(..., 'apply') "
                        "row-wise callback detected. Use vectorized operations instead."
                    )

        # 3. Direct calls: .apply(..., axis=1) or positional .apply(fn, 1)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            if node.func.attr == "apply" and _is_row_axis_apply_call(node):
                return (
                    "Vectorization Guardrail: Forbidden '.apply(..., axis=1)' row-wise Python callback detected. "
                    "Use vectorized column arithmetic, np.where/np.select, or groupby transforms."
                )

        # 4. For loops: disallow range(len(...)), .index, .to_dict('records'), zip(df[...]), or body .iloc/.loc/.at/.iat
        if isinstance(node, ast.For):
            iter_err = _is_row_loop_iter(node.iter)
            if iter_err:
                return f"Vectorization Guardrail: {iter_err}"
            for stmt in node.body:
                body_err = _contains_row_indexing_or_iter(stmt)
                if body_err:
                    return f"Vectorization Guardrail: {body_err}"

        # 3. While loops with row indexing
        if isinstance(node, ast.While):
            for stmt in node.body:
                body_err = _contains_row_indexing_or_iter(stmt)
                if body_err:
                    return f"Vectorization Guardrail: {body_err}"

        # 4. Comprehensions with row indexing or iterators
        if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            for gen in node.generators:
                iter_err = _is_row_loop_iter(gen.iter)
                if iter_err:
                    return f"Vectorization Guardrail: {iter_err}"
            comp_err = _contains_row_indexing_or_iter(node)
            if comp_err:
                return f"Vectorization Guardrail: {comp_err}"

    return None


def normalize_scalar(val: Any) -> Any:
    """Normalizes Pandas/NumPy/Python scalars into deterministic JSON-safe values."""
    if val is None:
        return None
    try:
        if pd.isna(val):
            return None
    except (TypeError, ValueError):
        pass

    if isinstance(val, (bool, np.bool_)):
        return bool(val)

    if isinstance(val, (pd.Timestamp, dt.datetime)):
        if val.hour == 0 and val.minute == 0 and val.second == 0 and val.microsecond == 0:
            return val.strftime("%Y-%m-%d")
        return val.strftime("%Y-%m-%d %H:%M:%S")

    if isinstance(val, dt.date):
        return val.strftime("%Y-%m-%d")

    if isinstance(val, (int, np.integer)):
        return int(val)

    if isinstance(val, (float, np.floating)):
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        if f.is_integer():
            return int(f)
        return round(f, 6)

    if isinstance(val, (list, tuple)):
        return [normalize_scalar(x) for x in val]

    if isinstance(val, dict):
        return {str(k): normalize_scalar(v) for k, v in val.items()}

    if isinstance(val, str):
        return val

    return str(val)


def _cells_equal(a: Any, b: Any, tol: float = 1e-4) -> bool:
    if a is None and b is None:
        return True
    if a is None or b is None:
        return False
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(float(a) - float(b)) <= tol
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_cells_equal(x, y, tol) for x, y in zip(a, b))
    return a == b


def _rows_equal(row_a: List[Any], row_b: List[Any]) -> bool:
    if len(row_a) != len(row_b):
        return False
    return all(_cells_equal(a, b) for a, b in zip(row_a, row_b))


def _row_sort_key(row: List[Any]) -> Tuple:
    parts = []
    for cell in row:
        if cell is None:
            parts.append((0, ""))
        elif isinstance(cell, bool):
            parts.append((1, int(cell)))
        elif isinstance(cell, (int, float)):
            parts.append((2, round(float(cell), 4)))
        else:
            parts.append((3, str(cell)))
    return tuple(parts)


def serialize_dataframe_preview(df: pd.DataFrame, max_rows: int = 50) -> Dict[str, Any]:
    cols = [str(c) for c in df.columns]
    rows = []
    for raw_row in df.head(max_rows).itertuples(index=False, name=None):
        rows.append([normalize_scalar(c) for c in raw_row])
    return {
        "__type__": "DataFrame",
        "columns": cols,
        "rows": rows,
        "totalRows": int(len(df)),
    }


def _normalize_expected_df(expected: Any) -> Tuple[List[str], List[List[Any]]]:
    if isinstance(expected, dict) and expected.get("__type__") == "DataFrame":
        cols = [str(c) for c in expected.get("columns", [])]
        rows = [[normalize_scalar(c) for c in r] for r in expected.get("rows", [])]
        return cols, rows
    if isinstance(expected, pd.DataFrame):
        cols = [str(c) for c in expected.columns]
        rows = [
            [normalize_scalar(c) for c in r]
            for r in expected.itertuples(index=False, name=None)
        ]
        return cols, rows
    raise TypeError("Expected value is not a DataFrame specification.")


def validate_pandas_output(
    expected: Any,
    actual: Any,
    order_matters: bool = True,
    check_index: bool = False,
) -> Dict[str, Any]:
    """Compares actual Python/Pandas return value against expected specification."""
    if isinstance(expected, dict) and expected.get("__type__") == "DataFrame":
        if not isinstance(actual, pd.DataFrame):
            return {
                "passed": False,
                "error": f"Type Mismatch: Expected pandas.DataFrame, but obtained '{type(actual).__name__}'.",
                "actualSerialized": normalize_scalar(actual),
                "diff": None,
            }

        actual_df = actual.copy()
        if not check_index:
            actual_df = actual_df.reset_index(drop=True)

        actual_cols = [str(c) for c in actual_df.columns]
        expected_cols, expected_rows = _normalize_expected_df(expected)

        column_mismatch = False
        column_order_mismatch = False
        if actual_cols != expected_cols:
            if len(actual_cols) == len(expected_cols) and sorted(actual_cols) == sorted(expected_cols):
                column_order_mismatch = True
            else:
                column_mismatch = True

        actual_rows = [
            [normalize_scalar(c) for c in r]
            for r in actual_df.itertuples(index=False, name=None)
        ]

        row_count_mismatch = len(actual_rows) != len(expected_rows)
        sample_mismatches = []

        if not column_mismatch and not column_order_mismatch:
            cmp_actual = list(actual_rows)
            cmp_expected = list(expected_rows)
            if not order_matters:
                cmp_actual.sort(key=_row_sort_key)
                cmp_expected.sort(key=_row_sort_key)

            max_len = max(len(cmp_actual), len(cmp_expected))
            for idx in range(max_len):
                a_row = cmp_actual[idx] if idx < len(cmp_actual) else None
                e_row = cmp_expected[idx] if idx < len(cmp_expected) else None
                if a_row is None or e_row is None or not _rows_equal(a_row, e_row):
                    if len(sample_mismatches) < 5:
                        sample_mismatches.append(
                            {
                                "index": idx,
                                "expected": dict(zip(expected_cols, e_row)) if e_row is not None else None,
                                "actual": dict(zip(actual_cols, a_row)) if a_row is not None else None,
                            }
                        )

        passed = (
            not column_mismatch
            and not column_order_mismatch
            and not row_count_mismatch
            and len(sample_mismatches) == 0
        )

        diff = None
        error_msg = None
        if not passed:
            diff = {
                "columnMismatch": column_mismatch,
                "columnOrderMismatch": column_order_mismatch,
                "rowCountMismatch": row_count_mismatch,
                "actualColumns": actual_cols,
                "expectedColumns": expected_cols,
                "actualRowCount": len(actual_rows),
                "expectedRowCount": len(expected_rows),
                "sampleMismatches": sample_mismatches,
            }
            if column_mismatch:
                error_msg = f"Column Mismatch: Expected {expected_cols}, obtained {actual_cols}."
            elif column_order_mismatch:
                error_msg = f"Column Order Mismatch: Expected {expected_cols}, obtained {actual_cols}."
            elif row_count_mismatch:
                error_msg = f"Row Count Mismatch: Expected {len(expected_rows)} rows, obtained {len(actual_rows)}."
            else:
                first = sample_mismatches[0]
                error_msg = (
                    f"Row Discrepancy at index [{first['index']}]:\n"
                    f"  Expected: {first['expected']}\n"
                    f"  Obtained: {first['actual']}"
                )

        return {
            "passed": passed,
            "error": error_msg,
            "actualSerialized": serialize_dataframe_preview(actual_df),
            "diff": diff,
        }

    if isinstance(expected, dict) and expected.get("__type__") == "Series":
        if not isinstance(actual, pd.Series):
            return {
                "passed": False,
                "error": f"Type Mismatch: Expected pandas.Series, but obtained '{type(actual).__name__}'.",
                "actualSerialized": normalize_scalar(actual),
                "diff": None,
            }
        actual_vals = [normalize_scalar(v) for v in actual.tolist()]
        expected_vals = [normalize_scalar(v) for v in expected.get("data", [])]
        if not order_matters:
            passed = len(actual_vals) == len(expected_vals) and _rows_equal(
                sorted(actual_vals, key=lambda x: (x is None, str(x))),
                sorted(expected_vals, key=lambda x: (x is None, str(x))),
            )
        else:
            passed = _rows_equal(actual_vals, expected_vals)
        return {
            "passed": passed,
            "error": None if passed else f"Series Mismatch: Expected {expected_vals}, obtained {actual_vals}.",
            "actualSerialized": {"__type__": "Series", "name": actual.name, "data": actual_vals},
            "diff": None,
        }

    # Scalar / dict / list return values
    norm_actual = normalize_scalar(actual)
    norm_expected = normalize_scalar(expected)
    passed = _cells_equal(norm_actual, norm_expected)
    return {
        "passed": passed,
        "error": None if passed else f"Value Mismatch: Expected {norm_expected}, obtained {norm_actual}.",
        "actualSerialized": norm_actual,
        "diff": None,
    }
