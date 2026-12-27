import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool, { ensureAppSchema, getDialect, getPool } from '../../backend/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOPICS_PATH = path.resolve(__dirname, '../../backend/curriculum/sql_topics.json');
const PROBLEMS_PATH = path.resolve(__dirname, '../../backend/curriculum/sql_problems.json');

const REQUIRED_SECTIONS = [
  { id: 1, pattern: /##\s*1\.\s*Fundamentos\s+Teóricos/i, name: '1. Fundamentos Teóricos y Procesamiento Lógico' },
  { id: 2, pattern: /##\s*2\.\s*Modelos\s+Mentales\s+Visuales/i, name: '2. Modelos Mentales Visuales (ASCII)' },
  { id: 3, pattern: /##\s*3\.\s*Comportamiento\s+Interno/i, name: '3. Comportamiento Interno en InnoDB / Motor' },
  { id: 4, pattern: /##\s*4\.\s*Patrones\s+de\s+Producción/i, name: '4. Patrones de Producción y Modismos Canónicos' },
  { id: 5, pattern: /##\s*5\.\s*Antipatrones\s+Reales/i, name: '5. Antipatrones Reales de Producción' },
  { id: 6, pattern: /##\s*6\.\s*Heurísticas\s+Avanzadas/i, name: '6. Heurísticas Avanzadas para Entrevistas / Producción' },
];

export function validateSqlTopics() {
  if (!fs.existsSync(TOPICS_PATH)) {
    console.error(`Missing sql_topics.json at ${TOPICS_PATH}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }
  const topics = JSON.parse(fs.readFileSync(TOPICS_PATH, 'utf8'));
  let passedCount = 0;

  for (const topic of topics) {
    const errors = [];
    const md = topic.guide || topic.guideMarkdown || '';
    if (!topic.id || !topic.title) errors.push('Missing id or title');
    if (md.trim().length < 200) {
      errors.push('Guide empty or too short (< 200 chars)');
    } else {
      for (const sec of REQUIRED_SECTIONS) {
        if (!sec.pattern.test(md)) errors.push(`Missing section: ${sec.name}`);
      }
      if (!/```sql[\s\S]*?```/i.test(md)) errors.push('Missing ```sql block');
    }

    if (errors.length === 0) {
      passedCount++;
      console.log(`[PASS] [SQL Topic] ${topic.id.padEnd(18)} (${md.length} chars)`);
    } else {
      console.error(`[FAIL] [SQL Topic] ${topic.id}: ${errors.join('; ')}`);
    }
  }

  return { success: passedCount === topics.length, passedCount, totalCount: topics.length };
}

async function validateSqlProblemPostgres(problem, checkAdversarialEmpty) {
  const errors = [];
  const warnings = [];
  const schemaDDL = problem.schemaDDL_pg ?? problem.schemaDDL;
  const seedDML = problem.seedDML_pg ?? problem.seedDML;
  const solutionSQL = problem.solutionSQL_pg ?? problem.solutionSQL;

  const requiredFields = ['id', 'topicId', 'title', 'difficulty', 'description', 'expectedColumns'];
  for (const field of requiredFields) {
    if (!problem[field]) errors.push(`Missing field '${field}'`);
  }
  if (!schemaDDL) errors.push("Missing field 'schemaDDL' / 'schemaDDL_pg'");
  if (!seedDML) errors.push("Missing field 'seedDML' / 'seedDML_pg'");
  if (!solutionSQL) errors.push("Missing field 'solutionSQL' / 'solutionSQL_pg'");
  if (errors.length > 0) return { id: problem.id, title: problem.title, success: false, errors, warnings };

  await ensureAppSchema();
  const pgPool = getPool();
  let client;
  let txActive = false;
  let destroyOnRelease = false;

  try {
    client = await pgPool.connect();
    await client.query('BEGIN');
    txActive = true;
    await client.query('SET LOCAL search_path TO sql_sandbox');
    await client.query(schemaDDL);
    await client.query(seedDML);

    const startTime = Date.now();
    await client.query('SAVEPOINT val_sp');
    await client.query('SET LOCAL statement_timeout = 5000');
    const res = await client.query(solutionSQL);
    await client.query('RELEASE SAVEPOINT val_sp');
    const executionTimeMs = Date.now() - startTime;

    const finalRes = Array.isArray(res) ? res[res.length - 1] : res;
    const actualRows = Array.isArray(finalRes?.rows) ? finalRes.rows : [];
    const actualColumns = Array.isArray(finalRes?.fields)
      ? finalRes.fields.map((f) => f?.name?.toLowerCase()).filter(Boolean)
      : [];
    const expectedCols = (problem.expectedColumns || []).map((c) => c.toLowerCase());

    if (actualColumns.length !== expectedCols.length) {
      errors.push(`Column count mismatch: expected ${expectedCols.length}, got ${actualColumns.length}`);
    } else {
      for (let i = 0; i < expectedCols.length; i++) {
        if (actualColumns[i] !== expectedCols[i]) {
          errors.push(`Column mismatch at [${i}]: expected '${expectedCols[i]}', got '${actualColumns[i]}'`);
        }
      }
    }

    if (checkAdversarialEmpty) {
      await client.query('ROLLBACK');
      txActive = false;
      await client.query('BEGIN');
      txActive = true;
      await client.query('SET LOCAL search_path TO sql_sandbox');
      await client.query(schemaDDL);
      await client.query('SET LOCAL statement_timeout = 5000');
      await client.query(solutionSQL);
    }

    if (Array.isArray(problem.hiddenDatasets) && problem.hiddenDatasets.length > 0) {
      for (let idx = 0; idx < problem.hiddenDatasets.length; idx++) {
        const ds = problem.hiddenDatasets[idx] || {};
        const dsSeed = ds.seedDML_pg ?? ds.seedDML ?? '';
        await client.query('ROLLBACK');
        txActive = false;
        await client.query('BEGIN');
        txActive = true;
        await client.query('SET LOCAL search_path TO sql_sandbox');
        await client.query(schemaDDL);
        if (dsSeed) {
          await client.query(dsSeed);
        }
        await client.query('SAVEPOINT val_hd_sp');
        await client.query('SET LOCAL statement_timeout = 5000');
        const hdRes = await client.query(solutionSQL);
        await client.query('RELEASE SAVEPOINT val_hd_sp');

        const finalHdRes = Array.isArray(hdRes) ? hdRes[hdRes.length - 1] : hdRes;
        const hdColumns = Array.isArray(finalHdRes?.fields)
          ? finalHdRes.fields.map((f) => f?.name?.toLowerCase()).filter(Boolean)
          : [];
        if (hdColumns.length !== expectedCols.length) {
          errors.push(
            `Hidden dataset #${idx + 1} column count mismatch: expected ${expectedCols.length}, got ${hdColumns.length}`
          );
        } else {
          for (let i = 0; i < expectedCols.length; i++) {
            if (hdColumns[i] !== expectedCols[i]) {
              errors.push(
                `Hidden dataset #${idx + 1} column mismatch at [${i}]: expected '${expectedCols[i]}', got '${hdColumns[i]}'`
              );
            }
          }
        }
      }
    }

    return {
      id: problem.id,
      title: problem.title,
      success: errors.length === 0,
      executionTimeMs,
      rowCount: actualRows.length,
      errors,
      warnings,
    };
  } catch (err) {
    errors.push(err.message);
    return { id: problem.id, title: problem.title, success: false, errors, warnings };
  } finally {
    if (client) {
      if (txActive) {
        try {
          await client.query('ROLLBACK');
        } catch {
          destroyOnRelease = true;
        }
      }
      try {
        client.release(destroyOnRelease);
      } catch {
        // Ignore release error
      }
    }
  }
}

export async function validateSqlProblem(problemOrId, { checkAdversarialEmpty = false } = {}) {
  let problem = problemOrId;
  if (typeof problemOrId === 'string') {
    const problems = JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8'));
    problem = problems.find((p) => p.id === problemOrId);
    if (!problem) throw new Error(`SQL problem '${problemOrId}' not found.`);
  }

  if (getDialect() === 'postgres') {
    return validateSqlProblemPostgres(problem, checkAdversarialEmpty);
  }

  const errors = [];
  const warnings = [];
  const requiredFields = ['id', 'topicId', 'title', 'difficulty', 'description', 'schemaDDL', 'seedDML', 'solutionSQL', 'expectedColumns'];
  for (const field of requiredFields) {
    if (!problem[field]) errors.push(`Missing field '${field}'`);
  }
  if (errors.length > 0) return { id: problem.id, success: false, errors, warnings };

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('USE sql_arena_sandbox;');
    await conn.query(problem.schemaDDL);
    await conn.query(problem.seedDML);

    const startTime = Date.now();
    const [rows, fields] = await conn.query({ sql: problem.solutionSQL, timeout: 5000 });
    const executionTimeMs = Date.now() - startTime;

    const actualRows = Array.isArray(rows) && Array.isArray(rows[0]) ? rows[0] : (Array.isArray(rows) ? rows : []);
    const actualFields = Array.isArray(fields) && Array.isArray(fields[0]) ? fields[0] : fields;
    const actualColumns = actualFields?.map((f) => f.name.toLowerCase()) || [];
    const expectedCols = (problem.expectedColumns || []).map((c) => c.toLowerCase());

    if (actualColumns.length !== expectedCols.length) {
      errors.push(`Column count mismatch: expected ${expectedCols.length}, got ${actualColumns.length}`);
    } else {
      for (let i = 0; i < expectedCols.length; i++) {
        if (actualColumns[i] !== expectedCols[i]) {
          errors.push(`Column mismatch at [${i}]: expected '${expectedCols[i]}', got '${actualColumns[i]}'`);
        }
      }
    }

    if (checkAdversarialEmpty) {
      await conn.query(problem.schemaDDL);
      await conn.query({ sql: problem.solutionSQL, timeout: 5000 });
    }

    if (Array.isArray(problem.hiddenDatasets) && problem.hiddenDatasets.length > 0) {
      for (let idx = 0; idx < problem.hiddenDatasets.length; idx++) {
        const ds = problem.hiddenDatasets[idx] || {};
        await conn.query(problem.schemaDDL);
        if (ds.seedDML) {
          await conn.query(ds.seedDML);
        }
        const [hdRows, hdFields] = await conn.query({ sql: problem.solutionSQL, timeout: 5000 });
        const actualHdFields =
          Array.isArray(hdRows) && Array.isArray(hdRows[0])
            ? Array.isArray(hdFields) && Array.isArray(hdFields[0])
              ? hdFields[0]
              : hdFields
            : hdFields;
        const hdCols = actualHdFields?.map((f) => f.name.toLowerCase()) || [];
        if (hdCols.length !== expectedCols.length) {
          errors.push(
            `Hidden dataset #${idx + 1} column count mismatch: expected ${expectedCols.length}, got ${hdCols.length}`
          );
        } else {
          for (let i = 0; i < expectedCols.length; i++) {
            if (hdCols[i] !== expectedCols[i]) {
              errors.push(
                `Hidden dataset #${idx + 1} column mismatch at [${i}]: expected '${expectedCols[i]}', got '${hdCols[i]}'`
              );
            }
          }
        }
      }
    }

    return {
      id: problem.id,
      title: problem.title,
      success: errors.length === 0,
      executionTimeMs,
      rowCount: actualRows.length,
      errors,
      warnings,
    };
  } catch (err) {
    errors.push(err.message);
    return { id: problem.id, title: problem.title, success: false, errors, warnings };
  } finally {
    if (conn) conn.release();
  }
}

export async function validateAllSqlProblems() {
  const problems = JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8'));
  const dialect = getDialect();
  let passCount = 0;
  for (const prob of problems) {
    const res = await validateSqlProblem(prob, { checkAdversarialEmpty: true });
    if (res.success) {
      passCount++;
      console.log(`[PASS] [SQL:${dialect}] ${res.id.padEnd(16)} (${res.rowCount} rows, ${res.executionTimeMs}ms)`);
    } else {
      console.error(`[FAIL] [SQL:${dialect}] ${res.id}: ${res.errors.join('; ')}`);
    }
  }
  return { success: passCount === problems.length, passCount, totalCount: problems.length };
}
