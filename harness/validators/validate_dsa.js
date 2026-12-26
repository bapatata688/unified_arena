import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executePythonSandbox } from '../../backend/runners/python_execution_handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOPICS_PATH = path.resolve(__dirname, '../../backend/curriculum/dsa_topics.json');
const PROBLEMS_PATH = path.resolve(__dirname, '../../backend/curriculum/dsa_problems.json');

const REQUIRED_SECTIONS = [
  '## 1. Fundamentos Teóricos y Modelo de Ejecución/Memoria',
  '## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode',
  '## 3. Comportamiento Interno de CPython y Complejidad O(N)',
  '## 4. Patrones de Producción y Modismos Canónicos',
  '## 5. Antipatrones Reales de Producción y Escenarios de Falla',
  '## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank',
];

export function validateDsaTopics() {
  if (!fs.existsSync(TOPICS_PATH)) {
    console.error(`Missing dsa_topics.json at ${TOPICS_PATH}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }
  const topics = JSON.parse(fs.readFileSync(TOPICS_PATH, 'utf8'));
  let passedCount = 0;

  for (const topic of topics) {
    const errors = [];
    const md = topic.guideMarkdown || '';
    for (const heading of REQUIRED_SECTIONS) {
      if (!md.includes(heading)) errors.push(`Missing section: "${heading}"`);
    }
    if (md.length < 5500) errors.push(`Guide depth too short (${md.length} < 5500 chars)`);
    if (!/[┌│─┼└]/.test(md) && !/```(text|ascii)/.test(md)) errors.push('Missing ASCII diagram');
    if (!/```python/.test(md)) errors.push('Missing ```python block');

    if (errors.length === 0) {
      passedCount++;
      console.log(`[PASS] [DSA Topic] ${topic.id.padEnd(28)} (${md.length} chars)`);
    } else {
      console.error(`[FAIL] [DSA Topic] ${topic.id}: ${errors.join('; ')}`);
    }
  }

  return { success: passedCount === topics.length, passedCount, totalCount: topics.length };
}

export async function validateDsaProblem(problemOrId) {
  let problem = problemOrId;
  if (typeof problemOrId === 'string') {
    const problems = JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8'));
    problem = problems.find((p) => p.id === problemOrId);
    if (!problem) throw new Error(`DSA problem '${problemOrId}' not found.`);
  }

  const allTests = [...(problem.visibleTestCases || []), ...(problem.hiddenTestCases || [])];
  const hiddenIds = (problem.hiddenTestCases || []).map((t) => t.id);

  const res = await executePythonSandbox({
    problemId: problem.id,
    functionName: problem.functionName,
    executionMode: problem.executionMode || 'function',
    userCode: problem.referenceSolution,
    codec: problem.codec || 'primitive',
    isInPlace: Boolean(problem.isInPlace),
    inPlaceParam: problem.inPlaceParam || 'nums',
    unordered: Boolean(problem.unordered),
    timeLimitMs: problem.timeLimitMs || 2000,
    memoryLimitMb: problem.memoryLimitMb || 128,
    testCases: allTests,
    isSubmit: true,
    hiddenTestCaseIds: hiddenIds,
  });

  if (res.status !== 'ACCEPTED' || res.passedTests !== allTests.length) {
    console.error(`[FAIL] [DSA] ${problem.id}: ${res.status} (${res.passedTests}/${allTests.length}) - ${res.error || ''}`);
    return { success: false, res };
  }

  console.log(`[PASS] [DSA] ${problem.id.padEnd(42)} (${res.passedTests}/${res.totalTests} tests, ${res.executionTimeMs}ms)`);
  return { success: true, res };
}

export async function validateAllDsaProblems() {
  const problems = JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8'));
  let passCount = 0;
  for (const prob of problems) {
    const r = await validateDsaProblem(prob);
    if (r.success) passCount++;
  }
  return { success: passCount === problems.length, passCount, totalCount: problems.length };
}
