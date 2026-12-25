import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ARENA_DEFINITIONS = [
  {
    id: 'sql',
    title: 'SQL Arena',
    subtitle: 'MySQL 8 Sandbox · Window Functions, CTEs & Relational Theory',
    language: 'sql',
    topicsFile: 'sql_topics.json',
    problemsFile: 'sql_problems.json',
  },
  {
    id: 'dsa',
    title: 'DSA Arena',
    subtitle: 'Python 3.12 Sandbox · Blind 75 Patterns & CPython Internals',
    language: 'python',
    topicsFile: 'dsa_topics.json',
    problemsFile: 'dsa_problems.json',
  },
  {
    id: 'pandas',
    title: 'Pandas Arena',
    subtitle: 'Vectorized Pandas 3 & PyArrow · SQL-to-DataFrame Mastery',
    language: 'python',
    topicsFile: 'pandas_topics.json',
    problemsFile: 'pandas_problems.json',
  },
  {
    id: 'backend',
    title: 'Backend / FastAPI Arena',
    subtitle: 'Offline REST Client ETL & FastAPI + Pydantic v2 Servers',
    language: 'python',
    topicsFile: 'backend_topics.json',
    problemsFile: 'backend_problems.json',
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
];

let cachedTopics = [];
let cachedProblems = [];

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

export function reloadCurriculum() {
  const allTopics = [];
  const allProblems = [];

  for (const arena of ARENA_DEFINITIONS) {
    const tPath = path.join(__dirname, arena.topicsFile);
    const pPath = path.join(__dirname, arena.problemsFile);

    const topics = readJsonArraySafe(tPath).map((t) => normalizeTopic(t, arena.id));
    const problems = readJsonArraySafe(pPath).map((p) => normalizeProblem(p, arena.id));

    allTopics.push(...topics);
    allProblems.push(...problems);
  }

  cachedTopics = allTopics;
  cachedProblems = allProblems;

  return {
    topicsCount: cachedTopics.length,
    problemsCount: cachedProblems.length,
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

export function findProblemById(problemId) {
  return cachedProblems.find((p) => p.id === problemId) || null;
}

export function findTopicById(topicId, arena) {
  return (
    cachedTopics.find((t) => t.id === topicId && (!arena || t.arena === arena)) || null
  );
}

export function getArenasCatalog() {
  return ARENA_DEFINITIONS.map(({ id, title, subtitle, language }) => ({
    id,
    title,
    subtitle,
    language,
    topicCount: cachedTopics.filter((t) => t.arena === id).length,
    problemCount: cachedProblems.filter((p) => p.arena === id).length,
  }));
}

export function getTracksCatalog(solvedProblemIds = new Set()) {
  return CERT_TRACKS.map((track) => {
    const matching = cachedProblems.filter(
      (p) => Array.isArray(p.certTracks) && p.certTracks.includes(track.id)
    );
    const solvedCount = matching.filter((p) => solvedProblemIds.has(p.id)).length;
    return {
      ...track,
      problemCount: matching.length,
      solvedCount,
    };
  });
}

export function stripProblemSecrets(problem) {
  if (!problem) return null;
  const { solutionSQL, referenceSolution, hiddenTestCases, ...clientSafe } = problem;
  return clientSafe;
}
