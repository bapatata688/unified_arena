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


def _contains_row_indexing_or_iter(
    node: ast.AST,
    *,
    in_while: bool = False,
    row_buffer_vars: Optional[set] = None,
) -> Optional[str]:
    """Inspects an AST subtree for row-iteration methods or .iloc/.loc/.at/.iat/.values indexing."""
    buf_vars = row_buffer_vars or set()
    for child in ast.walk(node):
        if isinstance(child, ast.Attribute) and child.attr in ("iterrows", "itertuples", "iteritems"):
            return f"Forbidden row iteration method '.{child.attr}()' detected."
        if in_while:
            if isinstance(child, ast.Attribute) and child.attr == "values":
                return "Forbidden row-by-row '.values' access inside while loop detected."
            if (
                isinstance(child, ast.Call)
                and isinstance(child.func, ast.Attribute)
                and child.func.attr in ("to_numpy", "tolist", "to_dict")
            ):
                return f"Forbidden row-by-row '.{child.func.attr}()' access inside while loop detected."
        if isinstance(child, ast.Subscript):
            val = child.value
            if isinstance(val, ast.Attribute) and val.attr in ("iloc", "loc", "at", "iat"):
                return f"Row-by-row DataFrame indexing '.{val.attr}[...]' inside loop/comprehension is forbidden."
            if isinstance(val, ast.Attribute) and val.attr == "values":
                return "Row-by-row '.values[...]' indexing inside loop/comprehension is forbidden."
            if (
                isinstance(val, ast.Call)
                and isinstance(val.func, ast.Attribute)
                and val.func.attr in ("to_numpy", "tolist", "to_dict")
            ):
                return f"Row-by-row '.{val.func.attr}()[...]' indexing inside loop/comprehension is forbidden."
            if isinstance(val, ast.Name) and val.id in buf_vars:
                return f"Row-by-row indexing '{val.id}[...]' on extracted array/list inside loop/comprehension is forbidden."
    return None


def _is_row_loop_iter(
    iter_node: ast.AST,
    *,
    row_buffer_vars: Optional[set] = None,
    len_vars: Optional[set] = None,
) -> Optional[str]:
    """Detects row-based iteration over DataFrames/Series/arrays."""
    buf_vars = row_buffer_vars or set()
    l_vars = len_vars or set()

    if isinstance(iter_node, ast.Name) and iter_node.id in buf_vars:
        return f"Forbidden iteration over extracted row/column buffer '{iter_node.id}' detected. Use vectorized operations."

    if isinstance(iter_node, ast.Subscript):
        if not (isinstance(iter_node.value, ast.Attribute) and iter_node.value.attr == "columns"):
            return "Forbidden row/element loop 'for x in df[col]' detected. Use vectorized operations."

    if isinstance(iter_node, ast.Call):
        func = iter_node.func
        if isinstance(func, ast.Name) and func.id == "range":
            for arg in iter_node.args:
                for sub in ast.walk(arg):
                    if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) and sub.func.id == "len":
                        return "Forbidden 'for i in range(len(...))' row loop detected. Use vectorized operations."
                    if isinstance(sub, ast.Attribute) and sub.attr == "shape":
                        return "Forbidden 'for i in range(...shape...)' row loop detected. Use vectorized operations."
                    if isinstance(sub, ast.Name) and sub.id in l_vars:
                        return f"Forbidden 'for i in range({sub.id})' precomputed length row loop detected. Use vectorized operations."
        if isinstance(func, ast.Name) and func.id == "zip":
            for arg in iter_node.args:
                if isinstance(arg, ast.Subscript):
                    return "Forbidden row-wise 'zip(df[col], ...)' iteration detected. Use vectorized column operations."
                if isinstance(arg, ast.Name) and arg.id in buf_vars:
                    return f"Forbidden row-wise 'zip({arg.id}, ...)' iteration detected. Use vectorized operations."
        if isinstance(func, ast.Attribute):
            if func.attr in ("iterrows", "itertuples", "iteritems"):
                return f"Forbidden row iteration '.{func.attr}()' detected."
            if func.attr in ("to_dict", "to_numpy", "tolist"):
                return f"Forbidden '.{func.attr}(...)' row-iteration pattern detected."
        # Also catch wrappers like enumerate(arr), list(df.iterrows()), etc.
        for arg in iter_node.args:
            for sub in ast.walk(arg):
                if isinstance(sub, ast.Name) and sub.id in buf_vars:
                    return f"Forbidden iteration over extracted buffer '{sub.id}' detected. Use vectorized operations."
                if isinstance(sub, ast.Attribute) and sub.attr in ("iterrows", "itertuples", "iteritems", "values"):
                    return f"Forbidden row iteration over '.{sub.attr}' detected. Use vectorized operations."
                if (
                    isinstance(sub, ast.Call)
                    and isinstance(sub.func, ast.Attribute)
                    and sub.func.attr in ("to_dict", "to_numpy", "tolist")
                ):
                    return f"Forbidden '.{sub.func.attr}(...)' row-iteration pattern detected."

    if isinstance(iter_node, ast.Attribute) and iter_node.attr in ("index", "values"):
        return f"Forbidden iteration over '.{iter_node.attr}' detected. Use vectorized operations."
    return None


def _is_allowed_axis_expr(expr: ast.AST) -> bool:
    if isinstance(expr, ast.Constant):
        if isinstance(expr.value, bool):
            return False
        return expr.value in (0, "index")
    return False


def _is_row_axis_apply_call(call_node: ast.Call) -> bool:
    for kw in call_node.keywords:
        if kw.arg == "axis":
            if not _is_allowed_axis_expr(kw.value):
                return True
    if len(call_node.args) >= 2:
        if not _is_allowed_axis_expr(call_node.args[1]):
            return True
    return False


def _extract_target_names(target: ast.AST) -> List[str]:
    if isinstance(target, ast.Name):
        return [target.id]
    if isinstance(target, (ast.Tuple, ast.List)):
        names: List[str] = []
        for elt in target.elts:
            names.extend(_extract_target_names(elt))
        return names
    if isinstance(target, ast.Starred):
        return _extract_target_names(target.value)
    return []


def _collect_ast_bindings(tree: ast.AST) -> Dict[str, set]:
    builtins_mods = {"builtins"}
    operator_mods = {"operator"}
    getattr_aliases = {"getattr"}
    vars_aliases = {"vars"}
    attrgetter_aliases = {"attrgetter"}
    methodcaller_aliases = {"methodcaller"}
    getattribute_aliases = {"__getattribute__"}
    row_buffer_vars = set()
    len_vars = set()

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                bound = alias.asname or alias.name.split(".")[0]
                if alias.name == "builtins":
                    builtins_mods.add(bound)
                elif alias.name == "operator":
                    operator_mods.add(bound)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            for alias in node.names:
                bound = alias.asname or alias.name
                if mod == "builtins":
                    if alias.name == "getattr":
                        getattr_aliases.add(bound)
                    elif alias.name == "vars":
                        vars_aliases.add(bound)
                elif mod == "operator":
                    if alias.name == "attrgetter":
                        attrgetter_aliases.add(bound)
                    elif alias.name == "methodcaller":
                        methodcaller_aliases.add(bound)

    assignments: List[Tuple[List[str], ast.AST]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            names: List[str] = []
            for t in node.targets:
                names.extend(_extract_target_names(t))
            if names:
                assignments.append((names, node.value))
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            names = _extract_target_names(node.target)
            if names:
                assignments.append((names, node.value))
        elif isinstance(node, ast.NamedExpr):
            assignments.append(([node.target.id], node.value))

    # Fixed-point propagation for aliases and extracted row/length buffers
    changed = True
    while changed:
        changed = False
        for names, value in assignments:
            is_getattr = (
                (isinstance(value, ast.Name) and value.id in getattr_aliases)
                or (
                    isinstance(value, ast.Attribute)
                    and value.attr == "getattr"
                    and isinstance(value.value, ast.Name)
                    and value.value.id in builtins_mods
                )
            )
            is_vars = (
                (isinstance(value, ast.Name) and value.id in vars_aliases)
                or (
                    isinstance(value, ast.Attribute)
                    and value.attr == "vars"
                    and isinstance(value.value, ast.Name)
                    and value.value.id in builtins_mods
                )
            )
            is_attrgetter = (
                (isinstance(value, ast.Name) and value.id in attrgetter_aliases)
                or (
                    isinstance(value, ast.Attribute)
                    and value.attr == "attrgetter"
                    and isinstance(value.value, ast.Name)
                    and value.value.id in operator_mods
                )
            )
            is_methodcaller = (
                (isinstance(value, ast.Name) and value.id in methodcaller_aliases)
                or (
                    isinstance(value, ast.Attribute)
                    and value.attr == "methodcaller"
                    and isinstance(value.value, ast.Name)
                    and value.value.id in operator_mods
                )
            )
            is_getattribute = (
                (isinstance(value, ast.Name) and value.id in getattribute_aliases)
                or (isinstance(value, ast.Attribute) and value.attr == "__getattribute__")
            )
            is_len = any(
                (isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) and sub.func.id == "len")
                or (isinstance(sub, ast.Attribute) and sub.attr == "shape")
                for sub in ast.walk(value)
            ) or (isinstance(value, ast.Name) and value.id in len_vars)

            has_row_extract = any(
                (isinstance(sub, ast.Attribute) and sub.attr in ("values", "iterrows", "itertuples", "iteritems"))
                or (
                    isinstance(sub, ast.Call)
                    and isinstance(sub.func, ast.Attribute)
                    and sub.func.attr in ("to_numpy", "tolist", "to_dict", "iterrows", "itertuples", "iteritems")
                )
                or (isinstance(sub, ast.Name) and sub.id in row_buffer_vars)
                for sub in ast.walk(value)
            )

            for name in names:
                if is_getattr and name not in getattr_aliases:
                    getattr_aliases.add(name)
                    changed = True
                if is_vars and name not in vars_aliases:
                    vars_aliases.add(name)
                    changed = True
                if is_attrgetter and name not in attrgetter_aliases:
                    attrgetter_aliases.add(name)
                    changed = True
                if is_methodcaller and name not in methodcaller_aliases:
                    methodcaller_aliases.add(name)
                    changed = True
                if is_getattribute and name not in getattribute_aliases:
                    getattribute_aliases.add(name)
                    changed = True
                if is_len and name not in len_vars:
                    len_vars.add(name)
                    changed = True
                if has_row_extract and name not in row_buffer_vars:
                    row_buffer_vars.add(name)
                    changed = True

    return {
        "builtins_mods": builtins_mods,
        "operator_mods": operator_mods,
        "getattr_aliases": getattr_aliases,
        "vars_aliases": vars_aliases,
        "attrgetter_aliases": attrgetter_aliases,
        "methodcaller_aliases": methodcaller_aliases,
        "getattribute_aliases": getattribute_aliases,
        "row_buffer_vars": row_buffer_vars,
        "len_vars": len_vars,
    }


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

    bindings = _collect_ast_bindings(tree)
    getattr_aliases = bindings["getattr_aliases"]
    vars_aliases = bindings["vars_aliases"]
    attrgetter_aliases = bindings["attrgetter_aliases"]
    methodcaller_aliases = bindings["methodcaller_aliases"]
    getattribute_aliases = bindings["getattribute_aliases"]
    row_buffer_vars = bindings["row_buffer_vars"]
    len_vars = bindings["len_vars"]

    dynamic_name_funcs = (
        getattr_aliases
        | vars_aliases
        | attrgetter_aliases
        | methodcaller_aliases
        | getattribute_aliases
    )

    for node in ast.walk(tree):
        # 1. Any attribute access (inline OR aliased) to row-iteration or dunder reflection attributes
        if isinstance(node, ast.Attribute):
            if node.attr in ("iterrows", "itertuples", "iteritems"):
                return (
                    f"Vectorization Guardrail: Forbidden '.{node.attr}' row iteration detected. "
                    "Replace with vectorized Pandas/NumPy operations."
                )
            if node.attr in ("__getattribute__", "__dict__"):
                return (
                    f"Vectorization Guardrail: Forbidden dynamic attribute access '.{node.attr}' detected. "
                    "Use explicit vectorized Pandas/NumPy operations."
                )

        # 2. Dynamic attribute / reflection bypasses (getattr, builtins.getattr, aliases, attrgetter, methodcaller, vars)
        if isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id in dynamic_name_funcs:
                return (
                    f"Vectorization Guardrail: Forbidden dynamic attribute access '{func.id}(...)' detected. "
                    "Use explicit vectorized Pandas/NumPy operations."
                )
            if isinstance(func, ast.Attribute) and func.attr in (
                "getattr",
                "vars",
                "attrgetter",
                "methodcaller",
                "__getattribute__",
            ):
                return (
                    f"Vectorization Guardrail: Forbidden dynamic attribute access '.{func.attr}(...)' detected. "
                    "Use explicit vectorized Pandas/NumPy operations."
                )

        # 3. np.vectorize(...) / vectorize(...)
        if isinstance(node, ast.Call) and (
            (isinstance(node.func, ast.Attribute) and node.func.attr == "vectorize")
            or (isinstance(node.func, ast.Name) and node.func.id == "vectorize")
        ):
            return (
                "Vectorization Guardrail: Forbidden 'np.vectorize(...)' Python loop wrapper detected. "
                "Use true vectorized NumPy/Pandas column operations."
            )

        # 4. map(lambda ..., df[...]) or map over DataFrame/Series subscripts or extracted buffers
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "map":
            if len(node.args) >= 2:
                has_df_subscript = any(
                    isinstance(sub, ast.Subscript)
                    or (isinstance(sub, ast.Attribute) and sub.attr in ("values", "index"))
                    or (isinstance(sub, ast.Name) and sub.id in row_buffer_vars)
                    for arg in node.args[1:]
                    for sub in ast.walk(arg)
                )
                if isinstance(node.args[0], ast.Lambda) or has_df_subscript:
                    return (
                        "Vectorization Guardrail: Forbidden Python 'map(...)' over DataFrame/Series detected. "
                        "Use vectorized Series/NumPy operations."
                    )

        # 5. Direct calls: .apply(...) / .applymap(...) on DataFrame or Series
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            if node.func.attr in ("apply", "applymap"):
                return (
                    f"Vectorization Guardrail: Forbidden '.{node.func.attr}(...)' Python callback detected. "
                    "Use vectorized column arithmetic, np.where/np.select, .str/.dt accessors, or groupby transforms."
                )

        # 6. For loops: disallow row/buffer iterables or body .iloc/.loc/.at/.iat/.values/buffer indexing
        if isinstance(node, ast.For):
            iter_err = _is_row_loop_iter(
                node.iter, row_buffer_vars=row_buffer_vars, len_vars=len_vars
            )
            if iter_err:
                return f"Vectorization Guardrail: {iter_err}"
            for stmt in node.body:
                body_err = _contains_row_indexing_or_iter(stmt, row_buffer_vars=row_buffer_vars)
                if body_err:
                    return f"Vectorization Guardrail: {body_err}"

        # 7. While loops with row indexing or .values/.to_numpy()/.tolist()/buffer indexing
        if isinstance(node, ast.While):
            test_err = _contains_row_indexing_or_iter(
                node.test, in_while=True, row_buffer_vars=row_buffer_vars
            )
            if test_err:
                return f"Vectorization Guardrail: {test_err}"
            for stmt in node.body:
                body_err = _contains_row_indexing_or_iter(
                    stmt, in_while=True, row_buffer_vars=row_buffer_vars
                )
                if body_err:
                    return f"Vectorization Guardrail: {body_err}"

        # 8. Comprehensions with row indexing or iterators
        if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            for gen in node.generators:
                iter_err = _is_row_loop_iter(
                    gen.iter, row_buffer_vars=row_buffer_vars, len_vars=len_vars
                )
                if iter_err:
                    return f"Vectorization Guardrail: {iter_err}"
            comp_err = _contains_row_indexing_or_iter(node, row_buffer_vars=row_buffer_vars)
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
        if math.isnan(f):
            return None
        if math.isinf(f):
            return ("__INF__", 1 if f > 0 else -1)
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
