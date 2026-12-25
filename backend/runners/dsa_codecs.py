"""Structural codecs for non-primitive DSA data structures (ListNode, TreeNode, GraphNode)."""

from collections import deque
from typing import Dict, List, Optional, Tuple, Union


class ListNode:
    """Singly linked list node compatible with LeetCode signatures."""

    def __init__(self, val: int = 0, next: Optional["ListNode"] = None):
        self.val = val
        self.next = next


class ListNodeCodec:
    """Bi-directional serializer/deserializer between JSON integer arrays and ListNode chains."""

    @staticmethod
    def deserialize(arr: List[int], pos: int = -1) -> Optional[ListNode]:
        if not arr:
            return None
        nodes = [ListNode(val) for val in arr]
        for i in range(len(nodes) - 1):
            nodes[i].next = nodes[i + 1]

        if 0 <= pos < len(nodes):
            nodes[-1].next = nodes[pos]

        return nodes[0]

    @staticmethod
    def serialize(head: Optional[ListNode], max_nodes: int = 10000) -> Tuple[List[int], int]:
        if not head:
            return [], -1

        visited_ids: Dict[int, int] = {}
        values: List[int] = []
        curr = head
        idx = 0

        while curr:
            curr_id = id(curr)
            if curr_id in visited_ids:
                return values, visited_ids[curr_id]

            if idx >= max_nodes:
                raise ValueError(
                    f"LinkedList serialization aborted: exceeded {max_nodes} node safety threshold."
                )

            visited_ids[curr_id] = idx
            values.append(curr.val)
            curr = curr.next
            idx += 1

        return values, -1


class TreeNode:
    """Binary tree node compatible with LeetCode signatures."""

    def __init__(
        self,
        val: int = 0,
        left: Optional["TreeNode"] = None,
        right: Optional["TreeNode"] = None,
    ):
        self.val = val
        self.left = left
        self.right = right


class TreeNodeCodec:
    """Canonical LeetCode BFS level-order binary tree codec."""

    @staticmethod
    def deserialize(arr: List[Optional[int]]) -> Optional[TreeNode]:
        if not arr or arr[0] is None:
            return None

        root = TreeNode(arr[0])
        queue = deque([root])
        idx = 1
        n = len(arr)

        while queue and idx < n:
            curr = queue.popleft()

            if idx < n and arr[idx] is not None:
                curr.left = TreeNode(arr[idx])
                queue.append(curr.left)
            idx += 1

            if idx < n and arr[idx] is not None:
                curr.right = TreeNode(arr[idx])
                queue.append(curr.right)
            idx += 1

        return root

    @staticmethod
    def serialize(root: Optional[TreeNode]) -> List[Optional[int]]:
        if not root:
            return []

        result: List[Optional[int]] = []
        queue = deque([root])

        while queue:
            node = queue.popleft()
            if node:
                result.append(node.val)
                queue.append(node.left)
                queue.append(node.right)
            else:
                result.append(None)

        while result and result[-1] is None:
            result.pop()

        return result


class GraphNode:
    """Undirected/directed graph node with 1-based val and neighbor list."""

    def __init__(self, val: int = 0, neighbors: Optional[List["GraphNode"]] = None):
        self.val = val
        self.neighbors = neighbors if neighbors is not None else []


class GraphNodeCodec:
    """Translates 1-indexed adjacency lists to/from GraphNode structures (connected & multi-root forests)."""

    @staticmethod
    def deserialize(adj_list: List[List[int]]) -> Optional[GraphNode]:
        if not adj_list:
            return None

        nodes = {i + 1: GraphNode(i + 1) for i in range(len(adj_list))}
        for i, neighbors in enumerate(adj_list):
            node_idx = i + 1
            nodes[node_idx].neighbors = [nodes[n] for n in neighbors if n in nodes]

        return nodes[1]

    @staticmethod
    def deserialize_forest(adj_list: List[List[int]]) -> Dict[int, GraphNode]:
        if not adj_list:
            return {}
        nodes = {i + 1: GraphNode(i + 1) for i in range(len(adj_list))}
        for i, neighbors in enumerate(adj_list):
            node_idx = i + 1
            nodes[node_idx].neighbors = [nodes[n] for n in neighbors if n in nodes]
        return nodes

    @staticmethod
    def serialize(
        node_or_roots: Optional[Union[GraphNode, List[GraphNode], Dict[int, GraphNode]]]
    ) -> List[List[int]]:
        if not node_or_roots:
            return []

        if isinstance(node_or_roots, GraphNode):
            roots = [node_or_roots]
        elif isinstance(node_or_roots, dict):
            roots = list(node_or_roots.values())
        else:
            roots = node_or_roots

        visited: Dict[int, GraphNode] = {}
        queue: deque[GraphNode] = deque()

        for r in roots:
            if r and r.val not in visited:
                visited[r.val] = r
                queue.append(r)

        while queue:
            curr = queue.popleft()
            for neighbor in curr.neighbors:
                if neighbor.val not in visited:
                    visited[neighbor.val] = neighbor
                    queue.append(neighbor)

        if not visited:
            return []

        max_val = max(visited.keys())
        result: List[List[int]] = [[] for _ in range(max_val)]

        for val in sorted(visited.keys()):
            gnode = visited[val]
            result[val - 1] = sorted([nb.val for nb in gnode.neighbors])

        return result
