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
const WORKER_IDLE_TTL_MS = 120_000;
const MAX_CACHE_ENTRIES = 36;
const MAX_STDERR_CHARS = 8192;

const chartResponseCache = new Map();
const inFlightRenders = new Map();
let renderQueueTail = Promise.resolve();

let workerState = null;
let workerReqSeq = 0;
let lifecycleHooksRegistered = false;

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

function isMissingMatplotlibOutput(stderrText) {
  return (
    /ModuleNotFoundError/i.test(stderrText) ||
    /No module named ['"]matplotlib['"]/i.test(stderrText) ||
    (/ImportError/i.test(stderrText) && /matplotlib/i.test(stderrText))
  );
}

function setWorkerStreamsActive(state, active) {
  if (!state?.child) return;
  const method = active ? 'ref' : 'unref';
  try {
    state.child[method]?.();
    state.child.stdin?.[method]?.();
    state.child.stdout?.[method]?.();
    state.child.stderr?.[method]?.();
  } catch {
    // Ignore already-closed streams
  }
}

function clearWorkerIdleTimer(state) {
  if (state?.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
}

function scheduleWorkerIdleShutdown(state) {
  clearWorkerIdleTimer(state);
  if (!state || state.closed) return;
  state.idleTimer = setTimeout(() => {
    if (workerState === state && !state.activeJob) {
      terminateWorkerState(state, false);
    }
  }, WORKER_IDLE_TTL_MS);
  state.idleTimer.unref?.();
}

function terminateWorkerState(state, syncOnly = false) {
  if (!state || state.closed) return;
  state.closed = true;
  clearWorkerIdleTimer(state);
  if (workerState === state) {
    workerState = null;
  }

  const child = state.child;
  try {
    state.child.stdin?.end();
  } catch {
    // Ignore
  }

  if (syncOnly) {
    if (child?.pid) {
      if (process.platform === 'win32') {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          try {
            child.kill('SIGKILL');
          } catch {
            // Ignore
          }
        }
      }
    }
    return;
  }

  killProcessTree(child);
}

function cleanupWorkerSync() {
  if (workerState) {
    terminateWorkerState(workerState, true);
  }
}

function ensureLifecycleHooks() {
  if (lifecycleHooksRegistered) return;
  lifecycleHooksRegistered = true;

  process.once('exit', cleanupWorkerSync);

  for (const sig of ['SIGINT', 'SIGTERM']) {
    const handler = () => {
      cleanupWorkerSync();
      process.off(sig, handler);
      if (process.listenerCount(sig) === 0) {
        try {
          process.kill(process.pid, sig);
        } catch {
          process.exit(1);
        }
      }
    };
    process.on(sig, handler);
  }
}

function getOrSpawnWorker(pythonBin) {
  ensureLifecycleHooks();

  if (workerState && !workerState.closed && workerState.pythonBin === pythonBin) {
    clearWorkerIdleTimer(workerState);
    return workerState;
  }

  if (workerState) {
    terminateWorkerState(workerState, false);
  }

  const child = spawn(pythonBin, ['-u', CHARTS_SCRIPT_PATH, '--worker'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });

  const state = {
    child,
    pythonBin,
    stdoutBuffer: Buffer.alloc(0),
    stderrText: '',
    activeJob: null,
    idleTimer: null,
    closed: false,
  };

  child.stdout.on('data', (chunk) => {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    state.stdoutBuffer = Buffer.concat([state.stdoutBuffer, bufChunk]);

    while (true) {
      const nlIdx = state.stdoutBuffer.indexOf(0x0a);
      if (nlIdx === -1) break;
      const lineBuf = state.stdoutBuffer.subarray(0, nlIdx);
      state.stdoutBuffer = state.stdoutBuffer.subarray(nlIdx + 1);
      const line = lineBuf.toString('utf8').trim();
      if (!line) continue;

      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }

      const job = state.activeJob;
      if (!job || (msg.id != null && msg.id !== job.id)) {
        continue;
      }

      if (msg.ok) {
        const bodyBuffer = Buffer.from(String(msg.b64 || ''), 'base64');
        if (bodyBuffer.length === 0) {
          job.reject(
            createHttpError('Chart renderer produced empty output.', 500, 'CHART_EMPTY_OUTPUT')
          );
        } else {
          job.resolve({
            contentType: job.normalizedFormat === 'png' ? 'image/png' : 'image/svg+xml',
            bodyBuffer,
          });
        }
      } else {
        const errMsg = String(msg.error || 'Unknown chart error');
        const status =
          isMissingMatplotlibOutput(errMsg) ? 503 : Number(msg.status) || 500;
        const code =
          status === 503 ? 'MATPLOTLIB_UNAVAILABLE' : msg.code || 'CHART_RENDER_FAILED';
        job.reject(createHttpError(errMsg, status, code));
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    state.stderrText = (state.stderrText + chunk.toString('utf8')).slice(-MAX_STDERR_CHARS);
  });

  child.stdin.on('error', () => {
    // Handled by child close/error events
  });

  child.on('error', (err) => {
    const job = state.activeJob;
    terminateWorkerState(state, false);
    if (job) {
      job.reject(
        createHttpError(
          `Failed to spawn Python chart renderer (${pythonBin}): ${err.message}`,
          503,
          'MATPLOTLIB_UNAVAILABLE'
        )
      );
    }
  });

  child.on('close', (code) => {
    const job = state.activeJob;
    const stderrSnapshot = state.stderrText;
    state.closed = true;
    clearWorkerIdleTimer(state);
    if (workerState === state) {
      workerState = null;
    }
    if (!job) return;

    if (isMissingMatplotlibOutput(stderrSnapshot)) {
      job.reject(
        createHttpError(
          'matplotlib is unavailable in the current Python environment.',
          503,
          'MATPLOTLIB_UNAVAILABLE'
        )
      );
      return;
    }

    job.reject(
      createHttpError(
        `Chart worker exited unexpectedly with code ${code}: ${stderrSnapshot.trim() || 'Unknown error'}`,
        code === 2 ? 400 : 500,
        'CHART_RENDER_FAILED'
      )
    );
  });

  workerState = state;
  setWorkerStreamsActive(state, false);
  return state;
}

function renderViaWorker(payload, normalizedFormat, pythonBin, timeoutMs) {
  return new Promise((resolve, reject) => {
    let state;
    try {
      state = getOrSpawnWorker(pythonBin);
    } catch (err) {
      reject(
        createHttpError(
          `Failed to start Python chart worker (${pythonBin}): ${err.message}`,
          503,
          'MATPLOTLIB_UNAVAILABLE'
        )
      );
      return;
    }

    const reqId = `chart-${++workerReqSeq}`;
    let settled = false;

    const cleanupJob = () => {
      clearTimeout(timer);
      if (state.activeJob && state.activeJob.id === reqId) {
        state.activeJob = null;
      }
      if (!state.closed) {
        setWorkerStreamsActive(state, false);
        scheduleWorkerIdleShutdown(state);
      }
    };

    const finishSuccess = (result) => {
      if (settled) return;
      settled = true;
      cleanupJob();
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanupJob();
      reject(err);
    };

    const timer = setTimeout(() => {
      terminateWorkerState(state, false);
      finishError(
        createHttpError(
          `Chart rendering timed out after ${timeoutMs}ms.`,
          504,
          'CHART_RENDER_TIMEOUT'
        )
      );
    }, timeoutMs);

    state.activeJob = {
      id: reqId,
      normalizedFormat,
      resolve: finishSuccess,
      reject: finishError,
    };
    state.stderrText = '';
    setWorkerStreamsActive(state, true);

    try {
      state.child.stdin.write(`${JSON.stringify({ id: reqId, payload })}\n`);
    } catch (writeErr) {
      terminateWorkerState(state, false);
      finishError(
        createHttpError(
          `Failed to write to Python chart worker: ${writeErr.message}`,
          500,
          'CHART_RENDER_FAILED'
        )
      );
    }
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
    return renderViaWorker(payload, normalizedFormat, pythonBin, timeoutMs);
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
