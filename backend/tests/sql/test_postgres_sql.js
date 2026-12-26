import assert from 'node:assert/strict';

if (!process.env.DATABASE_URL && !process.env.DB_DIALECT) {
  process.env.DB_DIALECT = 'postgres';
}

const { closePool, ensureAppSchema, getDialect, getPool } = await import('../../db.js');
const { executeQuery, splitStatements } = await import('../../runners/sql_runner.js');
const { loadProblems } = await import('../../curriculum/loader.js');

async function runPostgresTests() {
  assert.equal(getDialect(), 'postgres', 'Dialect must be postgres');
  await ensureAppSchema();

  const allSqlProblems = loadProblems({ arena: 'sql' });
  assert.equal(allSqlProblems.length, 36, `Expected 36 SQL problems, got ${allSqlProblems.length}`);

  console.log('============================================================');
  console.log('POSTGRESQL SQL RUNNER & SECURITY VERIFICATION SUITE (36/36)');
  console.log('============================================================');

  // 1. Run all 36 SQL problems against PostgreSQL
  let passed = 0;
  for (const problem of allSqlProblems) {
    const sol = problem.solutionSQL_pg ?? problem.solutionSQL;
    const res = await executeQuery(problem, sol, true);
    assert.equal(
      res.status,
      'ACCEPTED',
      `Problem ${problem.id} failed in PostgreSQL: status=${res.status}, error=${res.error}, diff=${JSON.stringify(res.diff)}`
    );
    passed++;
    console.log(`[PASS] ${problem.id.padEnd(14)} (${res.executionTimeMs}ms)`);
  }
  assert.equal(passed, 36);

  // 2. Verify strings-2 PG DDL & CHAR_LENGTH vs OCTET_LENGTH
  const pStrings2 = allSqlProblems.find((p) => p.id === 'strings-2');
  assert.ok(pStrings2.schemaDDL_pg && !pStrings2.schemaDDL_pg.includes('CHARSET=utf8mb4'));
  const octetRes = await executeQuery(
    pStrings2,
    'SELECT tweet_id FROM Tweets WHERE OCTET_LENGTH(content) > 15;',
    true
  );
  assert.equal(
    octetRes.status,
    'WRONG_ANSWER',
    'OCTET_LENGTH must fail strings-2 multibyte emoji/tilde test'
  );
  console.log('[PASS] strings-2 PG DDL & CHAR_LENGTH vs OCTET_LENGTH verified');

  // 3. Verify PG statement splitting (standard_conforming_strings, dollar-quoting, nested comments)
  assert.equal(
    splitStatements("SELECT 'a\\'; DROP TABLE Employee; --", 'postgres').length,
    2,
    "PG standard_conforming_strings must NOT treat \\' as an escape"
  );
  assert.equal(
    splitStatements('SELECT $$a;b$$ AS x, $tag$c;d$tag$ AS y;', 'postgres').length,
    1,
    'Dollar-quoted semicolons must stay inside one statement'
  );
  assert.equal(
    splitStatements('/* outer /* inner ; */ still comment */ SELECT 1;', 'postgres').length,
    1,
    'Nested block comments must be parsed accurately'
  );
  console.log('[PASS] PostgreSQL splitStatements lexical checks passed');

  // 4. Verify PG exfiltration, privilege & injection blocks
  const pNulls1 = allSqlProblems.find((p) => p.id === 'nulls-1');
  const blockedQueries = [
    ['public. access', 'SELECT * FROM public.arena_submissions;'],
    ['quoted "public". access', 'SELECT * FROM "public".arena_submissions;'],
    ['pg_catalog. access', 'SELECT * FROM pg_catalog.pg_tables;'],
    ['information_schema. access', 'SELECT * FROM information_schema.tables;'],
    ['current_setting()', "SELECT current_setting('server_version');"],
    ['pg_read_file()', "SELECT pg_read_file('/etc/passwd');"],
    ['DO $$ block', "DO $$ BEGIN RAISE NOTICE 'hack'; END $$;"],
    ['SET command', 'SET statement_timeout = 0;'],
    ['SHOW command', 'SHOW search_path;'],
    ['COPY command', "COPY (SELECT 1) TO '/tmp/out.csv';"],
    ["\\' escape bypass", "SELECT 'a\\'; DROP TABLE Employee; --"],
    ['--1\\n; DROP stacked', 'SELECT 1--1\n; DROP TABLE Employee;'],
    ['Unicode U& public schema', 'SELECT id, problem_id FROM U&"\\0070ublic".arena_submissions LIMIT 1;'],
    ['Unicode U& pg_catalog schema', 'SELECT tablename FROM U&"\\0070g_catalog".pg_tables LIMIT 1;'],
    ['table_to_xml()', "SELECT table_to_xml('public.arena_submissions', true, false, '');"],
    ['schema_to_xml()', "SELECT schema_to_xml('public', true, false, '');"],
    ['database_to_xml()', "SELECT database_to_xml(true, false, '');"],
    ['unqualified pg_roles', 'SELECT rolname FROM pg_roles LIMIT 5;'],
    ['quoted "pg_roles"', 'SELECT rolname FROM "pg_roles" LIMIT 5;'],
    ['unqualified pg_settings', "SELECT name, setting FROM pg_settings WHERE name = 'data_directory';"],
    ['unqualified pg_tables', 'SELECT tablename FROM pg_tables LIMIT 5;'],
    ['CTE DELETE DML', 'WITH d AS (DELETE FROM Employee RETURNING *) SELECT * FROM d;'],
  ];

  for (const [label, sql] of blockedQueries) {
    const res = await executeQuery(pNulls1, sql, true);
    assert.equal(
      res.status,
      'ERROR',
      `PG injection [${label}] must return ERROR, got ${res.status} (${res.error})`
    );
    console.log(`[PASS] Blocked PG injection [${label}] -> ${res.error}`);
  }

  // Quoted aliases like "show"/"reset" must NOT trigger PG_DENIED_KEYWORDS_REGEX false positives
  const quotedAliasRes = await executeQuery(
    pNulls1,
    'SELECT e.name AS "show", b.bonus AS "reset" FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId;',
    true
  );
  assert.notEqual(
    quotedAliasRes.status,
    'ERROR',
    `Quoted alias AS "show" / AS "reset" must not be rejected (got ${quotedAliasRes.error})`
  );
  assert.equal(quotedAliasRes.status, 'WRONG_ANSWER');
  console.log('[PASS] Quoted aliases AS "show" / AS "reset" allowed without false positive');

  // --1; DROP on single line in PG is a line comment, so DROP never executes
  const dashCommentRes = await executeQuery(pNulls1, 'SELECT 1--1; DROP TABLE Employee;', true);
  assert.notEqual(dashCommentRes.status, 'ACCEPTED');

  // Nested comment valid query must pass
  const nestedCommentRes = await executeQuery(
    pNulls1,
    '/* outer /* inner ; */ still comment */ SELECT e.name, b.bonus FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId WHERE b.bonus < 1000 OR b.bonus IS NULL;',
    true
  );
  assert.equal(nestedCommentRes.status, 'ACCEPTED');
  console.log('[PASS] Nested PG block comment query accepted');

  // 5. Verify 57014 timeout (pg_sleep(6)) + immediate pool/transaction recovery
  const tStart = Date.now();
  const sleepRes = await executeQuery(pNulls1, 'SELECT pg_sleep(6);', true);
  const tElapsed = Date.now() - tStart;
  assert.equal(sleepRes.status, 'TIME_LIMIT_EXCEEDED', `Expected TIME_LIMIT_EXCEEDED, got ${sleepRes.status} (${sleepRes.error})`);
  assert.ok(tElapsed >= 4500, `Timeout returned too early (${tElapsed}ms)`);

  const recoveryRes = await executeQuery(
    pNulls1,
    pNulls1.solutionSQL_pg ?? pNulls1.solutionSQL,
    true
  );
  assert.equal(recoveryRes.status, 'ACCEPTED', 'Runner must recover cleanly after 57014 timeout');
  console.log(`[PASS] 57014 statement_timeout (${tElapsed}ms) & post-timeout recovery verified`);

  // 6. Verify sql_sandbox rollback isolation (0 leftover tables in sql_sandbox)
  const pgPool = getPool();
  const sandboxCheck = await pgPool.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'sql_sandbox'"
  );
  assert.equal(
    sandboxCheck.rows.length,
    0,
    `sql_sandbox must remain empty via ROLLBACK, found: ${sandboxCheck.rows.map((r) => r.tablename).join(', ')}`
  );
  console.log('[PASS] sql_sandbox rollback isolation verified (0 leftover tables)');

  console.log('\nALL POSTGRESQL SQL RUNNER TESTS PASSED (36/36 + SECURITY + TIMEOUT + ISOLATION)!');
}

runPostgresTests()
  .catch((err) => {
    console.error('POSTGRESQL TEST FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool().catch(() => {});
  });
