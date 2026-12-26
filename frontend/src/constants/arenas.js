export function getSqlDialectLabel(sqlDialect) {
  if (sqlDialect === 'postgres' || sqlDialect === 'postgresql') {
    return 'PostgreSQL 16 (Neon)';
  }
  return 'MySQL 8';
}

export const ARENAS = [
  {
    id: 'sql',
    label: 'SQL',
    shortLabel: 'SQL',
    fullTitle: 'SQL Arena',
    language: 'sql',
    filename: 'query.sql',
    kind: 'code',
    accentColor: 'indigo',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-indigo-600/25 text-indigo-100 border-indigo-400/60 shadow-sm shadow-indigo-950/60 ring-1 ring-inset ring-indigo-400/20',
  },
  {
    id: 'dsa',
    label: 'DSA',
    shortLabel: 'DSA',
    fullTitle: 'DSA Arena (Python 3.12)',
    language: 'python',
    filename: 'solution.py',
    kind: 'code',
    accentColor: 'emerald',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-emerald-600/25 text-emerald-100 border-emerald-400/60 shadow-sm shadow-emerald-950/60 ring-1 ring-inset ring-emerald-400/20',
  },
  {
    id: 'pandas',
    label: 'Pandas',
    shortLabel: 'Pandas',
    fullTitle: 'Pandas Arena (Vectorized)',
    language: 'python',
    filename: 'transform.py',
    kind: 'code',
    accentColor: 'sky',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-sky-600/25 text-sky-100 border-sky-400/60 shadow-sm shadow-sky-950/60 ring-1 ring-inset ring-sky-400/20',
  },
  {
    id: 'backend',
    label: 'Backend / FastAPI',
    shortLabel: 'Backend',
    fullTitle: 'Backend & REST API Arena',
    language: 'python',
    filename: 'api_solution.py',
    kind: 'code',
    accentColor: 'amber',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-amber-600/25 text-amber-100 border-amber-400/60 shadow-sm shadow-amber-950/60 ring-1 ring-inset ring-amber-400/20',
  },
  {
    id: 'system-design',
    label: 'System Design',
    shortLabel: 'SysDesign',
    fullTitle: 'System Design Arena (DE & SWE)',
    language: 'markdown',
    filename: 'architecture.md',
    kind: 'quiz',
    accentColor: 'purple',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-purple-600/25 text-purple-100 border-purple-400/60 shadow-sm shadow-purple-950/60 ring-1 ring-inset ring-purple-400/20',
  },
  {
    id: 'data-eng',
    label: 'Data Eng',
    shortLabel: 'Data Eng',
    fullTitle: 'Data Engineering Core (dbt · PySpark · Airflow)',
    language: 'markdown',
    filename: 'data_eng.md',
    kind: 'quiz',
    accentColor: 'teal',
    badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-teal-600/25 text-teal-100 border-teal-400/60 shadow-sm shadow-teal-950/60 ring-1 ring-inset ring-teal-400/20',
  },
  {
    id: 'gcp-de',
    label: 'GCP Data Eng',
    shortLabel: 'GCP DE',
    fullTitle: 'GCP Professional Data Engineer',
    language: 'markdown',
    filename: 'gcp_pde.md',
    kind: 'quiz',
    accentColor: 'cyan',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35 ring-1 ring-inset ring-white/[0.04]',
    activeTabClass:
      'bg-cyan-600/25 text-cyan-100 border-cyan-400/60 shadow-sm shadow-cyan-950/60 ring-1 ring-inset ring-cyan-400/20',
  },
];

export const ARENA_MAP = Object.fromEntries(ARENAS.map((a) => [a.id, a]));

export const DEFAULT_CERT_TRACKS = [
  { id: 'all', name: 'All Tracks' },
  { id: 'sql-intermediate-advanced', name: 'SQL (Intermediate / Advanced)' },
  { id: 'problem-solving', name: 'Problem Solving' },
  { id: 'rest-api-intermediate', name: 'REST API (Intermediate)' },
  { id: 'python-basic', name: 'Python (Basic)' },
  { id: 'swe', name: 'Software Engineer (SWE)' },
  { id: 'system-design-faang', name: 'System Design (DE & SWE)' },
  { id: 'data-eng-modern', name: 'Modern Data Engineering (dbt · PySpark · Airflow)' },
  { id: 'gcp-pde', name: 'Google Cloud Professional Data Engineer' },
];

export const TRACK_LABEL_MAP = Object.fromEntries(
  DEFAULT_CERT_TRACKS.map((t) => [t.id, t.name])
);

export function getDifficultyBadgeClass(difficulty) {
  switch (difficulty?.toLowerCase()) {
    case 'easy':
      return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35';
    case 'medium':
      return 'text-amber-300 bg-amber-500/15 border-amber-500/35';
    case 'hard':
      return 'text-rose-300 bg-rose-500/15 border-rose-500/35';
    default:
      return 'text-slate-300 bg-slate-800 border-slate-700';
  }
}
