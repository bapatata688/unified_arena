import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../../backend/db.js';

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

export async function validateSqlProblem(problemOrId, { checkAdversarialEmpty = false } = {}) {
  let problem = problemOrId;
  if (typeof problemOrId === 'string') {
    const problems = JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8'));
    problem = problems.find((p) => p.id === problemOrId);
    if (!problem) throw new Error(`SQL problem '${problemOrId}' not found.`);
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
  let passCount = 0;
  for (const prob of problems) {
    const res = await validateSqlProblem(prob);
    if (res.success) {
      passCount++;
      console.log(`[PASS] [SQL] ${res.id.padEnd(16)} (${res.rowCount} rows, ${res.executionTimeMs}ms)`);
    } else {
      console.error(`[FAIL] [SQL] ${res.id}: ${res.errors.join('; ')}`);
    }
  }
  return { success: passCount === problems.length, passCount, totalCount: problems.length };
}
