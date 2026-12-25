export const ARENAS = [
  {
    id: 'sql',
    label: 'SQL',
    fullTitle: 'SQL Arena (MySQL 8)',
    language: 'sql',
    filename: 'query.sql',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    activeTabClass: 'bg-indigo-600/25 text-indigo-200 border-indigo-500/50 shadow-sm',
  },
  {
    id: 'dsa',
    label: 'DSA',
    fullTitle: 'DSA Arena (Python 3.12)',
    language: 'python',
    filename: 'solution.py',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    activeTabClass: 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50 shadow-sm',
  },
  {
    id: 'pandas',
    label: 'Pandas',
    fullTitle: 'Pandas Arena (Vectorized)',
    language: 'python',
    filename: 'transform.py',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    activeTabClass: 'bg-sky-600/25 text-sky-200 border-sky-500/50 shadow-sm',
  },
  {
    id: 'backend',
    label: 'Backend / FastAPI',
    fullTitle: 'Backend & REST API Arena',
    language: 'python',
    filename: 'api_solution.py',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    activeTabClass: 'bg-amber-600/25 text-amber-200 border-amber-500/50 shadow-sm',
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
];

export const TRACK_LABEL_MAP = Object.fromEntries(
  DEFAULT_CERT_TRACKS.map((t) => [t.id, t.name])
);

export function getDifficultyBadgeClass(difficulty) {
  switch (difficulty?.toLowerCase()) {
    case 'easy':
      return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30';
    case 'medium':
      return 'text-amber-300 bg-amber-500/15 border-amber-500/30';
    case 'hard':
      return 'text-rose-300 bg-rose-500/15 border-rose-500/30';
    default:
      return 'text-slate-300 bg-slate-800 border-slate-700';
  }
}
