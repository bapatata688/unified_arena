#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../backend/db.js';
import { findProblemById } from '../backend/curriculum/loader.js';
import {
  validateDataEngArena,
  validateDataEngTopics,
  validateGcpDeArena,
  validateGcpDeTopics,
  validateRoadmapAndRoutine,
  validateSystemDesignArena,
  validateSystemDesignTopics,
} from './validators/validate_curriculum_ext.js';
import { validateAllDsaProblems, validateDsaProblem, validateDsaTopics } from './validators/validate_dsa.js';
import { validateAllSqlProblems, validateSqlProblem, validateSqlTopics } from './validators/validate_sql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] || 'help';
  let arena = 'all';
  let positional = null;

  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--arena' && args[i + 1]) {
      arena = args[++i];
    } else if (args[i].startsWith('--arena=')) {
      arena = args[i].split('=')[1];
    } else if (!positional) {
      positional = args[i];
    }
  }
  return { command, arena, positional };
}

function runPythonValidator(scriptName, extraArgs = []) {
  const scriptPath = path.join(__dirname, 'validators', scriptName);
  const res = spawnSync(PYTHON_BIN, [scriptPath, ...extraArgs], {
    stdio: 'inherit',
  });
  return res.status === 0;
}

async function runArenaValidation(arena, { topicsOnly = false } = {}) {
  if (arena === 'sql') {
    const t = validateSqlTopics();
    if (topicsOnly) return t.success;
    const p = await validateAllSqlProblems();
    return t.success && p.success;
  }
  if (arena === 'dsa') {
    const t = validateDsaTopics();
    if (topicsOnly) return t.success;
    const p = await validateAllDsaProblems();
    return t.success && p.success;
  }
  if (arena === 'pandas') {
    return runPythonValidator('validate_pandas.py', topicsOnly ? ['--lint-topics-only'] : []);
  }
  if (arena === 'backend') {
    return runPythonValidator('validate_backend.py', topicsOnly ? ['--lint-topics-only'] : []);
  }
  if (arena === 'system-design') {
    if (topicsOnly) return validateSystemDesignTopics().success;
    return validateSystemDesignArena({ topicsOnly: false });
  }
  if (arena === 'data-eng') {
    if (topicsOnly) return validateDataEngTopics().success;
    return validateDataEngArena({ topicsOnly: false });
  }
  if (arena === 'gcp-de') {
    if (topicsOnly) return validateGcpDeTopics().success;
    return validateGcpDeArena({ topicsOnly: false });
  }
  if (arena === 'roadmap') {
    if (topicsOnly) return true;
    return validateRoadmapAndRoutine();
  }
  throw new Error(
    `Unknown arena '${arena}'. Expected sql | dsa | pandas | backend | system-design | data-eng | gcp-de | roadmap | all.`
  );
}

async function main() {
  const { command, arena, positional } = parseArgs(process.argv);
  const allArenasForTopics = ['sql', 'dsa', 'pandas', 'backend', 'system-design', 'data-eng', 'gcp-de'];
  const allTargetsForValidate = [
    'sql',
    'dsa',
    'pandas',
    'backend',
    'system-design',
    'data-eng',
    'gcp-de',
    'roadmap',
  ];

  try {
    switch (command) {
      case 'lint-topics': {
        const targetArenas = arena === 'all' ? allArenasForTopics : [arena];
        let ok = true;
        for (const a of targetArenas) {
          const passed = await runArenaValidation(a, { topicsOnly: true });
          if (!passed) ok = false;
        }
        process.exit(ok ? 0 : 1);
      }

      case 'test-problem': {
        if (!positional) {
          console.error('Error: Specify a problem ID. Example: node harness/cli.js test-problem two-sum');
          process.exit(1);
        }
        const prob = findProblemById(positional);
        if (!prob) {
          console.error(`Error: Problem '${positional}' not found.`);
          process.exit(1);
        }
        let ok = false;
        if (prob.arena === 'sql') {
          const r = await validateSqlProblem(prob, { checkAdversarialEmpty: true });
          ok = r.success;
          if (ok) console.log(`[PASS] [SQL] ${prob.id}`);
          else console.error(`[FAIL] [SQL] ${prob.id}:`, r.errors);
        } else if (prob.arena === 'dsa') {
          const r = await validateDsaProblem(prob);
          ok = r.success;
        } else if (prob.arena === 'pandas') {
          ok = runPythonValidator('validate_pandas.py', ['--problem', prob.id]);
        } else if (prob.arena === 'backend') {
          ok = runPythonValidator('validate_backend.py', ['--problem', prob.id]);
        }
        process.exit(ok ? 0 : 1);
      }

      case 'validate-all': {
        const targetArenas = arena === 'all' ? allTargetsForValidate : [arena];
        console.log('\n================================================================');
        console.log(`UNIFIED ARENA VALIDATION HARNESS (--arena ${arena})`);
        console.log('================================================================\n');
        let allPassed = true;
        const summary = {};
        for (const a of targetArenas) {
          console.log(`\n--- Validating Arena: ${a.toUpperCase()} ---`);
          const passed = await runArenaValidation(a, { topicsOnly: false });
          summary[a] = passed;
          if (!passed) allPassed = false;
        }

        console.log('\n================================================================');
        console.log('CONSOLIDATED HARNESS SUMMARY');
        for (const [k, v] of Object.entries(summary)) {
          console.log(`• ${k.toUpperCase().padEnd(15)}: ${v ? 'APPROVED' : 'FAILED'}`);
        }
        console.log('================================================================\n');
        process.exit(allPassed ? 0 : 1);
      }

      default: {
        console.log(`
Unified Arena Harness CLI:
  node harness/cli.js validate-all [--arena sql|dsa|pandas|backend|system-design|data-eng|gcp-de|roadmap|all]
  node harness/cli.js lint-topics  [--arena sql|dsa|pandas|backend|system-design|data-eng|gcp-de|all]
  node harness/cli.js test-problem <problemId>
        `);
        process.exit(0);
      }
    }
  } finally {
    try {
      await pool.end();
    } catch (_) {}
  }
}

main().catch((err) => {
  console.error('Harness CLI Error:', err);
  process.exit(1);
});
