import { spawn, spawnSync, exec } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sandboxMutex } from './sandbox_mutex.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_RUNNER_PATH = path.join(__dirname, 'python_runner.py');
const PYTHON_WORKER_PATH = path.join(__dirname, 'python_worker.py');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';

const HEAVY_IMPORT_MODES = new Set(['pandas', 'rest_client', 'fastapi_app']);
const IDLE_TTL_MS = 240_000;
const WINDOWS_MAX_JOBS = 25;

let workerState = null;
let cleanupHandlersInstalled = false;

/**
 * Terminates a child process and all descendant processes on Windows (/T) or Unix.
 */
function killProcessTree(child) {
  if (!child || !child.pid) return;
  killPidAsync(child.pid, child);
}

function killPidAsync(pid, procRef = null) {
  if (!pid) return;
  if (process.platform === 'win32') {
    exec(`taskkill /F /T /PID ${pid}`, () => {});
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        try {
          procRef?.kill('SIGKILL');
        } catch {
          // Ignore already-exited process
        }
      }
    }
  }
}

function killPidSync(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 3000,
      });
    } catch {
      // Ignore cleanup error
    }
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Ignore already-exited process
      }
    }
  }
}

function cleanupSync() {
  const ws = workerState;
  workerState = null;
  if (!ws) return;
  if (ws.idleTimer) {
    clearTimeout(ws.idleTimer);
    ws.idleTimer = null;
  }
  if (ws.activeJob?.childPid) {
    killPidSync(ws.activeJob.childPid);
  }
  if (ws.proc?.pid) {
    killPidSync(ws.proc.pid);
  }
}

function ensureCleanupHandlers() {
  if (cleanupHandlersInstalled) return;
  cleanupHandlersInstalled = true;
  process.once('exit', cleanupSync);
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, () => {
      cleanupSync();
      if (process.listenerCount(sig) === 0) {
        try {
          process.kill(process.pid, sig);
        } catch {
          process.exit(sig === 'SIGINT' ? 130 : 143);
        }
      }
    });
  }
}

function unrefWorker(ws) {
  if (!ws?.proc) return;
  if (typeof ws.proc.unref === 'function') ws.proc.unref();
  if (typeof ws.proc.stdin?.unref === 'function') ws.proc.stdin.unref();
  if (typeof ws.proc.stdout?.unref === 'function') ws.proc.stdout.unref();
  if (typeof ws.proc.stderr?.unref === 'function') ws.proc.stderr.unref();
}

function terminateWorker(ws, { graceful = false } = {}) {
  if (!ws) return;
  if (workerState === ws) {
    workerState = null;
  }
  if (ws.idleTimer) {
    clearTimeout(ws.idleTimer);
    ws.idleTimer = null;
  }
  if (!ws.proc) return;
  if (graceful) {
    try {
      ws.proc.stdin.end();
    } catch {
      killProcessTree(ws.proc);
    }
    return;
  }
  killProcessTree(ws.proc);
}

function scheduleIdleCleanup(ws) {
  if (!ws || workerState !== ws) return;
  if (ws.idleTimer) {
    clearTimeout(ws.idleTimer);
  }
  ws.idleTimer = setTimeout(() => {
    terminateWorker(ws);
  }, IDLE_TTL_MS);
  if (typeof ws.idleTimer.unref === 'function') {
    ws.idleTimer.unref();
  }
}

function normalizeReport(parsed, payload) {
  if (parsed.failedTestCase) {
    const ft = parsed.failedTestCase;
    const testId = ft.testId ?? ft.id;
    const isPrivateTest =
      Boolean(payload.isSubmit) &&
      Array.isArray(payload.hiddenTestCaseIds) &&
      payload.hiddenTestCaseIds.includes(testId);

    if (isPrivateTest) {
      parsed.failedTestCase = {
        testId,
        input: '[Hidden Test Case]',
        expected: '[Hidden Test Case]',
        actual: ft.actual,
        diffMessage: 'Hidden Test Case Assertion Failed: Output did not match expected value.',
      };
    } else {
      parsed.failedTestCase = {
        testId,
        input: ft.input,
        expected: ft.expected,
        actual: ft.actual,
        diffMessage: ft.diffMessage ?? ft.diff ?? parsed.error,
      };
    }
  }
  return parsed;
}

function executeDirectSpawn(payload, runnerPayload, { timeLimitMs, spawnTimeoutMs, totalTests }) {
  return new Promise((resolve) => {
    const runNonce = runnerPayload.runNonce;
    const child = spawn(PYTHON_BIN, ['-u', PYTHON_RUNNER_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });

    let stdoutBuffer = '';
    let stderrBuffer = '';
    let settled = false;

    const finalize = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => {
      killProcessTree(child);
      finalize({
        status: 'TIME_LIMIT_EXCEEDED',
        executionTimeMs: timeLimitMs,
        peakMemoryBytes: 0,
        userStdout: stdoutBuffer.slice(0, 8192),
        totalTests,
        passedTests: 0,
        failedTestCase: null,
        error: `Time Limit Exceeded: Process terminated after exceeding ${timeLimitMs}ms ceiling.`,
        stackTrace: null,
      });
    }, spawnTimeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderrBuffer += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      finalize({
        status: 'RUNTIME_ERROR',
        executionTimeMs: 0,
        peakMemoryBytes: 0,
        userStdout: '',
        totalTests,
        passedTests: 0,
        failedTestCase: null,
        error: `Sandbox spawn error: ${err.message}`,
        stackTrace: stderrBuffer || null,
      });
    });

    child.on('close', () => {
      if (settled) return;
      const reportRegex = new RegExp(
        `---JSON_REPORT_BEGIN_${runNonce}---\\r?\\n([\\s\\S]*?)\\r?\\n---JSON_REPORT_END_${runNonce}---`
      );
      const match = stdoutBuffer.match(reportRegex);
      if (!match) {
        finalize({
          status: 'RUNTIME_ERROR',
          executionTimeMs: 0,
          peakMemoryBytes: 0,
          userStdout: stdoutBuffer.slice(0, 8192),
          totalTests,
          passedTests: 0,
          failedTestCase: null,
          error: 'Execution report marker missing or corrupted.',
          stackTrace: stderrBuffer || null,
        });
        return;
      }

      try {
        const parsed = JSON.parse(match[1]);
        finalize(normalizeReport(parsed, payload));
      } catch (parseErr) {
        finalize({
          status: 'RUNTIME_ERROR',
          executionTimeMs: 0,
          peakMemoryBytes: 0,
          userStdout: '',
          totalTests,
          passedTests: 0,
          failedTestCase: null,
          error: `Failed to parse runner report JSON: ${parseErr.message}`,
          stackTrace: stderrBuffer || null,
        });
      }
    });

    child.stdin.on('error', () => {
      // Handled by process close/error events
    });
    child.stdin.write(JSON.stringify(runnerPayload));
    child.stdin.end();
  });
}

function getOrSpawnWorker() {
  if (workerState && workerState.proc && !workerState.proc.killed && workerState.proc.exitCode === null) {
    return workerState;
  }

  ensureCleanupHandlers();

  const proc = spawn(PYTHON_BIN, ['-u', PYTHON_WORKER_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });

  const ws = {
    proc,
    stdoutBuffer: '',
    stderrBuffer: '',
    activeJob: null,
    idleTimer: null,
    jobsCompleted: 0,
    hasHandledAnyJob: false,
  };

  unrefWorker(ws);

  proc.stdout.on('data', (chunk) => {
    ws.stdoutBuffer += chunk.toString('utf8');
    let nlIdx;
    while ((nlIdx = ws.stdoutBuffer.indexOf('\n')) !== -1) {
      const line = ws.stdoutBuffer.slice(0, nlIdx).replace(/\r$/, '').trim();
      ws.stdoutBuffer = ws.stdoutBuffer.slice(nlIdx + 1);
      if (!line) continue;

      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }

      const job = ws.activeJob;
      if (!job || msg.id !== job.reqId) {
        continue;
      }

      if (msg.childPid !== undefined) {
        job.childPid = msg.childPid;
        continue;
      }

      if (msg.ok) {
        job.onReport(msg.report, Boolean(msg.recycle));
      } else {
        job.onWorkerError(msg.error, msg.stackTrace, Boolean(msg.recycle));
      }
    }
  });

  proc.stderr.on('data', (chunk) => {
    if (ws.stderrBuffer.length < 16_384) {
      ws.stderrBuffer += chunk.toString('utf8');
    }
  });

  proc.stdin.on('error', () => {
    // Handled by error/close events
  });

  proc.on('error', (err) => {
    if (workerState === ws) {
      workerState = null;
    }
    if (ws.idleTimer) {
      clearTimeout(ws.idleTimer);
      ws.idleTimer = null;
    }
    const job = ws.activeJob;
    if (job && !job.settled) {
      job.onWorkerCrash(`Worker spawn error: ${err.message}`);
    }
  });

  proc.on('close', (code, signal) => {
    if (workerState === ws) {
      workerState = null;
    }
    if (ws.idleTimer) {
      clearTimeout(ws.idleTimer);
      ws.idleTimer = null;
    }
    const job = ws.activeJob;
    if (job && !job.settled) {
      job.onWorkerCrash(
        `Python worker exited unexpectedly (code=${code}, signal=${signal}).`
      );
    }
  });

  workerState = ws;
  return ws;
}

function executeViaWorker(payload, runnerPayload, { timeLimitMs, spawnTimeoutMs, totalTests }) {
  return new Promise((resolve) => {
    let ws;
    try {
      ws = getOrSpawnWorker();
    } catch {
      executeDirectSpawn(payload, runnerPayload, { timeLimitMs, spawnTimeoutMs, totalTests }).then(
        resolve
      );
      return;
    }

    if (ws.idleTimer) {
      clearTimeout(ws.idleTimer);
      ws.idleTimer = null;
    }
    ws.stderrBuffer = '';

    const reqId = runnerPayload.runNonce;
    let settled = false;

    const job = {
      reqId,
      childPid: null,
      settled: false,
      timedOut: false,
      onReport: (report, forceRecycle) => {
        if (settled) return;
        settled = true;
        job.settled = true;
        clearTimeout(timeoutHandle);
        if (ws.activeJob === job) {
          ws.activeJob = null;
        }
        ws.hasHandledAnyJob = true;
        ws.jobsCompleted += 1;

        const normalized = normalizeReport(report, payload);
        const shouldRecycle =
          forceRecycle ||
          (process.platform === 'win32' &&
            (ws.jobsCompleted >= WINDOWS_MAX_JOBS ||
              normalized.status === 'TIME_LIMIT_EXCEEDED' ||
              normalized.status === 'MEMORY_LIMIT_EXCEEDED' ||
              (typeof normalized.error === 'string' && normalized.error.includes('SystemExit'))));

        if (shouldRecycle) {
          terminateWorker(ws, { graceful: forceRecycle && process.platform === 'win32' });
        } else {
          scheduleIdleCleanup(ws);
        }

        resolve(normalized);
      },
      onWorkerError: (errorMsg, stackTrace, forceRecycle) => {
        if (settled) return;
        settled = true;
        job.settled = true;
        clearTimeout(timeoutHandle);
        if (ws.activeJob === job) {
          ws.activeJob = null;
        }
        ws.hasHandledAnyJob = true;
        ws.jobsCompleted += 1;

        if (forceRecycle || process.platform === 'win32') {
          terminateWorker(ws, { graceful: forceRecycle && process.platform === 'win32' });
        } else {
          scheduleIdleCleanup(ws);
        }

        resolve({
          status: 'RUNTIME_ERROR',
          executionTimeMs: 0,
          peakMemoryBytes: 0,
          userStdout: '',
          totalTests,
          passedTests: 0,
          failedTestCase: null,
          error: errorMsg || 'Worker execution failed.',
          stackTrace: stackTrace || ws.stderrBuffer || null,
        });
      },
      onWorkerCrash: (crashMsg) => {
        if (settled) return;
        settled = true;
        job.settled = true;
        clearTimeout(timeoutHandle);
        if (ws.activeJob === job) {
          ws.activeJob = null;
        }

        // If the persistent worker never handled a job (e.g. failed to start),
        // transparently fall back to direct python_runner.py spawn.
        if (!ws.hasHandledAnyJob) {
          executeDirectSpawn(payload, runnerPayload, {
            timeLimitMs,
            spawnTimeoutMs,
            totalTests,
          }).then(resolve);
          return;
        }

        resolve({
          status: 'RUNTIME_ERROR',
          executionTimeMs: 0,
          peakMemoryBytes: 0,
          userStdout: '',
          totalTests,
          passedTests: 0,
          failedTestCase: null,
          error: crashMsg,
          stackTrace: ws.stderrBuffer || null,
        });
      },
    };

    const timeoutHandle = setTimeout(() => {
      if (settled) return;
      settled = true;
      job.settled = true;
      job.timedOut = true;
      if (ws.activeJob === job) {
        ws.activeJob = null;
      }

      if (process.platform !== 'win32' && job.childPid) {
        killPidAsync(job.childPid);
        ws.hasHandledAnyJob = true;
        ws.jobsCompleted += 1;
        scheduleIdleCleanup(ws);
      } else {
        terminateWorker(ws);
      }

      resolve({
        status: 'TIME_LIMIT_EXCEEDED',
        executionTimeMs: timeLimitMs,
        peakMemoryBytes: 0,
        userStdout: '',
        totalTests,
        passedTests: 0,
        failedTestCase: null,
        error: `Time Limit Exceeded: Process terminated after exceeding ${timeLimitMs}ms ceiling.`,
        stackTrace: null,
      });
    }, spawnTimeoutMs);

    ws.activeJob = job;

    try {
      ws.proc.stdin.write(JSON.stringify({ id: reqId, payload: runnerPayload }) + '\n');
    } catch {
      terminateWorker(ws);
      if (!settled) {
        settled = true;
        job.settled = true;
        clearTimeout(timeoutHandle);
        executeDirectSpawn(payload, runnerPayload, {
          timeLimitMs,
          spawnTimeoutMs,
          totalTests,
        }).then(resolve);
      }
    }
  });
}

/**
 * Executes a Python DSA / Pandas / REST / FastAPI payload inside an isolated sandbox
 * serialized by sandboxMutex, using a persistent warm worker with POSIX fork isolation
 * (or Windows warm-module hygiene + recycling) and direct-spawn fallback.
 */
export function executePythonSandbox(payload) {
  return sandboxMutex.runExclusive(() => {
    const runNonce = crypto.randomBytes(16).toString('hex');
    const executionMode = payload.executionMode || 'function';
    const timeLimitMs = Number(payload.timeLimitMs) || 2000;
    const defaultHeavyGrace = Number(process.env.PYTHON_IMPORT_GRACE_MS) || 5000;
    const importGraceMs = HEAVY_IMPORT_MODES.has(executionMode) ? defaultHeavyGrace : 1000;
    const spawnTimeoutMs = Number(payload.spawnTimeoutMs) || timeLimitMs + importGraceMs;
    const totalTests = Array.isArray(payload.testCases) ? payload.testCases.length : 0;

    const runnerPayload = {
      ...payload,
      executionMode,
      runNonce,
      timeLimitMs,
    };

    return executeViaWorker(payload, runnerPayload, {
      timeLimitMs,
      spawnTimeoutMs,
      totalTests,
    });
  });
}
