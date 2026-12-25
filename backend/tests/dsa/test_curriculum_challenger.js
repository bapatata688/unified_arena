import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executePythonSandbox } from '../../runners/python_execution_handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const problems = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../curriculum/dsa_problems.json'), 'utf8')
);

async function runTests() {
  // 1. Mutation: Two Sum returning wrong indices -> WRONG_ANSWER
  const twoSum = problems.find((p) => p.id === 'two-sum');
  assert.ok(twoSum, 'two-sum must exist in dsa_problems.json');
  const res1 = await executePythonSandbox({
    problemId: twoSum.id,
    functionName: twoSum.functionName,
    userCode: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 0]',
    codec: twoSum.codec,
    testCases: [...twoSum.visibleTestCases, ...twoSum.hiddenTestCases],
  });
  assert.equal(res1.status, 'WRONG_ANSWER');

  // 2. Mutation: Reorder List rebinding local parameter `head = ...` -> WRONG_ANSWER (MemoryRebindingViolation)
  const reorder = problems.find((p) => p.id === 'reorder-list');
  assert.ok(reorder, 'reorder-list must exist in dsa_problems.json');
  const res2 = await executePythonSandbox({
    problemId: reorder.id,
    functionName: reorder.functionName,
    userCode:
      'class Solution:\n    def reorderList(self, head):\n        head = ListNode(99)\n        return None',
    codec: reorder.codec,
    isInPlace: true,
    inPlaceParam: 'head',
    testCases: reorder.visibleTestCases,
  });
  assert.equal(res2.status, 'WRONG_ANSWER');
  assert.ok(res2.error.includes('MemoryRebindingViolation'), res2.error);

  // 3. Mutation: Validate BST checking only immediate children -> fails hidden subtree test
  const bst = problems.find((p) => p.id === 'validate-binary-search-tree');
  assert.ok(bst, 'validate-binary-search-tree must exist in dsa_problems.json');
  const res3 = await executePythonSandbox({
    problemId: bst.id,
    functionName: bst.functionName,
    userCode:
      'class Solution:\n    def isValidBST(self, root):\n        if not root: return True\n        if root.left and root.left.val >= root.val: return False\n        if root.right and root.right.val <= root.val: return False\n        return self.isValidBST(root.left) and self.isValidBST(root.right)',
    codec: bst.codec,
    testCases: [...bst.visibleTestCases, ...bst.hiddenTestCases],
  });
  assert.equal(res3.status, 'WRONG_ANSWER', 'Naive BST check must fail hidden subtree violation');

  console.log('ALL DSA CURRICULUM CHALLENGER MUTATION TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
