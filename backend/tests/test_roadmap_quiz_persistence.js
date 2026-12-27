import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../db.js';
import { createApp } from '../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CURRICULUM_DIR = path.resolve(__dirname, '../curriculum');

function loadJsonIfExists(filename) {
  const p = path.join(CURRICULUM_DIR, filename);
  if (!fs.existsSync(p)) return [];
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-roadmap-quiz-'));
  const prevWriteKey = process.env.ARENA_WRITE_KEY;
  const prevCorsOrigin = process.env.CORS_ORIGIN;

  // Seed 11 real SQL solves + 1 test-harness entry in tmpDir before starting app
  const sqlSeedIds = [
    'nulls-1',
    'nulls-2',
    'nulls-3',
    'exists-1',
    'exists-2',
    'rounding-1',
    'rounding-2',
    'joins-1',
    'joins-2',
    'joins-3',
    'dates-1',
  ];
  const logsDir = path.join(tmpDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const seededLines = [
    ...sqlSeedIds.map((id, idx) =>
      JSON.stringify({
        timestamp: `2026-12-12 10:0${idx}:00`,
        arena: 'sql',
        problemId: id,
        problemTitle: id,
        status: 'ACCEPTED',
        executionTimeMs: 12 + idx,
        query: 'SELECT 1;',
        rowCount: 1,
      })
    ),
    JSON.stringify({
      timestamp: '2026-12-12 11:00:00',
      arena: 'sql',
      problemId: 'test-harness',
      problemTitle: 'QA Harness Probe',
      status: 'ACCEPTED',
      executionTimeMs: 5,
      query: 'SELECT 1;',
      rowCount: 1,
    }),
  ];
  fs.writeFileSync(path.join(logsDir, 'sql_submissions.jsonl'), seededLines.join('\n') + '\n', 'utf8');

  const OWNER_KEY = 'owner-secret-key-2027';
  process.env.ARENA_WRITE_KEY = OWNER_KEY;
  process.env.CORS_ORIGIN = 'https://*.vercel.app,https://unified-arena.example.com';

  const app = createApp({
    rateLimitMax: 100,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. CORS wildcard & health check
    const corsVercel = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://unified-arena-preview.vercel.app' },
    });
    assert.equal(corsVercel.status, 200, 'Configured wildcard Vercel origin must be allowed');
    const healthJson = await corsVercel.json();
    assert.equal(healthJson.writeProtected, true);

    const corsEvil = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-vercel.app.attacker.com' },
    });
    assert.equal(corsEvil.status, 403, 'Non-matching origin must be rejected with 403');
    console.log('[PASS] CORS_ORIGIN wildcard & writeProtected health flag verified');

    // 2. test-harness exclusion (11/36 baseline)
    const telInit = await (await fetch(`${baseUrl}/api/telemetry`)).json();
    assert.equal(telInit.byArena.sql.solvedCount, 11, 'Expected exact 11/36 SQL solved (test-harness excluded)');
    assert.equal(telInit.solvedProblems.includes('test-harness'), false, 'test-harness must be excluded');
    console.log('[PASS] test-harness exclusion verified (11/36 SQL baseline)');

    // 3. ARENA_WRITE_KEY 401 enforcement & visitor mode isolation
    const stateVisitor = await (await fetch(`${baseUrl}/api/progress/state`)).json();
    assert.equal(stateVisitor.writeProtected, true);
    assert.equal(stateVisitor.accessMode, 'visitor');

    const stateOwner = await (
      await fetch(`${baseUrl}/api/progress/state`, {
        headers: { 'X-Arena-Key': OWNER_KEY },
      })
    ).json();
    assert.equal(stateOwner.accessMode, 'owner');

    const reload401 = await fetch(`${baseUrl}/api/curriculum/reload`, { method: 'POST' });
    assert.equal(reload401.status, 401);

    const milestone401 = await fetch(`${baseUrl}/api/roadmap/milestone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ milestoneId: 'hr-sql-basic', status: 'completed' }),
    });
    assert.equal(milestone401.status, 401);

    const session401 = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionDate: '2027-01-04', studyMinutes: 90 }),
    });
    assert.equal(session401.status, 401);

    const sync401 = await fetch(`${baseUrl}/api/progress/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: 'nulls-1', patternNote: 'x' }),
    });
    assert.equal(sync401.status, 401);

    // Visitor POST /api/submit executes but does NOT persist
    const dsaProblems = loadJsonIfExists('dsa_problems.json');
    const twoSum = dsaProblems.find((p) => p.id === 'two-sum') || dsaProblems[0];
    const visitorSubmitRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: twoSum.id, code: twoSum.referenceSolution }),
    });
    assert.equal(visitorSubmitRes.status, 200);
    const visitorSubmitJson = await visitorSubmitRes.json();
    assert.equal(visitorSubmitJson.status, 'ACCEPTED');
    assert.equal(visitorSubmitJson.persisted, false);
    assert.equal(visitorSubmitJson.accessMode, 'visitor');

    const telAfterVisitor = await (await fetch(`${baseUrl}/api/telemetry`)).json();
    assert.equal(telAfterVisitor.byArena.dsa.solvedCount, 0, 'Visitor submit must NOT persist to DSA telemetry');
    console.log('[PASS] ARENA_WRITE_KEY 401 enforcement & visitor-mode execution isolation verified');

    // 4. Owner unlock via X-Arena-Key on /api/submit
    const ownerSubmitRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({ problemId: twoSum.id, code: twoSum.referenceSolution }),
    });
    assert.equal(ownerSubmitRes.status, 200);
    const ownerSubmitJson = await ownerSubmitRes.json();
    assert.equal(ownerSubmitJson.status, 'ACCEPTED');
    assert.equal(ownerSubmitJson.persisted, true);
    assert.equal(ownerSubmitJson.accessMode, 'owner');

    const telAfterOwner = await (await fetch(`${baseUrl}/api/telemetry`)).json();
    assert.equal(telAfterOwner.byArena.dsa.solvedCount, 1);
    console.log('[PASS] Owner unlock via X-Arena-Key persisted coding submission');

    // 5. Quizzes: secret stripping, filtering, single_choice & multi_select grading, visitor vs owner persistence
    const sdQuizzesRaw = loadJsonIfExists('sd_quizzes.json');
    const gcpQuizzesRaw = loadJsonIfExists('gcp_de_quizzes.json');
    const allQuizzesRaw = [...sdQuizzesRaw, ...gcpQuizzesRaw];
    assert.ok(sdQuizzesRaw.length >= 40, `Expected >= 40 sd_quizzes, got ${sdQuizzesRaw.length}`);
    assert.ok(gcpQuizzesRaw.length >= 40, `Expected >= 40 gcp_de_quizzes, got ${gcpQuizzesRaw.length}`);

    const sdQuizzesApi = await (await fetch(`${baseUrl}/api/quizzes?arena=system-design`)).json();
    assert.equal(sdQuizzesApi.length, sdQuizzesRaw.length);
    for (const q of sdQuizzesApi) {
      assert.equal('correctOptionIds' in q, false, `${q.id} leaked correctOptionIds`);
      assert.equal('explanation' in q, false, `${q.id} leaked explanation`);
      assert.equal(q.attempted, false);
    }

    const hardGcpApi = await (
      await fetch(`${baseUrl}/api/quizzes?arena=gcp-de&difficulty=Hard`)
    ).json();
    assert.ok(hardGcpApi.length > 0, 'Expected Hard GCP DE quiz questions');
    for (const q of hardGcpApi) {
      assert.equal(q.difficulty, 'Hard');
      assert.equal(q.arena, 'gcp-de');
    }

    // Invalid quiz submission -> 400 / 404
    const quiz400 = await fetch(`${baseUrl}/api/quiz/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: sdQuizzesRaw[0].id, selectedOptionIds: [] }),
    });
    assert.equal(quiz400.status, 400);

    const quiz404 = await fetch(`${baseUrl}/api/quiz/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: 'non-existent-quiz-id', selectedOptionIds: ['A'] }),
    });
    assert.equal(quiz404.status, 404);

    // Find a single_choice and a multi_select question
    const singleQ = allQuizzesRaw.find((q) => q.type === 'single_choice') || allQuizzesRaw[0];
    const multiQ = allQuizzesRaw.find((q) => q.type === 'multi_select' && q.correctOptionIds.length >= 2);
    assert.ok(singleQ, 'Expected at least 1 single_choice quiz question');
    assert.ok(multiQ, 'Expected at least 1 multi_select quiz question with >= 2 correct options');

    const wrongSingleOpt = singleQ.options.find((o) => !singleQ.correctOptionIds.includes(o.id)).id;

    // Visitor submit (wrong answer) -> graded but persisted: false
    const visitorQuizRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: singleQ.id,
          selectedOptionIds: [wrongSingleOpt],
        }),
      })
    ).json();
    assert.equal(visitorQuizRes.isCorrect, false);
    assert.deepEqual(visitorQuizRes.correctOptionIds, singleQ.correctOptionIds);
    assert.ok(visitorQuizRes.explanation.length > 0);
    assert.equal(visitorQuizRes.persisted, false);
    assert.equal(visitorQuizRes.accessMode, 'visitor');

    // Confirm visitor attempt did NOT persist
    const afterVisitorQ = (
      await (await fetch(`${baseUrl}/api/quizzes?arena=${singleQ.arena}`)).json()
    ).find((q) => q.id === singleQ.id);
    assert.equal(afterVisitorQ.attempted, false);

    // Owner submit single_choice (correct)
    const ownerSingleRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': OWNER_KEY,
        },
        body: JSON.stringify({
          questionId: singleQ.id,
          selectedOptionIds: singleQ.correctOptionIds,
          notes: 'Reviewed partition cap',
        }),
      })
    ).json();
    assert.equal(ownerSingleRes.isCorrect, true);
    assert.equal(ownerSingleRes.persisted, true);
    assert.equal(ownerSingleRes.scoreSummary.correct, 1);

    // Owner submit multi_select: partial selection must fail; exact set (reversed order) must pass
    const partialRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': OWNER_KEY,
        },
        body: JSON.stringify({
          questionId: multiQ.id,
          selectedOptionIds: [multiQ.correctOptionIds[0]],
        }),
      })
    ).json();
    assert.equal(partialRes.isCorrect, false, 'Partial multi_select must be graded false');

    const exactMultiRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': OWNER_KEY,
        },
        body: JSON.stringify({
          questionId: multiQ.id,
          selectedOptionIds: [...multiQ.correctOptionIds].reverse(),
        }),
      })
    ).json();
    assert.equal(exactMultiRes.isCorrect, true, 'Exact set match (any order) must pass');
    assert.equal(exactMultiRes.persisted, true);

    const persistedMultiQ = (
      await (await fetch(`${baseUrl}/api/quizzes?arena=${multiQ.arena}`)).json()
    ).find((q) => q.id === multiQ.id);
    assert.equal(persistedMultiQ.attempted, true);
    assert.equal(persistedMultiQ.lastCorrect, true);
    console.log('[PASS] Quiz grading (single_choice + multi_select), secret stripping & persistence verified');

    // 6. Roadmap & Milestone persistence
    const msUpdateRes = await fetch(`${baseUrl}/api/roadmap/milestone`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({
        milestoneId: 'hr-sql-basic',
        status: 'completed',
        evidenceNote: 'https://www.hackerrank.com/certificates/sample-basic',
      }),
    });
    assert.equal(msUpdateRes.status, 200);
    const msUpdateJson = await msUpdateRes.json();
    assert.equal(msUpdateJson.ok, true);
    assert.equal(msUpdateJson.milestone.status, 'completed');

    const roadmapAfter = await (await fetch(`${baseUrl}/api/roadmap`)).json();
    const sqlPhase = roadmapAfter.phases.find((p) => p.arena === 'sql');
    assert.equal(sqlPhase.completedCount, 11);
    const hrBasicMs = sqlPhase.milestones.find((m) => m.id === 'hr-sql-basic');
    assert.equal(hrBasicMs.status, 'completed');
    assert.equal(hrBasicMs.evidenceNote, 'https://www.hackerrank.com/certificates/sample-basic');
    console.log('[PASS] GET /api/roadmap & POST /api/roadmap/milestone persistence verified');

    // 7. Daily Sessions & Progress Sync (Patrón & Insight notes + exercisesCompleted create/edit)
    const sessRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({
        sessionDate: '2027-01-05',
        completedBlocks: ['tue-uopeople-am', 'tue-arena-lunch'],
        studyMinutes: 110,
        exercisesCompleted: 4,
        energyRating: 5,
        sessionNotes: 'Completed Window Functions + UoPeople reading',
      }),
    });
    assert.equal(sessRes.status, 200);

    const sessionsGet = await (await fetch(`${baseUrl}/api/sessions`)).json();
    assert.equal(sessionsGet.sessions.length, 1);
    assert.equal(sessionsGet.sessions[0].sessionDate, '2027-01-05');
    assert.equal(sessionsGet.sessions[0].studyMinutes, 110);
    assert.equal(sessionsGet.sessions[0].exercisesCompleted, 4);

    // Edit/update existing session on same date
    const sessEditRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({
        sessionDate: '2027-01-05',
        completedBlocks: ['tue-uopeople-am', 'tue-arena-lunch', 'tue-study-pm'],
        studyMinutes: 135,
        exercisesCompleted: 6,
        energyRating: 4,
        sessionNotes: 'Updated: Completed 6 Window Function exercises',
      }),
    });
    assert.equal(sessEditRes.status, 200);
    const sessionsAfterEdit = await (await fetch(`${baseUrl}/api/sessions`)).json();
    assert.equal(sessionsAfterEdit.sessions.length, 1);
    assert.equal(sessionsAfterEdit.sessions[0].studyMinutes, 135);
    assert.equal(sessionsAfterEdit.sessions[0].exercisesCompleted, 6);
    assert.equal(sessionsAfterEdit.sessions[0].energyRating, 4);

    const syncRes = await fetch(`${baseUrl}/api/progress/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({
        problemId: 'nulls-1',
        arena: 'sql',
        topicId: 'nulls',
        status: 'ACCEPTED',
        lastCode: 'SELECT e.name, b.bonus FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId WHERE b.bonus < 1000 OR b.bonus IS NULL;',
        patternNote: 'LEFT JOIN + IS NULL (3VL)',
        insightNote: 'Preserve unmatched employees because NULL < 1000 evaluates to UNKNOWN.',
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncJson = await syncRes.json();
    assert.equal(syncJson.ok, true);
    assert.equal(syncJson.persisted, true);

    const stateAfterSync = await (await fetch(`${baseUrl}/api/progress/state`)).json();
    assert.equal(stateAfterSync.problems['nulls-1'].patternNote, 'LEFT JOIN + IS NULL (3VL)');
    assert.equal(stateAfterSync.milestones['hr-sql-basic'].status, 'completed');
    console.log('[PASS] /api/sessions & /api/progress/sync persistence verified');

    // 8. Bitácora Export (Markdown & JSON)
    const mdRes = await fetch(`${baseUrl}/api/export/bitacora?format=md`);
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('LEFT JOIN + IS NULL (3VL)'));
    assert.ok(mdText.includes('Preserve unmatched employees'));
    assert.ok(mdText.includes('2027-01-05'));
    assert.equal(mdText.includes('test-harness'), false, 'Bitácora export must exclude test-harness');

    const jsonRes = await fetch(`${baseUrl}/api/export/bitacora?format=json`);
    assert.equal(jsonRes.status, 200);
    const jsonData = await jsonRes.json();
    assert.equal(jsonData.summary.totalCodingSolved, 12); // 11 SQL + 1 DSA
    assert.equal(jsonData.byArena.sql.solved, 11);
    assert.equal(jsonData.byArena.dsa.solved, 1);
    assert.equal(
      jsonData.solvedEntries.some((e) => e.problemId === 'test-harness'),
      false
    );
    console.log('[PASS] /api/export/bitacora?format=md|json verified');

    // 9. Ordered Module Flow: GET /api/modules/:arena/:topicId/flow, POST /api/modules/progress,
    //    and video / post_exercise quiz isolation (NO double-counting into 40/30/40 arena totals)
    const videoQuizzesRaw = loadJsonIfExists('module_video_quizzes.json');
    const postQuizzesRaw = loadJsonIfExists('post_exercise_quizzes.json');
    assert.ok(videoQuizzesRaw.length >= 124, `Expected >= 124 video quizzes, got ${videoQuizzesRaw.length}`);
    assert.ok(postQuizzesRaw.length >= 238, `Expected >= 238 post_exercise quizzes, got ${postQuizzesRaw.length}`);

    // Snapshot pre-mini-quiz arena totals across roadmap, progress/state, and telemetry
    const preRoadmap = await (await fetch(`${baseUrl}/api/roadmap`)).json();
    const preState = await (await fetch(`${baseUrl}/api/progress/state`)).json();
    const preTel = await (await fetch(`${baseUrl}/api/telemetry`)).json();
    const preArenaCounts = {};
    for (const qa of ['system-design', 'data-eng', 'gcp-de']) {
      preArenaCounts[qa] = {
        roadmapCompleted: preRoadmap.phases.find((p) => p.arena === qa).completedCount,
        telemetryCorrect: preTel.byArena[qa].correctCount,
        telemetryTotal: preTel.byArena[qa].totalQuestions,
      };
    }
    const preArenaQuizAttemptCount = preState.quizAttempts.length;

    // 9a. GET /api/modules/:arena/:topicId/flow (initial flags + secret stripping)
    const deTopics = loadJsonIfExists('de_topics.json');
    const deTopicId = deTopics[0].id;
    const flowInitRes = await fetch(`${baseUrl}/api/modules/data-eng/${deTopicId}/flow`);
    assert.equal(flowInitRes.status, 200);
    const flowInit = await flowInitRes.json();
    assert.equal(flowInit.arena, 'data-eng');
    assert.equal(flowInit.topicId, deTopicId);
    assert.equal(flowInit.readingCompleted, false);
    assert.equal(flowInit.videoCompleted, false);
    assert.ok(Array.isArray(flowInit.videoMiniQuizzes) && flowInit.videoMiniQuizzes.length >= 2);
    for (const vq of flowInit.videoMiniQuizzes) {
      assert.equal('correctOptionIds' in vq, false, `flow leaked correctOptionIds on ${vq.id}`);
      assert.equal('explanation' in vq, false, `flow leaked explanation on ${vq.id}`);
    }
    const postEntries = Object.values(flowInit.postExerciseQuizzes || {});
    assert.ok(postEntries.length >= 1, 'flow must include postExerciseQuizzes for module');
    for (const pq of postEntries) {
      assert.equal('correctOptionIds' in pq, false, `flow leaked correctOptionIds on ${pq.id}`);
      assert.equal('explanation' in pq, false, `flow leaked explanation on ${pq.id}`);
    }

    const flow404 = await fetch(`${baseUrl}/api/modules/data-eng/non-existent-topic/flow`);
    assert.equal(flow404.status, 404);

    // 9b. POST /api/modules/progress (401 Visitor vs 200 Owner + persisted)
    const modProg401 = await fetch(`${baseUrl}/api/modules/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ arena: 'data-eng', topicId: deTopicId, readingCompleted: true }),
    });
    assert.equal(modProg401.status, 401, 'POST /api/modules/progress must return 401 in Visitor mode');

    const modProg200 = await fetch(`${baseUrl}/api/modules/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Arena-Key': OWNER_KEY,
      },
      body: JSON.stringify({
        arena: 'data-eng',
        topicId: deTopicId,
        readingCompleted: true,
        videoCompleted: true,
      }),
    });
    assert.equal(modProg200.status, 200);
    const modProgJson = await modProg200.json();
    assert.equal(modProgJson.ok, true);
    assert.equal(modProgJson.persisted, true);
    assert.equal(modProgJson.progress.readingCompleted, true);
    assert.equal(modProgJson.progress.videoCompleted, true);

    const flowAfterProg = await (
      await fetch(`${baseUrl}/api/modules/data-eng/${deTopicId}/flow`)
    ).json();
    assert.equal(flowAfterProg.readingCompleted, true);
    assert.equal(flowAfterProg.videoCompleted, true);

    // 9c. POST /api/quiz/submit with quizKind: 'video' & 'post_exercise' (Visitor vs Owner + scoped scoreSummary)
    const deVideoQ = videoQuizzesRaw.find((q) => q.arena === 'data-eng' && q.topicId === deTopicId);
    const dePostQ = postQuizzesRaw.find((q) => q.arena === 'data-eng' && q.topicId === deTopicId);
    const sdVideoQ = videoQuizzesRaw.find((q) => q.arena === 'system-design');
    const gcpPostQ = postQuizzesRaw.find((q) => q.arena === 'gcp-de');
    const sqlVideoQ = videoQuizzesRaw.find((q) => q.arena === 'sql' && q.topicId === 'nulls');
    const sqlPostQ = postQuizzesRaw.find((q) => q.arena === 'sql' && q.parentId === 'nulls-1');
    assert.ok(deVideoQ && dePostQ && sdVideoQ && gcpPostQ && sqlVideoQ && sqlPostQ);

    // Visitor submit for video mini-quiz -> graded but NOT persisted
    const visitorVidRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: deVideoQ.id,
          quizKind: 'video',
          selectedOptionIds: deVideoQ.correctOptionIds,
        }),
      })
    ).json();
    assert.equal(visitorVidRes.isCorrect, true);
    assert.equal(visitorVidRes.quizKind, 'video');
    assert.equal(visitorVidRes.persisted, false);
    assert.equal(visitorVidRes.accessMode, 'visitor');

    const flowStillUnpersisted = await (
      await fetch(`${baseUrl}/api/modules/data-eng/${deTopicId}/flow`)
    ).json();
    assert.equal(flowStillUnpersisted.videoQuizPassedIds.includes(deVideoQ.id), false);

    // Owner submits for video & post_exercise across data-eng, system-design, gcp-de, sql
    const deTopicVideoTotal = videoQuizzesRaw.filter(
      (q) => q.arena === 'data-eng' && q.topicId === deTopicId
    ).length;
    const ownerVidRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': OWNER_KEY,
        },
        body: JSON.stringify({
          questionId: deVideoQ.id,
          quizKind: 'video',
          selectedOptionIds: deVideoQ.correctOptionIds,
        }),
      })
    ).json();
    assert.equal(ownerVidRes.isCorrect, true);
    assert.equal(ownerVidRes.persisted, true);
    assert.equal(ownerVidRes.quizKind, 'video');
    assert.equal(ownerVidRes.scoreSummary.correct, 1);
    assert.equal(ownerVidRes.scoreSummary.total, deTopicVideoTotal);

    const ownerPostRes = await (
      await fetch(`${baseUrl}/api/quiz/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': OWNER_KEY,
        },
        body: JSON.stringify({
          questionId: dePostQ.id,
          quizKind: 'post_exercise',
          selectedOptionIds: dePostQ.correctOptionIds,
        }),
      })
    ).json();
    assert.equal(ownerPostRes.isCorrect, true);
    assert.equal(ownerPostRes.persisted, true);
    assert.equal(ownerPostRes.quizKind, 'post_exercise');
    assert.equal(ownerPostRes.parentId, dePostQ.parentId);
    assert.equal(ownerPostRes.scoreSummary.correct, 1);
    assert.equal(
      ownerPostRes.scoreSummary.total,
      postQuizzesRaw.filter((q) => q.arena === 'data-eng' && q.parentId === dePostQ.parentId).length
    );

    for (const extraMini of [sdVideoQ, gcpPostQ, sqlVideoQ, sqlPostQ]) {
      const extraRes = await (
        await fetch(`${baseUrl}/api/quiz/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Arena-Key': OWNER_KEY,
          },
          body: JSON.stringify({
            questionId: extraMini.id,
            quizKind: extraMini.quizKind,
            selectedOptionIds: extraMini.correctOptionIds,
          }),
        })
      ).json();
      assert.equal(extraRes.isCorrect, true);
      assert.equal(extraRes.persisted, true);
    }

    const flowAfterQuizzes = await (
      await fetch(`${baseUrl}/api/modules/data-eng/${deTopicId}/flow`)
    ).json();
    assert.ok(flowAfterQuizzes.videoQuizPassedIds.includes(deVideoQ.id));
    assert.ok(flowAfterQuizzes.postQuizPassedIds.includes(dePostQ.id));

    // 9d. STRICT ANTI-DOUBLE-COUNTING VERIFICATION across /api/roadmap, /api/progress/state, /api/telemetry
    const postRoadmap = await (await fetch(`${baseUrl}/api/roadmap`)).json();
    const postState = await (await fetch(`${baseUrl}/api/progress/state`)).json();
    const postTel = await (await fetch(`${baseUrl}/api/telemetry`)).json();

    const expectedTotals = { 'system-design': 40, 'data-eng': 30, 'gcp-de': 40 };
    for (const qa of ['system-design', 'data-eng', 'gcp-de']) {
      const phaseAfter = postRoadmap.phases.find((p) => p.arena === qa);
      assert.equal(
        phaseAfter.completedCount,
        preArenaCounts[qa].roadmapCompleted,
        `GET /api/roadmap ${qa} completedCount inflated by video/post_exercise mini-quizzes!`
      );
      assert.equal(phaseAfter.targetCount, expectedTotals[qa]);
      assert.equal(
        postTel.byArena[qa].correctCount,
        preArenaCounts[qa].telemetryCorrect,
        `GET /api/telemetry ${qa} correctCount inflated by video/post_exercise mini-quizzes!`
      );
      assert.equal(postTel.byArena[qa].totalQuestions, expectedTotals[qa]);
    }

    // Verify module flow counters in /api/roadmap & /api/telemetry updated without touching arena totals
    const dePhaseAfter = postRoadmap.phases.find((p) => p.arena === 'data-eng');
    const deModAfter = dePhaseAfter.modules.find((m) => m.topicId === deTopicId);
    assert.equal(deModAfter.readingCompleted, true);
    assert.equal(deModAfter.videoCompleted, true);
    assert.equal(deModAfter.videoQuizPassedCount, 1);
    assert.equal(deModAfter.postQuizPassedCount, 1);
    assert.equal(postTel.byArena.sql.solvedCount, 11, 'SQL solvedCount must remain 11 (mini-quizzes isolated)');
    assert.equal(postTel.byArena['data-eng'].readingDone, 1);
    assert.equal(postTel.byArena['data-eng'].videoDone, 1);

    // /api/progress/state quizAttempts must strictly stay arena-only
    assert.equal(
      postState.quizAttempts.length,
      preArenaQuizAttemptCount,
      'GET /api/progress/state quizAttempts must not include video/post_exercise attempts'
    );
    assert.ok(postState.quizAttempts.every((a) => (a.quizKind || 'arena') === 'arena'));
    assert.equal(postState.videoQuizAttempts.length, 3);
    assert.equal(postState.postExerciseQuizAttempts.length, 3);
    console.log(
      '[PASS] Ordered module flow, progress gate (401/200), scoped mini-quiz persistence & zero double-counting verified'
    );

    console.log('\nALL ROADMAP, QUIZ, WRITE-GATE & PERSISTENCE TESTS PASSED!');
  } finally {
    if (prevWriteKey === undefined) delete process.env.ARENA_WRITE_KEY;
    else process.env.ARENA_WRITE_KEY = prevWriteKey;
    if (prevCorsOrigin === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = prevCorsOrigin;

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
