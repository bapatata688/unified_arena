"""Gate M1 verification battery: codecs, in-place mutation validator, profiler, and channel isolation."""

import io
import json
import os
import sys

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
RUNNER_DIR = os.path.abspath(os.path.join(TESTS_DIR, "..", "..", "runners"))
if RUNNER_DIR not in sys.path:
    sys.path.insert(0, RUNNER_DIR)

from dsa_codecs import GraphNode, GraphNodeCodec, ListNode, ListNodeCodec, TreeNode, TreeNodeCodec
from mutation_validator import InPlaceMutationValidator, list_node_deep_equals
from profiler import profile_execution
import python_runner


def test_list_node_codec():
    assert ListNodeCodec.deserialize([]) is None
    assert ListNodeCodec.serialize(None) == ([], -1)

    head = ListNodeCodec.deserialize([1, 2, 3, 4], pos=-1)
    assert ListNodeCodec.serialize(head) == ([1, 2, 3, 4], -1)

    cyc0 = ListNodeCodec.deserialize([10, 20, 30], pos=0)
    assert ListNodeCodec.serialize(cyc0) == ([10, 20, 30], 0)

    cyc1 = ListNodeCodec.deserialize([3, 2, 0, -4], pos=1)
    assert ListNodeCodec.serialize(cyc1) == ([3, 2, 0, -4], 1)

    n1 = ListNode(1)
    n2 = ListNode(2)
    n3 = ListNode(3)
    n1.next = n2
    n2.next = n3
    try:
        ListNodeCodec.serialize(n1, max_nodes=2)
        assert False, "Expected ValueError when exceeding max_nodes"
    except ValueError:
        pass


def test_tree_node_codec():
    assert TreeNodeCodec.deserialize([]) is None
    assert TreeNodeCodec.deserialize([None]) is None
    assert TreeNodeCodec.serialize(None) == []

    arr = [3, 9, 20, None, None, 15, 7]
    root = TreeNodeCodec.deserialize(arr)
    assert TreeNodeCodec.serialize(root) == arr

    sparse = [1, None, 2, 3]
    assert TreeNodeCodec.serialize(TreeNodeCodec.deserialize(sparse)) == sparse

    with_trailing = [1, 2, None, None, None]
    assert TreeNodeCodec.serialize(TreeNodeCodec.deserialize(with_trailing)) == [1, 2]


def test_graph_node_codec():
    assert GraphNodeCodec.deserialize([]) is None
    assert GraphNodeCodec.serialize(None) == []

    adj = [[2, 4], [1, 3], [2, 4], [1, 3]]
    root = GraphNodeCodec.deserialize(adj)
    assert GraphNodeCodec.serialize(root) == adj

    forest_adj = [[2], [1], [4], [3]]
    forest = GraphNodeCodec.deserialize_forest(forest_adj)
    assert GraphNodeCodec.serialize(forest) == forest_adj


def test_in_place_mutation_validator():
    def valid_reverse(nums):
        nums[:] = nums[::-1]

    res = InPlaceMutationValidator.validate(
        valid_reverse,
        [1, 2, 3],
        [3, 2, 1],
        user_code="def valid_reverse(nums):\n    nums[:] = nums[::-1]",
        param_name="nums",
    )
    assert res["passed"] is True, res

    def rebind_list(nums):
        nums = nums[::-1]

    res_ast = InPlaceMutationValidator.validate(
        rebind_list,
        [1, 2, 3],
        [3, 2, 1],
        user_code="def rebind_list(nums):\n    nums = nums[::-1]",
        param_name="nums",
    )
    assert res_ast["passed"] is False
    assert "MemoryRebindingViolation" in res_ast["error"]

    def noop_fn(arr):
        _ = arr[::-1]

    res_snap = InPlaceMutationValidator.validate(
        noop_fn,
        [1, 2, 3],
        [3, 2, 1],
        user_code="",
        param_name="nums",
    )
    assert res_snap["passed"] is False
    assert "MemoryRebindingViolation" in res_snap["error"]

    c1 = ListNodeCodec.deserialize([1, 2, 3], pos=1)
    c2 = ListNodeCodec.deserialize([1, 2, 3], pos=1)
    c3 = ListNodeCodec.deserialize([1, 2, 3], pos=0)
    assert list_node_deep_equals(c1, c2) is True
    assert list_node_deep_equals(c1, c3) is False


def test_profiler_windows_stdlib():
    def allocate_list():
        data = [i * i for i in range(10000)]
        return sum(data)

    prof = profile_execution(allocate_list, memory_limit_mb=64)
    assert prof["status"] == "SUCCESS", prof
    assert prof["peakMemoryBytes"] > 0
    assert prof["executionTimeMs"] >= 0.0

    def call_sys_exit():
        sys.exit(0)

    prof_exit = profile_execution(call_sys_exit, memory_limit_mb=64)
    assert prof_exit["status"] == "RUNTIME_ERROR"
    assert isinstance(prof_exit["exception"], SystemExit)

    def memory_bomb():
        return [0] * (2 * 1024 * 1024)

    prof_mem = profile_execution(memory_bomb, memory_limit_mb=1)
    assert prof_mem["status"] == "MEMORY_LIMIT_EXCEEDED", prof_mem


def test_runner_channel_isolation():
    nonce = "deadbeef0123456789abcdef01234567"
    fake_begin = f"---JSON_REPORT_BEGIN_{nonce}---"
    user_code = f"""
import sys
class Solution:
    def twoSum(self, nums: list[int], target: int) -> list[int]:
        print("debug: checking", nums)
        sys.__stdout__.write("direct_stdout_attempt\\n")
        print("{fake_begin}")
        seen = {{}}
        for i, n in enumerate(nums):
            diff = target - n
            if diff in seen:
                return [seen[diff], i]
            seen[n] = i
        return []
"""
    payload = {
        "runNonce": nonce,
        "problemId": "two-sum",
        "functionName": "twoSum",
        "userCode": user_code,
        "codec": "primitive",
        "isInPlace": False,
        "memoryLimitMb": 64,
        "testCases": [
            {"id": 1, "input": {"nums": [2, 7, 11, 15], "target": 9}, "expected": [0, 1]}
        ],
    }

    orig_stdout = sys.stdout
    orig_dunder_stdout = sys.__stdout__
    sink = io.StringIO()
    sys.stdout = sys.__stdout__ = sink
    try:
        report = python_runner.run_payload(payload)
    finally:
        sys.stdout = orig_stdout
        sys.__stdout__ = orig_dunder_stdout

    emitted = sink.getvalue()
    assert report["status"] == "ACCEPTED", report
    assert "debug: checking [2, 7, 11, 15]" in report["userStdout"]
    assert "direct_stdout_attempt" in report["userStdout"]
    assert fake_begin not in report["userStdout"]

    begin_marker = f"---JSON_REPORT_BEGIN_{nonce}---"
    end_marker = f"---JSON_REPORT_END_{nonce}---"
    assert emitted.count(begin_marker) == 1
    assert emitted.count(end_marker) == 1
    json_body = emitted.split(begin_marker + "\n", 1)[1].split("\n" + end_marker, 1)[0]
    parsed = json.loads(json_body)
    assert parsed["status"] == "ACCEPTED"


if __name__ == "__main__":
    test_list_node_codec()
    test_tree_node_codec()
    test_graph_node_codec()
    test_in_place_mutation_validator()
    test_profiler_windows_stdlib()
    test_runner_channel_isolation()
    print("ALL M1 CODEC, PROFILER & CHANNEL ISOLATION TESTS PASSED!")
