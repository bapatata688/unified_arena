import assert from 'node:assert/strict';
import { executePythonSandbox } from '../../runners/python_execution_handler.js';

async function runTests() {
  // 1. Infinite loop -> TIME_LIMIT_EXCEEDED + tree kill
  const tle = await executePythonSandbox({
    problemId: 'adv-tle',
    functionName: 'solve',
    userCode: 'class Solution:\n    def solve(self, x):\n        while True:\n            pass',
    codec: 'primitive',
    timeLimitMs: 350,
    memoryLimitMb: 64,
    testCases: [{ id: 1, input: { x: 1 }, expected: 1 }],
  });
  assert.equal(tle.status, 'TIME_LIMIT_EXCEEDED', `Expected TLE, got ${tle.status}`);

  // 2. Memory bomb -> MEMORY_LIMIT_EXCEEDED
  const mle = await executePythonSandbox({
    problemId: 'adv-mle',
    functionName: 'solve',
    userCode: 'class Solution:\n    def solve(self, x):\n        return [0] * (3 * 1024 * 1024)',
    codec: 'primitive',
    timeLimitMs: 2000,
    memoryLimitMb: 1,
    testCases: [{ id: 1, input: { x: 1 }, expected: 1 }],
  });
  assert.equal(mle.status, 'MEMORY_LIMIT_EXCEEDED', `Expected MLE, got ${mle.status}`);

  // 3. Recursion overflow -> RUNTIME_ERROR (RecursionError)
  const rec = await executePythonSandbox({
    problemId: 'adv-rec',
    functionName: 'solve',
    userCode: 'class Solution:\n    def solve(self, x):\n        return self.solve(x + 1)',
    codec: 'primitive',
    timeLimitMs: 2000,
    memoryLimitMb: 64,
    testCases: [{ id: 1, input: { x: 1 }, expected: 1 }],
  });
  assert.equal(rec.status, 'RUNTIME_ERROR', `Expected RUNTIME_ERROR, got ${rec.status}`);
  assert.ok(rec.error.includes('RecursionError'), rec.error);

  // 4. sys.exit(0) -> trapped as RUNTIME_ERROR, report still emitted cleanly
  const sysExit = await executePythonSandbox({
    problemId: 'adv-exit',
    functionName: 'solve',
    userCode: 'import sys\nclass Solution:\n    def solve(self, x):\n        sys.exit(0)',
    codec: 'primitive',
    timeLimitMs: 2000,
    memoryLimitMb: 64,
    testCases: [{ id: 1, input: { x: 1 }, expected: 1 }],
  });
  assert.equal(sysExit.status, 'RUNTIME_ERROR', `Expected RUNTIME_ERROR, got ${sysExit.status}`);
  assert.ok(sysExit.error.includes('SystemExit'), sysExit.error);

  console.log('ALL DSA ADVERSARIAL SANDBOX STRESS TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
