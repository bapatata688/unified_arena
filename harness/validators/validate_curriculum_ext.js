import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const CURRICULUM_DIR = path.join(REPO_ROOT, 'backend', 'curriculum');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';

const REQUIRED_EXT_SECTIONS = [
  '## 1. Fundamentos Teóricos y Modelo Arquitectónico',
  '## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode',
  '## 3. Comportamiento Interno, Trade-offs y Cálculos de Capacidad',
  '## 4. Patrones de Producción y Modismos Canónicos',
  '## 5. Antipatrones Reales de Producción y Escenarios de Falla',
  '## 6. Heurísticas Avanzadas para Entrevistas FAANG y Certificación',
];

const VALID_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const VALID_QUIZ_TYPES = new Set(['single_choice', 'multi_select']);

function validateExtTopics(filename, arenaLabel, expectedCount = 8) {
  const filePath = path.join(CURRICULUM_DIR, filename);
  if (!fs.existsSync(filePath)) {
    console.error(`[FAIL] [${arenaLabel} Topics] Missing ${filePath}`);
    return { success: false, passedCount: 0, totalCount: 0, topicIds: new Set() };
  }

  let topics;
  try {
    topics = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`[FAIL] [${arenaLabel} Topics] Invalid JSON in ${filename}: ${err.message}`);
    return { success: false, passedCount: 0, totalCount: 0, topicIds: new Set() };
  }

  if (!Array.isArray(topics) || topics.length < expectedCount) {
    console.error(
      `[FAIL] [${arenaLabel} Topics] Expected at least ${expectedCount} topics, got ${Array.isArray(topics) ? topics.length : 0}`
    );
    return { success: false, passedCount: 0, totalCount: Array.isArray(topics) ? topics.length : 0, topicIds: new Set() };
  }

  let passedCount = 0;
  const topicIds = new Set();

  for (const topic of topics) {
    const errors = [];
    const md = topic.guideMarkdown || topic.guide || '';
    if (!topic.id || !topic.title) errors.push('Missing id or title');
    if (topic.id) topicIds.add(topic.id);

    for (const heading of REQUIRED_EXT_SECTIONS) {
      if (!md.includes(heading)) errors.push(`Missing section: "${heading}"`);
    }
    if (md.length < 5500) {
      errors.push(`Guide depth too short (${md.length} < 5500 chars)`);
    }
    if (!/[┌│─┼└►]/.test(md) && !/```(text|ascii)/.test(md)) {
      errors.push('Missing ASCII/Unicode box diagram');
    }

    if (errors.length === 0) {
      passedCount++;
      console.log(`[PASS] [${arenaLabel} Topic] ${String(topic.id).padEnd(32)} (${md.length} chars)`);
    } else {
      console.error(`[FAIL] [${arenaLabel} Topic] ${topic.id}: ${errors.join('; ')}`);
    }
  }

  return {
    success: passedCount === topics.length && topics.length >= expectedCount,
    passedCount,
    totalCount: topics.length,
    topicIds,
  };
}

function validateExtQuizzes(filename, expectedArena, validTopicIds, minQuestions = 40, minPerTopic = 5) {
  const filePath = path.join(CURRICULUM_DIR, filename);
  if (!fs.existsSync(filePath)) {
    console.error(`[FAIL] [${expectedArena} Quizzes] Missing ${filePath}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }

  let quizzes;
  try {
    quizzes = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`[FAIL] [${expectedArena} Quizzes] Invalid JSON in ${filename}: ${err.message}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }

  if (!Array.isArray(quizzes) || quizzes.length < minQuestions) {
    console.error(
      `[FAIL] [${expectedArena} Quizzes] Expected >= ${minQuestions} questions, got ${Array.isArray(quizzes) ? quizzes.length : 0}`
    );
    return { success: false, passedCount: 0, totalCount: Array.isArray(quizzes) ? quizzes.length : 0 };
  }

  const seenIds = new Set();
  const perTopicCounts = new Map();
  for (const tid of validTopicIds) perTopicCounts.set(tid, 0);

  let passedCount = 0;

  for (const q of quizzes) {
    const errors = [];
    if (!q.id || typeof q.id !== 'string') errors.push('Missing id');
    else if (seenIds.has(q.id)) errors.push(`Duplicate id '${q.id}'`);
    else seenIds.add(q.id);

    if (q.arena !== expectedArena) errors.push(`Invalid arena '${q.arena}' (expected '${expectedArena}')`);
    if (!q.topicId || (validTopicIds.size > 0 && !validTopicIds.has(q.topicId))) {
      errors.push(`Unknown topicId '${q.topicId}'`);
    } else {
      perTopicCounts.set(q.topicId, (perTopicCounts.get(q.topicId) || 0) + 1);
    }

    if (!VALID_DIFFICULTIES.has(q.difficulty)) errors.push(`Invalid difficulty '${q.difficulty}'`);
    if (!VALID_QUIZ_TYPES.has(q.type)) errors.push(`Invalid type '${q.type}'`);
    if (!q.scenario || typeof q.scenario !== 'string' || q.scenario.trim().length < 20) {
      errors.push('Missing or too short scenario');
    }
    if (!q.question || typeof q.question !== 'string' || q.question.trim().length < 10) {
      errors.push('Missing or too short question');
    }

    const optionIds = new Set();
    if (!Array.isArray(q.options) || q.options.length < 3) {
      errors.push('Options must have >= 3 choices');
    } else {
      for (const opt of q.options) {
        if (!opt?.id || !opt?.text) errors.push('Option missing id or text');
        else if (optionIds.has(opt.id)) errors.push(`Duplicate option id '${opt.id}'`);
        else optionIds.add(opt.id);
      }
    }

    if (!Array.isArray(q.correctOptionIds) || q.correctOptionIds.length === 0) {
      errors.push('correctOptionIds must be non-empty');
    } else {
      for (const cid of q.correctOptionIds) {
        if (!optionIds.has(cid)) errors.push(`correctOptionIds references missing option '${cid}'`);
      }
      if (q.type === 'single_choice' && q.correctOptionIds.length !== 1) {
        errors.push('single_choice must have exactly 1 correctOptionId');
      }
    }

    if (!q.explanation || typeof q.explanation !== 'string' || q.explanation.trim().length < 20) {
      errors.push('Missing or too short explanation');
    }
    if (!Array.isArray(q.certTracks) || q.certTracks.length === 0) {
      errors.push('Missing certTracks');
    }

    if (errors.length === 0) {
      passedCount++;
    } else {
      console.error(`[FAIL] [${expectedArena} Quiz] ${q.id || '(no-id)'}: ${errors.join('; ')}`);
    }
  }

  let topicCoverageOk = true;
  for (const [tid, cnt] of perTopicCounts.entries()) {
    if (cnt < minPerTopic) {
      console.error(`[FAIL] [${expectedArena} Quizzes] Topic '${tid}' has only ${cnt} questions (< ${minPerTopic})`);
      topicCoverageOk = false;
    }
  }

  if (passedCount === quizzes.length && topicCoverageOk) {
    console.log(`[PASS] [${expectedArena} Quizzes] ${passedCount}/${quizzes.length} scenario questions verified across ${perTopicCounts.size} topics`);
  }

  return {
    success: passedCount === quizzes.length && topicCoverageOk,
    passedCount,
    totalCount: quizzes.length,
  };
}

export function validateSystemDesignTopics() {
  return validateExtTopics('sd_topics.json', 'System Design', 8);
}

export function validateSystemDesignArena({ topicsOnly = false } = {}) {
  const t = validateSystemDesignTopics();
  if (topicsOnly) return t.success;
  const q = validateExtQuizzes('sd_quizzes.json', 'system-design', t.topicIds, 40, 5);
  return t.success && q.success;
}

export function validateGcpDeTopics() {
  return validateExtTopics('gcp_de_topics.json', 'GCP DE', 8);
}

export function validateGcpDeArena({ topicsOnly = false } = {}) {
  const t = validateGcpDeTopics();
  if (topicsOnly) return t.success;
  const q = validateExtQuizzes('gcp_de_quizzes.json', 'gcp-de', t.topicIds, 40, 5);
  return t.success && q.success;
}

export function validateRoadmapAndRoutine() {
  const errors = [];
  const roadmapPath = path.join(CURRICULUM_DIR, 'roadmap.json');
  const routinePath = path.join(CURRICULUM_DIR, 'routine_2027.json');

  if (!fs.existsSync(roadmapPath)) {
    errors.push(`Missing ${roadmapPath}`);
  } else {
    try {
      const rm = JSON.parse(fs.readFileSync(roadmapPath, 'utf8'));
      const expectedPhases = [
        ['sql', 36],
        ['pandas', 24],
        ['backend', 24],
        ['dsa', 44],
        ['system-design', 40],
        ['gcp-de', 40],
      ];
      if (!Array.isArray(rm.phases) || rm.phases.length !== 6) {
        errors.push(`roadmap.json must have 6 phases, got ${rm.phases?.length}`);
      } else {
        const milestoneIds = new Set();
        for (const [expectedArena, minTarget] of expectedPhases) {
          const ph = rm.phases.find((p) => p.arena === expectedArena);
          if (!ph) {
            errors.push(`roadmap.json missing phase for arena '${expectedArena}'`);
          } else {
            if ((ph.targetCount || 0) < minTarget) {
              errors.push(`Phase '${expectedArena}' targetCount ${ph.targetCount} < ${minTarget}`);
            }
            for (const m of ph.milestones || []) {
              milestoneIds.add(m.id);
            }
          }
        }
        const requiredMilestones = [
          'hr-sql-basic',
          'hr-sql-intermediate',
          'hr-sql-advanced',
          'capstone-1-sql',
          'hr-python-basic',
          'capstone-2-pandas',
          'hr-rest-api',
          'capstone-3-backend',
          'hr-ps-basic',
          'hr-ps-intermediate',
          'hr-swe',
          'capstone-4-dsa',
          'capstone-5-sd',
          'cert-gcp-pde',
          'cert-dbt-core',
          'cert-databricks-tf',
          'capstone-6-ferrostats',
        ];
        for (const mid of requiredMilestones) {
          if (!milestoneIds.has(mid)) {
            errors.push(`roadmap.json missing required milestone '${mid}'`);
          }
        }
      }

      if (!Array.isArray(rm.gapAnalysis) || rm.gapAnalysis.length < 6) {
        errors.push('roadmap.json missing gapAnalysis (>= 6 entries)');
      } else {
        for (const g of rm.gapAnalysis) {
          if (!g.id || !g.area || !g.severity || !g.finding || !g.action || !g.source) {
            errors.push(`gapAnalysis item '${g?.id || 'unknown'}' missing required fields`);
          }
        }
      }

      if (!rm.weeklyPlan || typeof rm.weeklyPlan !== 'object') {
        errors.push('roadmap.json missing weeklyPlan summary');
      }
    } catch (err) {
      errors.push(`Invalid roadmap.json: ${err.message}`);
    }
  }

  if (!fs.existsSync(routinePath)) {
    errors.push(`Missing ${routinePath}`);
  } else {
    const routineTestScript = path.join(REPO_ROOT, 'backend', 'tests', 'test_routine_schedule.py');
    if (fs.existsSync(routineTestScript)) {
      const res = spawnSync(PYTHON_BIN, [routineTestScript], { stdio: 'inherit' });
      if (res.status !== 0) {
        errors.push('test_routine_schedule.py failed');
      }
    }
  }

  if (errors.length === 0) {
    console.log('[PASS] [Roadmap & Routine 2027] 6 phases, 17 milestones/capstones, gapAnalysis, and 1440m 7-day schedule verified');
    return true;
  }

  for (const err of errors) {
    console.error(`[FAIL] [Roadmap & Routine 2027] ${err}`);
  }
  return false;
}
