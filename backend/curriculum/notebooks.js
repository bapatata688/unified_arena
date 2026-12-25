import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_NOTEBOOKS_DIR = path.resolve(__dirname, '../../blind75_patterns');

function extractNotebookTitle(cells, slug) {
  for (const cell of cells) {
    if (cell.cellType === 'markdown' && cell.source) {
      const headingMatch = cell.source.match(/^#\s+(.+)$/m);
      if (headingMatch) {
        return headingMatch[1].trim();
      }
    }
  }
  return slug
    .replace(/^\d+_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseNotebookFile(filePath, filename) {
  const slug = filename.replace(/\.ipynb$/i, '');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const rawCells = Array.isArray(raw.cells) ? raw.cells : [];

  const cells = rawCells.map((cell, index) => ({
    index,
    cellType: cell.cell_type || 'markdown',
    source: Array.isArray(cell.source) ? cell.source.join('') : String(cell.source || ''),
  }));

  const title = extractNotebookTitle(cells, slug);
  return {
    slug,
    title,
    filename,
    cellCount: cells.length,
    cells,
  };
}

export function listNotebooks(notebooksDir = DEFAULT_NOTEBOOKS_DIR) {
  if (!fs.existsSync(notebooksDir)) return [];
  const files = fs
    .readdirSync(notebooksDir)
    .filter((f) => f.endsWith('.ipynb'))
    .sort();

  return files.map((filename) => {
    const parsed = parseNotebookFile(path.join(notebooksDir, filename), filename);
    return {
      slug: parsed.slug,
      title: parsed.title,
      filename: parsed.filename,
      cellCount: parsed.cellCount,
    };
  });
}

export function getNotebook(slug, notebooksDir = DEFAULT_NOTEBOOKS_DIR) {
  if (!slug || typeof slug !== 'string') return null;
  // Reject path traversal
  if (!/^[a-zA-Z0-9_-]+$/.test(slug)) return null;

  const target = path.join(notebooksDir, `${slug}.ipynb`);
  if (!fs.existsSync(target)) return null;
  return parseNotebookFile(target, `${slug}.ipynb`);
}
