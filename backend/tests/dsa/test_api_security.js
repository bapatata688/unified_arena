import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server.js';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-dsa-sec-'));
  const app = createApp({
    rateLimitMax: 30,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. CORS rejection -> HTTP 403
    const corsRes = await fetch(`${baseUrl}/api/problems`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(corsRes.status, 403, 'Expected 403 for disallowed origin');

    // 2. Catalog summary projection -> unified keys without description/starterCode/testCases/referenceSolution
    const catRes = await fetch(`${baseUrl}/api/problems?arena=dsa`);
    assert.equal(catRes.status, 200);
    const catalog = await catRes.json();
    assert.ok(Array.isArray(catalog) && catalog.length > 0);
    for (const item of catalog) {
      assert.deepEqual(
        Object.keys(item).sort(),
        ['arena', 'certTracks', 'difficulty', 'id', 'title', 'topicId']
      );
      assert.equal(item.arena, 'dsa');
      assert.ok(Array.isArray(item.certTracks));
    }

    // 3. Secret stripping on GET /api/problems/:id
    const detailRes = await fetch(`${baseUrl}/api/problems/${catalog[0].id}`);
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal('referenceSolution' in detail, false, 'referenceSolution must be stripped');
    assert.equal('hiddenTestCases' in detail, false, 'hiddenTestCases must be stripped');
    assert.ok(Array.isArray(detail.visibleTestCases), 'visibleTestCases should be present');

    // 4. Input type validation -> HTTP 400
    const badRes = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: '', code: '' }),
    });
    assert.equal(badRes.status, 400);

    // 5. Code length > 10,000 chars -> HTTP 413
    const longCodeRes = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: catalog[0].id, code: 'x'.repeat(10_001) }),
    });
    assert.equal(longCodeRes.status, 413);

    // 6. Body > 64KB -> HTTP 413
    const bigBodyRes = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: catalog[0].id, code: 'pass', padding: 'a'.repeat(70_000) }),
    });
    assert.equal(bigBodyRes.status, 413);

    // 7. Hidden test vector masking on failed POST /api/submit (pass visible, fail hidden)
    const cheatCode = [
      'class Solution:',
      '    def twoSum(self, nums, target):',
      '        if nums == [2, 7, 11, 15]: return [0, 1]',
      '        if nums == [3, 2, 4]: return [1, 2]',
      '        if nums == [3, 3]: return [0, 1]',
      '        return [99, 99]',
    ].join('\n');

    const runCheatRes = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: 'two-sum', code: cheatCode }),
    });
    const runCheat = await runCheatRes.json();
    assert.equal(runCheat.status, 'ACCEPTED', 'Visible tests should pass on /api/run');

    const submitCheatRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: 'two-sum', code: cheatCode }),
    });
    const submitCheat = await submitCheatRes.json();
    assert.equal(submitCheat.status, 'WRONG_ANSWER', 'Hidden test should fail on /api/submit');
    assert.equal(submitCheat.failedTestCase.input, '[Hidden Test Case]');
    assert.equal(submitCheat.failedTestCase.expected, '[Hidden Test Case]');
    assert.deepEqual(submitCheat.failedTestCase.actual, [99, 99]);

    // 8. Rate limiter -> HTTP 429 after 30 requests in 10s window on POST /api/run
    let got429 = false;
    for (let i = 0; i < 35; i++) {
      const r = await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: 'non-existent-fast-check', code: 'pass' }),
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected HTTP 429 when exceeding 30 req / 10s on POST /api/run');

    console.log('ALL DSA API SECURITY & SECRET REDACTION TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
