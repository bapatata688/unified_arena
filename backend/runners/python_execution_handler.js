import { spawn, exec } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sandboxMutex } from './sandbox_mutex.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_RUNNER_PATH = path.join(__dirname, 'python_runner.py');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';

const HEAVY_IMPORT_MODES = new Set(['pandas', 'rest_client', 'fastapi_app']);

/**
 * Terminates the child process and all descendant processes on Windows (/T) or Unix.
 */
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

/**
 * Executes a Python DSA / Pandas / REST / FastAPI payload inside an isolated child process
 * serialized by sandboxMutex, with separated import grace vs user-code timeLimitMs.
 */
export function executePythonSandbox(payload) {
  return sandboxMutex.runExclusive(() => {
    return new Promise((resolve) => {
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
          finalize(parsed);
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

      child.stdin.write(JSON.stringify(runnerPayload));
      child.stdin.end();
    });
  });
}
