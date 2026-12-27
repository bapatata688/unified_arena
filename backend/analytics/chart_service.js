import { exec, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CHARTS_SCRIPT_PATH = path.join(__dirname, 'charts.py');

export const VALID_CHART_TYPES = [
  'study-hours-trend',
  'arena-progress',
  'milestone-velocity',
];
export const VALID_FORMATS = ['svg', 'png'];

const DEFAULT_TIMEOUT_MS = 30_000;
const CACHE_TTL_MS = 120_000;
const MAX_CACHE_ENTRIES = 36;

const chartResponseCache = new Map();
const inFlightRenders = new Map();
let renderQueueTail = Promise.resolve();

function buildCacheKey(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function getCachedChart(cacheKey) {
  const entry = chartResponseCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    chartResponseCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function setCachedChart(cacheKey, value) {
  if (chartResponseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = chartResponseCache.keys().next().value;
    if (oldestKey) chartResponseCache.delete(oldestKey);
  }
  chartResponseCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function enqueueRender(taskFn) {
  const run = renderQueueTail.then(taskFn, taskFn);
  renderQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function createHttpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  if (code) {
    err.code = code;
  }
  return err;
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    exec(`taskkill /F /T /PID ${child.pid}`, () => {});
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore already-exited process
      }
    }
  }
}

function spawnChartProcess(payload, normalizedFormat, pythonBin, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [CHARTS_SCRIPT_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });

    const stdoutChunks = [];
    let stderrText = '';
    let settled = false;

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const finishSuccess = (bodyBuffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        contentType: normalizedFormat === 'png' ? 'image/png' : 'image/svg+xml',
        bodyBuffer,
      });
    };

    const timer = setTimeout(() => {
      killProcessTree(child);
      finishError(
        createHttpError(
          `Chart rendering timed out after ${timeoutMs}ms.`,
          504,
          'CHART_RENDER_TIMEOUT'
        )
      );
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    child.stderr.on('data', (chunk) => {
      stderrText += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      finishError(
        createHttpError(
          `Failed to spawn Python chart renderer (${pythonBin}): ${err.message}`,
          503,
          'MATPLOTLIB_UNAVAILABLE'
        )
      );
    });

    child.on('close', (code) => {
      if (settled) return;

      if (code !== 0) {
        const isMissingMatplotlib =
          /ModuleNotFoundError/i.test(stderrText) ||
          /No module named ['"]matplotlib['"]/i.test(stderrText) ||
          (/ImportError/i.test(stderrText) && /matplotlib/i.test(stderrText));

        if (isMissingMatplotlib) {
          finishError(
            createHttpError(
              'matplotlib is unavailable in the current Python environment.',
              503,
              'MATPLOTLIB_UNAVAILABLE'
            )
          );
          return;
        }

        finishError(
          createHttpError(
            `Chart renderer exited with code ${code}: ${stderrText.trim() || 'Unknown error'}`,
            code === 2 ? 400 : 500,
            'CHART_RENDER_FAILED'
          )
        );
        return;
      }

      const bodyBuffer = Buffer.concat(stdoutChunks);
      if (bodyBuffer.length === 0) {
        finishError(
          createHttpError('Chart renderer produced empty output.', 500, 'CHART_EMPTY_OUTPUT')
        );
        return;
      }

      finishSuccess(bodyBuffer);
    });

    child.stdin.on('error', () => {
      // Handled by process close/error events
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function renderProgressChart({
  chartType,
  format = 'svg',
  timezone = 'America/El_Salvador',
  sessions = [],
  byArena = {},
  milestones = [],
} = {}) {
  const normalizedChartType = typeof chartType === 'string' ? chartType.trim() : '';
  if (!VALID_CHART_TYPES.includes(normalizedChartType)) {
    throw createHttpError(
      `Invalid chartType '${chartType}'. Expected one of: ${VALID_CHART_TYPES.join(', ')}.`,
      400,
      'INVALID_CHART_TYPE'
    );
  }

  const normalizedFormat = typeof format === 'string' ? format.trim().toLowerCase() : 'svg';
  if (!VALID_FORMATS.includes(normalizedFormat)) {
    throw createHttpError(
      `Invalid format '${format}'. Expected one of: ${VALID_FORMATS.join(', ')}.`,
      400,
      'INVALID_CHART_FORMAT'
    );
  }

  const pythonBin = process.env.PYTHON_BIN || 'python';
  const timeoutMs = Number(process.env.CHART_RENDER_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const payload = {
    chartType: normalizedChartType,
    format: normalizedFormat,
    timezone: typeof timezone === 'string' && timezone.trim() ? timezone.trim() : 'America/El_Salvador',
    sessions: Array.isArray(sessions) ? sessions : [],
    byArena: byArena && typeof byArena === 'object' && !Array.isArray(byArena) ? byArena : {},
    milestones: Array.isArray(milestones) ? milestones : [],
  };

  const cacheKey = buildCacheKey(payload);
  const cached = getCachedChart(cacheKey);
  if (cached) {
    return cached;
  }

  if (inFlightRenders.has(cacheKey)) {
    return inFlightRenders.get(cacheKey);
  }

  const renderPromise = enqueueRender(() => {
    const freshCached = getCachedChart(cacheKey);
    if (freshCached) return freshCached;
    return spawnChartProcess(payload, normalizedFormat, pythonBin, timeoutMs);
  })
    .then((result) => {
      setCachedChart(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightRenders.delete(cacheKey);
    });

  inFlightRenders.set(cacheKey, renderPromise);
  return renderPromise;
}
