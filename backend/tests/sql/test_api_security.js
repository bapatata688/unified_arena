import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server.js';
import pool from '../../db.js';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-sql-sec-'));
  const app = createApp({
    rateLimitMax: 30,
    rateLimitWindowMs: 500,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const BASE = `http://127.0.0.1:${port}`;
  const post = (p, body, headers = {}) =>
    fetch(BASE + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  try {
    // 1. Validación de tipos
    let r = await post('/api/run', { problemId: 123, query: 'SELECT 1' });
    assert.equal(r.status, 400);
    console.log('OK tipos inválidos -> 400');

    r = await post('/api/run', { problemId: 'nulls-1', query: '   ' });
    assert.equal(r.status, 400);
    console.log('OK query vacía -> 400');

    // 2. Límite de tamaño
    r = await post('/api/run', { problemId: 'nulls-1', query: 'SELECT 1 -- ' + 'x'.repeat(10001) });
    assert.equal(r.status, 413);
    console.log('OK query enorme -> 413');

    // 3. Problema inexistente
    r = await post('/api/run', { problemId: 'nope', query: 'SELECT 1' });
    assert.equal(r.status, 404);
    console.log('OK problema inexistente -> 404');

    // 4. Query válida + solución no expuesta
    r = await post('/api/run', { problemId: 'nulls-1', query: 'SELECT 1' });
    assert.equal(r.status, 200);
    const p = await (await fetch(BASE + '/api/problems/nulls-1')).json();
    assert.equal(p.solutionSQL, undefined);
    assert.equal(p.solutionSQL_pg, undefined);
    const p2 = await (await fetch(BASE + '/api/problems/nulls-2')).json();
    assert.equal(p2.solutionSQL, undefined);
    assert.equal(p2.solutionSQL_pg, undefined);
    console.log('OK solutionSQL / solutionSQL_pg no expuesta');

    // 5. CORS: origen externo rechazado
    r = await fetch(BASE + '/api/topics', { headers: { Origin: 'http://evil.example.com' } });
    assert.notEqual(r.status, 200);
    console.log('OK CORS externo rechazado ->', r.status);

    // 6. Rate limit (concurrent burst so requests stay within 500ms window)
    const burstResponses = await Promise.all(
      Array.from({ length: 40 }, () =>
        post('/api/run', { problemId: 'nulls-1', query: 'SELECT 1' })
      )
    );
    const got429 = burstResponses.some((x) => x.status === 429);
    assert.ok(got429, 'Expected at least one 429 response during 40-request burst');
    console.log('OK rate limit -> 429');

    // 7. Sentencias apiladas (wait > rateLimitWindowMs of 500ms)
    await new Promise((res) => setTimeout(res, 650));
    r = await post('/api/run', { problemId: 'nulls-1', query: 'SELECT 1; DROP TABLE Employee' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.status, 'ERROR');
    console.log('OK sentencias apiladas bloqueadas');
    console.log('ALL SQL API SECURITY TESTS PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
