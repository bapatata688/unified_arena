import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ARENA_DEFINITIONS = [
  {
    id: 'sql',
    kind: 'code',
    title: 'SQL Arena',
    subtitle: 'MySQL 8 & PostgreSQL 16 Sandbox · Window Functions, CTEs & Relational Theory',
    language: 'sql',
    topicsFile: 'sql_topics.json',
    problemsFile: 'sql_problems.json',
  },
  {
    id: 'dsa',
    kind: 'code',
    title: 'DSA Arena',
    subtitle: 'Python 3.12 Sandbox · Blind 75 Patterns & CPython Internals',
    language: 'python',
    topicsFile: 'dsa_topics.json',
    problemsFile: 'dsa_problems.json',
  },
  {
    id: 'pandas',
    kind: 'code',
    title: 'Pandas Arena',
    subtitle: 'Vectorized Pandas 3 & PyArrow · SQL-to-DataFrame Mastery',
    language: 'python',
    topicsFile: 'pandas_topics.json',
    problemsFile: 'pandas_problems.json',
  },
  {
    id: 'backend',
    kind: 'code',
    title: 'Backend / FastAPI Arena',
    subtitle: 'Offline REST Client ETL & FastAPI + Pydantic v2 Servers',
    language: 'python',
    topicsFile: 'backend_topics.json',
    problemsFile: 'backend_problems.json',
  },
  {
    id: 'system-design',
    kind: 'quiz',
    title: 'System Design Arena',
    subtitle: 'Distributed Systems, Data Lakehouse & Capacity Math · Staff Guides & Quizzes',
    language: 'markdown',
    topicsFile: 'sd_topics.json',
    quizzesFile: 'sd_quizzes.json',
  },
  {
    id: 'data-eng',
    kind: 'quiz',
    title: 'Data Engineering Core Arena',
    subtitle: 'dbt Core · PySpark · Apache Airflow · Cloud-Agnostic Lakehouse & Orchestration',
    language: 'markdown',
    topicsFile: 'de_topics.json',
    quizzesFile: 'de_quizzes.json',
  },
  {
    id: 'gcp-de',
    kind: 'quiz',
    title: 'GCP Data Engineer Arena',
    subtitle: 'GCP Professional Data Engineer · BigQuery, Dataflow, Dataproc & IAM',
    language: 'markdown',
    topicsFile: 'gcp_de_topics.json',
    quizzesFile: 'gcp_de_quizzes.json',
  },
];

export const CERT_TRACKS = [
  {
    id: 'sql-intermediate-advanced',
    name: 'SQL (Intermediate / Advanced)',
    description: 'Relational algebra, joins, deduplication, recursive CTEs, and window functions.',
  },
  {
    id: 'problem-solving',
    name: 'Problem Solving (Basic / Intermediate)',
    description: 'Core algorithmic patterns, data structures, window transforms, and aggregation.',
  },
  {
    id: 'rest-api-intermediate',
    name: 'REST API (Intermediate)',
    description: 'HTTP pagination, cursor loops, resilient retries, and FastAPI/Pydantic endpoints.',
  },
  {
    id: 'python-basic',
    name: 'Python (Basic)',
    description: 'Foundational Python data structures, vectorized Pandas, and Pydantic schemas.',
  },
  {
    id: 'swe',
    name: 'Software Engineer (SWE)',
    description: 'Cross-arena flagship preparation across SQL, DSA, Pandas, and REST/FastAPI.',
  },
  {
    id: 'system-design-faang',
    name: 'System Design (DE & SWE)',
    description: 'Scalability math, storage engines, caching, streaming, Lakehouse architectures, and FAANG trade-offs.',
  },
  {
    id: 'data-eng-modern',
    name: 'Modern Data Engineering (dbt · PySpark · Airflow)',
    description: 'Cloud-agnostic lakehouse engineering: dbt Core modeling & Slim CI, PySpark Catalyst/skew tuning, and Apache Airflow orchestration.',
  },
  {
    id: 'gcp-pde',
    name: 'Google Cloud Professional Data Engineer',
    description: 'End-to-end GCP data engineering across Pub/Sub, Datastream, BigQuery, Dataflow, Dataproc, Dataform, Composer, IAM, and Vertex AI.',
  },
];

let cachedTopics = [];
let cachedProblems = [];
let cachedQuizzes = [];
let cachedVideoQuizzes = [];
let cachedPostExerciseQuizzes = [];
let cachedRoadmap = null;
let cachedRoutine = null;

function readJsonArraySafe(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(`[CurriculumLoader] Error reading ${filePath}:`, err.message);
    return [];
  }
}

function readJsonObjectSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    console.error(`[CurriculumLoader] Error reading ${filePath}:`, err.message);
    return null;
  }
}

function normalizeTopic(topic, arenaId) {
  const md = topic.guideMarkdown || topic.guide || '';
  return {
    ...topic,
    arena: topic.arena || arenaId,
    certTracks: Array.isArray(topic.certTracks) ? topic.certTracks : [],
    guide: md,
    guideMarkdown: md,
  };
}

function normalizeProblem(problem, arenaId) {
  return {
    ...problem,
    arena: problem.arena || arenaId,
    certTracks: Array.isArray(problem.certTracks) ? problem.certTracks : [],
  };
}

function normalizeQuiz(quiz, arenaId, defaultQuizKind = 'arena') {
  return {
    ...quiz,
    arena: quiz.arena || arenaId,
    quizKind: quiz.quizKind || defaultQuizKind,
    parentId: quiz.parentId || '',
    type: quiz.type || 'single_choice',
    difficulty: quiz.difficulty || 'Medium',
    options: Array.isArray(quiz.options) ? quiz.options : [],
    correctOptionIds: Array.isArray(quiz.correctOptionIds) ? quiz.correctOptionIds : [],
    certTracks: Array.isArray(quiz.certTracks) ? quiz.certTracks : [],
    tags: Array.isArray(quiz.tags) ? quiz.tags : [],
  };
}

export function reloadCurriculum() {
  const allTopics = [];
  const allProblems = [];
  const allQuizzes = [];

  for (const arena of ARENA_DEFINITIONS) {
    if (arena.topicsFile) {
      const tPath = path.join(__dirname, arena.topicsFile);
      const topics = readJsonArraySafe(tPath).map((t) => normalizeTopic(t, arena.id));
      allTopics.push(...topics);
    }

    if (arena.problemsFile) {
      const pPath = path.join(__dirname, arena.problemsFile);
      const problems = readJsonArraySafe(pPath).map((p) => normalizeProblem(p, arena.id));
      allProblems.push(...problems);
    }

    if (arena.quizzesFile) {
      const qPath = path.join(__dirname, arena.quizzesFile);
      const quizzes = readJsonArraySafe(qPath).map((q) => normalizeQuiz(q, arena.id, 'arena'));
      allQuizzes.push(...quizzes);
    }
  }

  const videoQuizzes = readJsonArraySafe(path.join(__dirname, 'module_video_quizzes.json')).map(
    (q) => normalizeQuiz(q, q.arena || '', 'video')
  );
  const postExerciseQuizzes = readJsonArraySafe(
    path.join(__dirname, 'post_exercise_quizzes.json')
  ).map((q) => normalizeQuiz(q, q.arena || '', 'post_exercise'));

  cachedTopics = allTopics;
  cachedProblems = allProblems;
  cachedQuizzes = allQuizzes;
  cachedVideoQuizzes = videoQuizzes;
  cachedPostExerciseQuizzes = postExerciseQuizzes;
  cachedRoadmap = null;
  cachedRoutine = null;

  return {
    topicsCount: cachedTopics.length,
    problemsCount: cachedProblems.length,
    quizzesCount: cachedQuizzes.length,
    videoQuizzesCount: cachedVideoQuizzes.length,
    postExerciseQuizzesCount: cachedPostExerciseQuizzes.length,
  };
}

reloadCurriculum();

export function loadTopics({ arena, track } = {}) {
  let result = cachedTopics;
  if (arena) {
    result = result.filter((t) => t.arena === arena);
  }
  if (track) {
    result = result.filter((t) => Array.isArray(t.certTracks) && t.certTracks.includes(track));
  }
  return result;
}

export function loadProblems({ arena, topicId, track } = {}) {
  let result = cachedProblems;
  if (arena) {
    result = result.filter((p) => p.arena === arena);
  }
  if (topicId) {
    result = result.filter((p) => p.topicId === topicId);
  }
  if (track) {
    result = result.filter((p) => Array.isArray(p.certTracks) && p.certTracks.includes(track));
  }
  return result;
}

export function loadQuizzes({ arena, topicId, difficulty, track, quizKind = 'arena', parentId } = {}) {
  let result;
  if (quizKind === 'video') {
    result = cachedVideoQuizzes;
  } else if (quizKind === 'post_exercise') {
    result = cachedPostExerciseQuizzes;
  } else if (quizKind === 'all') {
    result = [...cachedQuizzes, ...cachedVideoQuizzes, ...cachedPostExerciseQuizzes];
  } else {
    result = cachedQuizzes;
  }

  if (arena) {
    result = result.filter((q) => q.arena === arena);
  }
  if (topicId) {
    result = result.filter((q) => q.topicId === topicId);
  }
  if (parentId) {
    result = result.filter((q) => q.parentId === parentId);
  }
  if (difficulty) {
    result = result.filter(
      (q) => String(q.difficulty || '').toLowerCase() === String(difficulty).toLowerCase()
    );
  }
  if (track) {
    result = result.filter((q) => Array.isArray(q.certTracks) && q.certTracks.includes(track));
  }
  return result;
}

export function findProblemById(problemId) {
  return cachedProblems.find((p) => p.id === problemId) || null;
}

export function findTopicById(topicId, arena) {
  return (
    cachedTopics.find((t) => t.id === topicId && (!arena || t.arena === arena)) || null
  );
}

export function findQuizById(questionId) {
  return (
    cachedQuizzes.find((q) => q.id === questionId) ||
    cachedVideoQuizzes.find((q) => q.id === questionId) ||
    cachedPostExerciseQuizzes.find((q) => q.id === questionId) ||
    null
  );
}

export function getProblemForDialect(problem, dialect = 'mysql') {
  if (!problem) return null;
  const resolved = { ...problem };
  if (dialect === 'postgres') {
    if (problem.schemaDDL_pg !== undefined) resolved.schemaDDL = problem.schemaDDL_pg;
    if (problem.seedDML_pg !== undefined) resolved.seedDML = problem.seedDML_pg;
    if (problem.starterCode_pg !== undefined) resolved.starterCode = problem.starterCode_pg;
    if (problem.description_pg !== undefined) resolved.description = problem.description_pg;
    if (problem.hints_pg !== undefined) resolved.hints = problem.hints_pg;
    if (problem.solutionSQL_pg !== undefined) resolved.solutionSQL = problem.solutionSQL_pg;
  }
  delete resolved.schemaDDL_pg;
  delete resolved.seedDML_pg;
  delete resolved.starterCode_pg;
  delete resolved.description_pg;
  delete resolved.hints_pg;
  delete resolved.solutionSQL_pg;
  return resolved;
}

export function getArenasCatalog({ sqlDialect } = {}) {
  const resolvedDialect =
    sqlDialect ||
    (process.env.DATABASE_URL || process.env.DB_DIALECT === 'postgres' ? 'postgres' : 'mysql');

  return ARENA_DEFINITIONS.map(({ id, kind, title, subtitle, language }) => ({
    id,
    kind,
    title,
    subtitle,
    language,
    topicCount: cachedTopics.filter((t) => t.arena === id).length,
    problemCount: cachedProblems.filter((p) => p.arena === id).length,
    quizCount: cachedQuizzes.filter((q) => q.arena === id).length,
    ...(id === 'sql' ? { sqlDialect: resolvedDialect } : {}),
  }));
}

export function getTracksCatalog(solvedProblemIds = new Set(), solvedQuizIds = new Set()) {
  return CERT_TRACKS.map((track) => {
    const matchingProblems = cachedProblems.filter(
      (p) => Array.isArray(p.certTracks) && p.certTracks.includes(track.id)
    );
    const matchingQuizzes = cachedQuizzes.filter(
      (q) => Array.isArray(q.certTracks) && q.certTracks.includes(track.id)
    );
    const solvedProblems = matchingProblems.filter((p) => solvedProblemIds.has(p.id)).length;
    const solvedQuizzes = matchingQuizzes.filter((q) => solvedQuizIds.has(q.id)).length;
    return {
      ...track,
      problemCount: matchingProblems.length,
      quizCount: matchingQuizzes.length,
      totalCount: matchingProblems.length + matchingQuizzes.length,
      solvedCount: solvedProblems + solvedQuizzes,
    };
  });
}

export function stripProblemSecrets(problem, dialect) {
  if (!problem) return null;
  const resolved = dialect ? getProblemForDialect(problem, dialect) : problem;
  const clientSafe = { ...resolved };
  delete clientSafe.solutionSQL;
  delete clientSafe.solutionSQL_pg;
  delete clientSafe.referenceSolution;
  delete clientSafe.hiddenTestCases;
  delete clientSafe.hiddenDatasets;
  delete clientSafe.schemaDDL_pg;
  delete clientSafe.seedDML_pg;
  delete clientSafe.starterCode_pg;
  delete clientSafe.description_pg;
  delete clientSafe.hints_pg;
  return clientSafe;
}

export function stripQuizSecrets(quiz) {
  if (!quiz) return null;
  const clientSafe = { ...quiz };
  delete clientSafe.correctOptionIds;
  delete clientSafe.explanation;
  return clientSafe;
}

export function loadRoadmap() {
  if (cachedRoadmap !== null) return cachedRoadmap;
  const filePath = path.join(__dirname, 'roadmap.json');
  cachedRoadmap = readJsonObjectSafe(filePath);
  return cachedRoadmap;
}

export function loadRoutine() {
  if (cachedRoutine !== null) return cachedRoutine;
  const filePath = path.join(__dirname, 'routine_2027.json');
  cachedRoutine = readJsonObjectSafe(filePath);
  return cachedRoutine;
}
