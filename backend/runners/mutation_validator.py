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


def inspect_ast_for_parameter_rebinding(code_str: str, param_name: str) -> bool:
    """
    Parses candidate AST to detect direct assignment to the target parameter identifier.
    Flags: `nums = ...`, `head = ...`
    Allows: `nums[:] = ...`, `nums[0] = ...`, `head.next = ...`
    """
    try:
        tree = ast.parse(code_str)
        for node in ast.walk(tree):
            if isinstance(node, (ast.Assign, ast.AnnAssign)):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                for target in targets:
                    if isinstance(target, ast.Name) and target.id == param_name:
                        return True
            elif isinstance(node, ast.AugAssign):
                if isinstance(node.target, ast.Name) and node.target.id == param_name:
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

        if expected_return is not None and actual_return != expected_return:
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
