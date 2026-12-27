"""4-tier in-place mutation validator with CPython parameter rebinding detection."""

import ast
import copy
from typing import Any, Dict

from dsa_codecs import GraphNodeCodec, ListNodeCodec, TreeNodeCodec


class MemoryRebindingViolation(Exception):
    """Raised when user code rebinds parameter variable names instead of mutating in-place."""


def list_node_deep_equals(l1: Any, l2: Any) -> bool:
    """Cycle-safe structural deep equality comparison for ListNode instances."""
    if l1 is None or l2 is None:
        return l1 is l2
    visited1: Dict[int, int] = {}
    visited2: Dict[int, int] = {}
    curr1, curr2 = l1, l2
    idx = 0
    while curr1 and curr2:
        if curr1.val != curr2.val:
            return False
        id1, id2 = id(curr1), id(curr2)
        c1, c2 = visited1.get(id1), visited2.get(id2)
        if c1 != c2:
            return False
        if c1 is not None:
            return True
        visited1[id1] = idx
        visited2[id2] = idx
        curr1 = curr1.next
        curr2 = curr2.next
        idx += 1
    return curr1 is None and curr2 is None


def deep_equals(a: Any, b: Any) -> bool:
    """Polymorphic deep equality helper supporting custom data structures and primitives."""
    if a is None or b is None:
        return a is b
    cls_a = getattr(getattr(a, "__class__", None), "__name__", "")
    cls_b = getattr(getattr(b, "__class__", None), "__name__", "")
    if cls_a == "ListNode" and cls_b == "ListNode":
        return list_node_deep_equals(a, b)
    if cls_a == "TreeNode" and cls_b == "TreeNode":
        return TreeNodeCodec.serialize(a) == TreeNodeCodec.serialize(b)
    if cls_a == "GraphNode" and cls_b == "GraphNode":
        return GraphNodeCodec.serialize(a) == GraphNodeCodec.serialize(b)
    return a == b


def _format_for_error(val: Any) -> Any:
    cls_name = getattr(getattr(val, "__class__", None), "__name__", "")
    if cls_name == "ListNode":
        return ListNodeCodec.serialize(val)[0]
    if cls_name == "TreeNode":
        return TreeNodeCodec.serialize(val)
    if cls_name == "GraphNode":
        return GraphNodeCodec.serialize(val)
    return val


def _func_param_names(func_node: ast.AST) -> set:
    args = getattr(func_node, "args", None)
    if args is None:
        return set()
    names = {a.arg for a in getattr(args, "posonlyargs", [])}
    names.update(a.arg for a in getattr(args, "args", []))
    names.update(a.arg for a in getattr(args, "kwonlyargs", []))
    if getattr(args, "vararg", None) is not None:
        names.add(args.vararg.arg)
    if getattr(args, "kwarg", None) is not None:
        names.add(args.kwarg.arg)
    return names


def _target_contains_name(target: ast.AST, param_name: str) -> bool:
    if isinstance(target, ast.Name):
        return target.id == param_name
    if isinstance(target, (ast.Tuple, ast.List)):
        return any(_target_contains_name(elt, param_name) for elt in target.elts)
    if isinstance(target, ast.Starred):
        return _target_contains_name(target.value, param_name)
    return False


def _scope_has_nonlocal(nodes: Any, param_name: str) -> bool:
    stack = list(nodes)
    while stack:
        node = stack.pop()
        if isinstance(node, ast.Nonlocal) and param_name in node.names:
            return True
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if param_name not in _func_param_names(node) and _scope_has_nonlocal(node.body, param_name):
                return True
            continue
        if isinstance(node, ast.ClassDef):
            continue
        stack.extend(ast.iter_child_nodes(node))
    return False


def _scope_rebinds_param(nodes: Any, param_name: str) -> bool:
    stack = list(nodes)
    while stack:
        node = stack.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if param_name not in _func_param_names(node) and _scope_has_nonlocal(node.body, param_name):
                if _scope_rebinds_param(node.body, param_name):
                    return True
            continue
        if isinstance(node, ast.ClassDef):
            if _scope_has_nonlocal(node.body, param_name):
                if _scope_rebinds_param(node.body, param_name):
                    return True
            continue
        if isinstance(node, ast.Assign):
            if any(_target_contains_name(t, param_name) for t in node.targets):
                return True
        elif isinstance(node, (ast.AnnAssign, ast.AugAssign, ast.NamedExpr)):
            if _target_contains_name(node.target, param_name):
                return True
        stack.extend(ast.iter_child_nodes(node))
    return False


def inspect_ast_for_parameter_rebinding(code_str: str, param_name: str) -> bool:
    """
    Parses candidate AST to detect direct assignment to the target parameter identifier
    in the target function's own scope (ignoring shadowed locals in nested functions/classes
    unless they explicitly bind via `nonlocal <param_name>`).
    Flags: `nums = ...`, `head = ...`
    Allows: `nums[:] = ...`, `nums[0] = ...`, `head.next = ...`
    """
    try:
        tree = ast.parse(code_str)
        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                if param_name in _func_param_names(node):
                    if _scope_rebinds_param(node.body, param_name):
                        return True
            elif isinstance(node, ast.ClassDef):
                for item in node.body:
                    if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        if param_name in _func_param_names(item):
                            if _scope_rebinds_param(item.body, param_name):
                                return True
            else:
                if _scope_rebinds_param([node], param_name):
                    return True
    except Exception:
        pass
    return False


class InPlaceMutationValidator:
    """
    Hardened 4-Tier In-Place Mutation Verification:
    1. AST Static Inspection: Verifies candidate did not assign to parameter identifier.
    2. Deep Pre-State Snapshot: Compares post-execution state against pre_state.
    3. Return Value Contract: Validates expected return (None or return value).
    4. Polymorphic Deep State Inspection: Structural equality check.
    """

    @staticmethod
    def validate(
        user_func,
        mutable_arg,
        expected_state,
        *extra_args,
        expected_return=None,
        user_code: str = "",
        param_name: str = "nums",
    ) -> dict:
        if user_code and param_name:
            if inspect_ast_for_parameter_rebinding(user_code, param_name):
                return {
                    "passed": False,
                    "error": (
                        f"MemoryRebindingViolation: Detected local variable reassignment to parameter '{param_name}'. "
                        f"In-place algorithms must mutate the existing buffer directly (e.g. {param_name}[:] = ... or {param_name}.next = ...) "
                        f"rather than rebinding the variable name in local scope."
                    ),
                }

        pre_state = copy.deepcopy(mutable_arg)

        try:
            actual_return = user_func(mutable_arg, *extra_args)
        except BaseException as exc:
            return {
                "passed": False,
                "error": f"Runtime Exception during in-place execution: {type(exc).__name__}: {exc}",
            }

        if expected_return is None and actual_return is not None:
            return {
                "passed": False,
                "error": (
                    "Return Contract Violation: Expected in-place function to return None, "
                    f"but got {actual_return!r}."
                ),
            }

        if expected_return is None and actual_return is None:
            if deep_equals(mutable_arg, pre_state) and not deep_equals(expected_state, pre_state):
                return {
                    "passed": False,
                    "error": (
                        "MemoryRebindingViolation: The input object was completely unchanged after execution. "
                        "In CPython, assigning to a local variable does not alter the caller's memory structure. "
                        f"Ensure in-place slice mutation ({param_name}[:] = ...) or pointer reassignment ({param_name}.next = ...)."
                    ),
                }

        if expected_return is not None:
            bool_mismatch = (isinstance(expected_return, bool) or isinstance(actual_return, bool)) and (
                type(expected_return) is not type(actual_return)
            )
            if bool_mismatch or actual_return != expected_return:
                return {
                    "passed": False,
                    "error": f"Return Contract Violation: Expected function to return {expected_return}, but got {actual_return}.",
                }

        if not deep_equals(mutable_arg, expected_state):
            return {
                "passed": False,
                "error": (
                    "Mutated State Discrepancy:\n"
                    f"  Expected: {_format_for_error(expected_state)}\n"
                    f"  Obtained: {_format_for_error(mutable_arg)}"
                ),
            }

        return {"passed": True, "error": None}
