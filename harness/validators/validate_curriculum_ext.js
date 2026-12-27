import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const CURRICULUM_DIR = path.join(REPO_ROOT, 'backend', 'curriculum');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';

const REQUIRED_EXT_SECTIONS = [
  '## 1. Fundamentos Teóricos y Modelo Arquitectónico',
  '## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode',
  '## 3. Comportamiento Interno, Trade-offs y Cálculos de Capacidad',
  '## 4. Patrones de Producción y Modismos Canónicos',
  '## 5. Antipatrones Reales de Producción y Escenarios de Falla',
  '## 6. Heurísticas Avanzadas para Entrevistas FAANG y Certificación',
];

const VALID_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const VALID_QUIZ_TYPES = new Set(['single_choice', 'multi_select']);
const VALID_VIDEO_LANGS = new Set(['en', 'es']);
const YOUTUBE_URL_RE = /^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}|youtu\.be\/[A-Za-z0-9_-]{11})(?:[&#?].*)?$/;

const ARENA_CURRICULUM_FILES = {
  sql: { topicsFile: 'sql_topics.json', itemsFile: 'sql_problems.json', kind: 'problem' },
  pandas: { topicsFile: 'pandas_topics.json', itemsFile: 'pandas_problems.json', kind: 'problem' },
  backend: { topicsFile: 'backend_topics.json', itemsFile: 'backend_problems.json', kind: 'problem' },
  dsa: { topicsFile: 'dsa_topics.json', itemsFile: 'dsa_problems.json', kind: 'problem' },
  'system-design': { topicsFile: 'sd_topics.json', itemsFile: 'sd_quizzes.json', kind: 'quiz' },
  'data-eng': { topicsFile: 'de_topics.json', itemsFile: 'de_quizzes.json', kind: 'quiz' },
  'gcp-de': { topicsFile: 'gcp_de_topics.json', itemsFile: 'gcp_de_quizzes.json', kind: 'quiz' },
};

function validateExtTopics(filename, arenaLabel, expectedCount = 8) {
  const filePath = path.join(CURRICULUM_DIR, filename);
  if (!fs.existsSync(filePath)) {
    console.error(`[FAIL] [${arenaLabel} Topics] Missing ${filePath}`);
    return { success: false, passedCount: 0, totalCount: 0, topicIds: new Set() };
  }

  let topics;
  try {
    topics = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`[FAIL] [${arenaLabel} Topics] Invalid JSON in ${filename}: ${err.message}`);
    return { success: false, passedCount: 0, totalCount: 0, topicIds: new Set() };
  }

  if (!Array.isArray(topics) || topics.length < expectedCount) {
    console.error(
      `[FAIL] [${arenaLabel} Topics] Expected at least ${expectedCount} topics, got ${Array.isArray(topics) ? topics.length : 0}`
    );
    return { success: false, passedCount: 0, totalCount: Array.isArray(topics) ? topics.length : 0, topicIds: new Set() };
  }

  let passedCount = 0;
  const topicIds = new Set();

  for (const topic of topics) {
    const errors = [];
    const md = topic.guideMarkdown || topic.guide || '';
    if (!topic.id || !topic.title) errors.push('Missing id or title');
    if (topic.id) topicIds.add(topic.id);

    for (const heading of REQUIRED_EXT_SECTIONS) {
      if (!md.includes(heading)) errors.push(`Missing section: "${heading}"`);
    }
    if (md.length < 5500) {
      errors.push(`Guide depth too short (${md.length} < 5500 chars)`);
    }
    if (!/[┌│─┼└►]/.test(md) && !/```(text|ascii)/.test(md)) {
      errors.push('Missing ASCII/Unicode box diagram');
    }

    if (errors.length === 0) {
      passedCount++;
      console.log(`[PASS] [${arenaLabel} Topic] ${String(topic.id).padEnd(32)} (${md.length} chars)`);
    } else {
      console.error(`[FAIL] [${arenaLabel} Topic] ${topic.id}: ${errors.join('; ')}`);
    }
  }

  return {
    success: passedCount === topics.length && topics.length >= expectedCount,
    passedCount,
    totalCount: topics.length,
    topicIds,
  };
}

function validateExtQuizzes(filename, expectedArena, validTopicIds, minQuestions = 40, minPerTopic = 5) {
  const filePath = path.join(CURRICULUM_DIR, filename);
  if (!fs.existsSync(filePath)) {
    console.error(`[FAIL] [${expectedArena} Quizzes] Missing ${filePath}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }

  let quizzes;
  try {
    quizzes = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`[FAIL] [${expectedArena} Quizzes] Invalid JSON in ${filename}: ${err.message}`);
    return { success: false, passedCount: 0, totalCount: 0 };
  }

  if (!Array.isArray(quizzes) || quizzes.length < minQuestions) {
    console.error(
      `[FAIL] [${expectedArena} Quizzes] Expected >= ${minQuestions} questions, got ${Array.isArray(quizzes) ? quizzes.length : 0}`
    );
    return { success: false, passedCount: 0, totalCount: Array.isArray(quizzes) ? quizzes.length : 0 };
  }

  const seenIds = new Set();
  const perTopicCounts = new Map();
  for (const tid of validTopicIds) perTopicCounts.set(tid, 0);

  let passedCount = 0;

  for (const q of quizzes) {
    const errors = [];
    if (!q.id || typeof q.id !== 'string') errors.push('Missing id');
    else if (seenIds.has(q.id)) errors.push(`Duplicate id '${q.id}'`);
    else seenIds.add(q.id);

    if (q.arena !== expectedArena) errors.push(`Invalid arena '${q.arena}' (expected '${expectedArena}')`);
    if (!q.topicId || (validTopicIds.size > 0 && !validTopicIds.has(q.topicId))) {
      errors.push(`Unknown topicId '${q.topicId}'`);
    } else {
      perTopicCounts.set(q.topicId, (perTopicCounts.get(q.topicId) || 0) + 1);
    }

    if (!VALID_DIFFICULTIES.has(q.difficulty)) errors.push(`Invalid difficulty '${q.difficulty}'`);
    if (!VALID_QUIZ_TYPES.has(q.type)) errors.push(`Invalid type '${q.type}'`);
    if (!q.scenario || typeof q.scenario !== 'string' || q.scenario.trim().length < 20) {
      errors.push('Missing or too short scenario');
    }
    if (!q.question || typeof q.question !== 'string' || q.question.trim().length < 10) {
      errors.push('Missing or too short question');
    }

    const optionIds = new Set();
    if (!Array.isArray(q.options) || q.options.length < 3) {
      errors.push('Options must have >= 3 choices');
    } else {
      for (const opt of q.options) {
        if (!opt?.id || !opt?.text) errors.push('Option missing id or text');
        else if (optionIds.has(opt.id)) errors.push(`Duplicate option id '${opt.id}'`);
        else optionIds.add(opt.id);
      }
    }

    if (!Array.isArray(q.correctOptionIds) || q.correctOptionIds.length === 0) {
      errors.push('correctOptionIds must be non-empty');
    } else {
      for (const cid of q.correctOptionIds) {
        if (!optionIds.has(cid)) errors.push(`correctOptionIds references missing option '${cid}'`);
      }
      if (q.type === 'single_choice' && q.correctOptionIds.length !== 1) {
        errors.push('single_choice must have exactly 1 correctOptionId');
      }
    }

    if (!q.explanation || typeof q.explanation !== 'string' || q.explanation.trim().length < 20) {
      errors.push('Missing or too short explanation');
    }
    if (!Array.isArray(q.certTracks) || q.certTracks.length === 0) {
      errors.push('Missing certTracks');
    }

    if (errors.length === 0) {
      passedCount++;
    } else {
      console.error(`[FAIL] [${expectedArena} Quiz] ${q.id || '(no-id)'}: ${errors.join('; ')}`);
    }
  }

  let topicCoverageOk = true;
  for (const [tid, cnt] of perTopicCounts.entries()) {
    if (cnt < minPerTopic) {
      console.error(`[FAIL] [${expectedArena} Quizzes] Topic '${tid}' has only ${cnt} questions (< ${minPerTopic})`);
      topicCoverageOk = false;
    }
  }

  if (passedCount === quizzes.length && topicCoverageOk) {
    console.log(`[PASS] [${expectedArena} Quizzes] ${passedCount}/${quizzes.length} scenario questions verified across ${perTopicCounts.size} topics`);
  }

  return {
    success: passedCount === quizzes.length && topicCoverageOk,
    passedCount,
    totalCount: quizzes.length,
  };
}

export function validateSystemDesignTopics() {
  return validateExtTopics('sd_topics.json', 'System Design', 8);
}

export function validateSystemDesignArena({ topicsOnly = false } = {}) {
  const t = validateSystemDesignTopics();
  if (topicsOnly) return t.success;
  const q = validateExtQuizzes('sd_quizzes.json', 'system-design', t.topicIds, 40, 5);
  return t.success && q.success;
}

export function validateDataEngTopics() {
  return validateExtTopics('de_topics.json', 'Data Eng', 6);
}

export function validateDataEngArena({ topicsOnly = false } = {}) {
  const t = validateDataEngTopics();
  if (topicsOnly) return t.success;
  const q = validateExtQuizzes('de_quizzes.json', 'data-eng', t.topicIds, 30, 5);
  return t.success && q.success;
}

export function validateGcpDeTopics() {
  return validateExtTopics('gcp_de_topics.json', 'GCP DE', 8);
}

export function validateGcpDeArena({ topicsOnly = false } = {}) {
  const t = validateGcpDeTopics();
  if (topicsOnly) return t.success;
  const q = validateExtQuizzes('gcp_de_quizzes.json', 'gcp-de', t.topicIds, 40, 5);
  return t.success && q.success;
}

function hasCycleInModules(modMap) {
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  function dfs(tid) {
    const s = state.get(tid) || 0;
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(tid, 1);
    const mod = modMap.get(tid);
    for (const pre of mod?.prerequisites || []) {
      if (modMap.has(pre) && dfs(pre)) return true;
    }
    state.set(tid, 2);
    return false;
  }
  for (const tid of modMap.keys()) {
    if (dfs(tid)) return true;
  }
  return false;
}

export function validateRoadmapAndRoutine() {
  const errors = [];
  const roadmapPath = path.join(CURRICULUM_DIR, 'roadmap.json');
  const routinePath = path.join(CURRICULUM_DIR, 'routine_2027.json');
  let totalValidatedModules = 0;
  let totalValidatedItems = 0;
  let totalValidatedVideos = 0;

  if (!fs.existsSync(roadmapPath)) {
    errors.push(`Missing ${roadmapPath}`);
  } else {
    try {
      const rm = JSON.parse(fs.readFileSync(roadmapPath, 'utf8'));
      const expectedPhases = [
        ['sql', 36],
        ['pandas', 24],
        ['backend', 24],
        ['dsa', 44],
        ['system-design', 40],
        ['data-eng', 30],
        ['gcp-de', 40],
      ];
      if (!Array.isArray(rm.phases) || rm.phases.length !== 7) {
        errors.push(`roadmap.json must have 7 phases, got ${rm.phases?.length}`);
      } else {
        const milestoneIds = new Set();
        const globalSeenItems = new Set();
        const arenaTopicIdsMap = new Map();
        const allModuleKeys = new Set();
        const allItemMeta = new Map();

        for (const [expectedArena, minTarget] of expectedPhases) {
          const ph = rm.phases.find((p) => p.arena === expectedArena);
          if (!ph) {
            errors.push(`roadmap.json missing phase for arena '${expectedArena}'`);
            continue;
          }
          if ((ph.targetCount || 0) < minTarget) {
            errors.push(`Phase '${expectedArena}' targetCount ${ph.targetCount} < ${minTarget}`);
          }
          for (const m of ph.milestones || []) {
            milestoneIds.add(m.id);
          }

          // Pedagogical modules[], items[], DAG & YouTube validation
          const cfg = ARENA_CURRICULUM_FILES[expectedArena];
          const topicsArr = JSON.parse(fs.readFileSync(path.join(CURRICULUM_DIR, cfg.topicsFile), 'utf8'));
          const catalogItems = JSON.parse(fs.readFileSync(path.join(CURRICULUM_DIR, cfg.itemsFile), 'utf8'));
          const expectedTopicIds = new Set(topicsArr.map((t) => t.id));
          arenaTopicIdsMap.set(expectedArena, expectedTopicIds);
          const catalogItemById = new Map(catalogItems.map((it) => [it.id, it]));

          if (!Array.isArray(ph.modules) || ph.modules.length !== topicsArr.length) {
            errors.push(
              `Phase '${expectedArena}' modules count ${ph.modules?.length ?? 0} !== ${topicsArr.length}`
            );
            continue;
          }

          const modMap = new Map();
          const seenItemIdsInArena = new Set();

          ph.modules.forEach((mod, idx) => {
            totalValidatedModules++;
            if (mod.order !== idx + 1) {
              errors.push(`Phase '${expectedArena}' module[${idx}] order=${mod.order}, expected ${idx + 1}`);
            }
            if (!mod.topicId || !expectedTopicIds.has(mod.topicId)) {
              errors.push(`Phase '${expectedArena}' module[${idx}] unknown topicId '${mod.topicId}'`);
            } else if (modMap.has(mod.topicId)) {
              errors.push(`Phase '${expectedArena}' duplicate topicId '${mod.topicId}'`);
            } else {
              modMap.set(mod.topicId, mod);
              allModuleKeys.add(`${expectedArena}:${mod.topicId}`);
            }

            if (typeof mod.title !== 'string' || !mod.title.trim()) {
              errors.push(`Module '${mod.topicId}' missing title`);
            }
            if (typeof mod.summary !== 'string' || mod.summary.trim().length < 20) {
              errors.push(`Module '${mod.topicId}' missing or too short summary`);
            }
            if (!Number.isInteger(mod.tier) || mod.tier < 0) {
              errors.push(`Module '${mod.topicId}' invalid tier '${mod.tier}'`);
            }
            if (!Array.isArray(mod.prerequisites)) {
              errors.push(`Module '${mod.topicId}' prerequisites must be an array`);
            }

            // YouTube videos validation (1 to 2 per module, offline-deterministic)
            if (!Array.isArray(mod.youtubeVideos) || mod.youtubeVideos.length < 1 || mod.youtubeVideos.length > 2) {
              errors.push(`Module '${mod.topicId}' must have 1..2 youtubeVideos, got ${mod.youtubeVideos?.length ?? 0}`);
            } else {
              for (const vid of mod.youtubeVideos) {
                totalValidatedVideos++;
                if (typeof vid.title !== 'string' || !vid.title.trim()) {
                  errors.push(`Module '${mod.topicId}' video missing title`);
                }
                if (typeof vid.url !== 'string' || !YOUTUBE_URL_RE.test(vid.url)) {
                  errors.push(`Module '${mod.topicId}' video invalid YouTube URL '${vid.url}'`);
                }
                if (typeof vid.channel !== 'string' || !vid.channel.trim()) {
                  errors.push(`Module '${mod.topicId}' video missing channel`);
                }
                if (!VALID_VIDEO_LANGS.has(vid.lang)) {
                  errors.push(`Module '${mod.topicId}' video invalid lang '${vid.lang}'`);
                }
                if (typeof vid.summary !== 'string' || vid.summary.trim().length < 15) {
                  errors.push(`Module '${mod.topicId}' video missing or too short summary`);
                }
              }
            }

            // Items validation
            if (!Array.isArray(mod.items) || mod.items.length === 0) {
              errors.push(`Module '${mod.topicId}' must have non-empty items[]`);
            } else {
              mod.items.forEach((item, itemIdx) => {
                totalValidatedItems++;
                if (item.order !== itemIdx + 1) {
                  errors.push(`Module '${mod.topicId}' item[${itemIdx}] order=${item.order}, expected ${itemIdx + 1}`);
                }
                if (!item.id || !catalogItemById.has(item.id)) {
                  errors.push(`Module '${mod.topicId}' unknown item id '${item.id}'`);
                } else {
                  const catItem = catalogItemById.get(item.id);
                  if (catItem.topicId !== mod.topicId) {
                    errors.push(`Item '${item.id}' belongs to '${catItem.topicId}', placed in '${mod.topicId}'`);
                  }
                  allItemMeta.set(item.id, { arena: expectedArena, topicId: mod.topicId });
                }
                if (seenItemIdsInArena.has(item.id) || globalSeenItems.has(item.id)) {
                  errors.push(`Duplicate item id '${item.id}' in roadmap`);
                }
                seenItemIdsInArena.add(item.id);
                globalSeenItems.add(item.id);

                if (item.kind !== cfg.kind) {
                  errors.push(`Item '${item.id}' kind='${item.kind}', expected '${cfg.kind}'`);
                }
                if (typeof item.title !== 'string' || !item.title.trim()) {
                  errors.push(`Item '${item.id}' missing title`);
                }
                if (!VALID_DIFFICULTIES.has(item.difficulty)) {
                  errors.push(`Item '${item.id}' invalid difficulty '${item.difficulty}'`);
                }
                if (typeof item.summary !== 'string' || item.summary.trim().length < 15) {
                  errors.push(`Item '${item.id}' missing or too short summary`);
                }
                for (const secretKey of ['solutionSQL', 'solutionSQL_pg', 'referenceSolution', 'hiddenTestCases', 'correctOptionIds', 'hiddenDatasets']) {
                  if (secretKey in item) {
                    errors.push(`Item '${item.id}' must not include secret field '${secretKey}'`);
                  }
                }
              });
            }
          });

          // Validate milestone afterModuleId references inside phase
          for (const m of ph.milestones || []) {
            if (m.afterModuleId !== undefined && m.afterModuleId !== null && m.afterModuleId !== '') {
              if (!modMap.has(m.afterModuleId)) {
                errors.push(
                  `Milestone '${m.id}' in phase '${expectedArena}' references unknown afterModuleId '${m.afterModuleId}'`
                );
              }
            }
          }

          // Verify all catalog items in arena were mapped
          if (seenItemIdsInArena.size !== catalogItems.length) {
            errors.push(
              `Phase '${expectedArena}' mapped ${seenItemIdsInArena.size}/${catalogItems.length} items`
            );
          }

          // Verify prerequisites references & DAG acyclicity
          for (const mod of ph.modules) {
            for (const pre of mod.prerequisites || []) {
              const preMod = modMap.get(pre);
              if (!preMod) {
                errors.push(`Module '${mod.topicId}' prerequisite '${pre}' not found in phase '${expectedArena}'`);
              } else if (!(preMod.order < mod.order || preMod.tier < mod.tier)) {
                errors.push(
                  `Module '${mod.topicId}' (order ${mod.order}, tier ${mod.tier}) prerequisite '${pre}' (order ${preMod.order}, tier ${preMod.tier}) violates progression`
                );
              }
            }
          }
          if (hasCycleInModules(modMap)) {
            errors.push(`Phase '${expectedArena}' prerequisites contain a cycle`);
          }
        }

        if (totalValidatedModules !== 62) {
          errors.push(`Expected 62 total modules across 7 phases, got ${totalValidatedModules}`);
        }
        if (totalValidatedItems !== 238) {
          errors.push(`Expected 238 total items across 7 phases, got ${totalValidatedItems}`);
        }

        const requiredMilestones = [
          'hr-sql-basic',
          'hr-sql-intermediate',
          'hr-sql-advanced',
          'capstone-1-sql',
          'hr-python-basic',
          'capstone-2-pandas',
          'hr-rest-api',
          'capstone-3-backend',
          'hr-ps-basic',
          'hr-ps-intermediate',
          'hr-swe',
          'capstone-4-dsa',
          'capstone-5-sd',
          'cert-dbt-core',
          'capstone-6-pulselake',
          'cert-gcp-pde',
          'cert-databricks-tf',
          'capstone-7-gcp-pde',
        ];
        for (const mid of requiredMilestones) {
          if (!milestoneIds.has(mid)) {
            errors.push(`roadmap.json missing required milestone '${mid}'`);
          }
        }

        // Validate crossArenaMilestones when present
        if (rm.crossArenaMilestones !== undefined) {
          if (!Array.isArray(rm.crossArenaMilestones)) {
            errors.push('roadmap.json crossArenaMilestones must be an array');
          } else {
            for (const cm of rm.crossArenaMilestones) {
              if (!cm || typeof cm.id !== 'string' || !cm.id.trim()) {
                errors.push('crossArenaMilestones entry missing id');
                continue;
              }
              if (typeof cm.title !== 'string' || !cm.title.trim()) {
                errors.push(`crossArenaMilestone '${cm.id}' missing title`);
              }
              if (!Array.isArray(cm.requirements) || cm.requirements.length === 0) {
                errors.push(`crossArenaMilestone '${cm.id}' must have non-empty requirements[]`);
              } else {
                for (const req of cm.requirements) {
                  if (!req.arena || !ARENA_CURRICULUM_FILES[req.arena]) {
                    errors.push(`crossArenaMilestone '${cm.id}' requirement has unknown arena '${req.arena}'`);
                  }
                  if (!Number.isInteger(req.threshold) || req.threshold <= 0) {
                    errors.push(`crossArenaMilestone '${cm.id}' requirement threshold must be positive integer`);
                  }
                  if (req.topicIds !== undefined) {
                    if (!Array.isArray(req.topicIds) || req.topicIds.length === 0) {
                      errors.push(`crossArenaMilestone '${cm.id}' topicIds must be non-empty array when provided`);
                    } else {
                      const validTids = arenaTopicIdsMap.get(req.arena) || new Set();
                      for (const tid of req.topicIds) {
                        if (!validTids.has(tid)) {
                          errors.push(
                            `crossArenaMilestone '${cm.id}' references unknown topicId '${tid}' in arena '${req.arena}'`
                          );
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }

        // Validate module_video_quizzes.json when present & non-empty
        const videoQuizzesPath = path.join(CURRICULUM_DIR, 'module_video_quizzes.json');
        if (fs.existsSync(videoQuizzesPath)) {
          const vqList = JSON.parse(fs.readFileSync(videoQuizzesPath, 'utf8'));
          if (!Array.isArray(vqList)) {
            errors.push('module_video_quizzes.json must be an array');
          } else if (vqList.length > 0) {
            if (vqList.length < 124) {
              errors.push(`module_video_quizzes.json expected >= 124 questions, got ${vqList.length}`);
            }
            const vSeenIds = new Set();
            const vModuleCounts = new Map();
            for (const mk of allModuleKeys) vModuleCounts.set(mk, 0);
            const allowedVideoTypes = new Set(['single_choice', 'true_false', 'multi_select']);

            for (const q of vqList) {
              if (!q.id || typeof q.id !== 'string') {
                errors.push('module_video_quizzes item missing id');
                continue;
              }
              if (vSeenIds.has(q.id)) errors.push(`Duplicate video quiz id '${q.id}'`);
              vSeenIds.add(q.id);
              if (q.quizKind && q.quizKind !== 'video') {
                errors.push(`Video quiz '${q.id}' has invalid quizKind '${q.quizKind}'`);
              }
              if (!allowedVideoTypes.has(q.type || 'single_choice')) {
                errors.push(`Video quiz '${q.id}' invalid type '${q.type}'`);
              }
              const modKey = `${q.arena}:${q.topicId}`;
              if (!allModuleKeys.has(modKey)) {
                errors.push(`Video quiz '${q.id}' references unknown module '${modKey}'`);
              } else {
                vModuleCounts.set(modKey, (vModuleCounts.get(modKey) || 0) + 1);
              }
              if (!q.question || typeof q.question !== 'string' || q.question.trim().length < 10) {
                errors.push(`Video quiz '${q.id}' missing or too short question`);
              }
              const optIds = new Set();
              if (!Array.isArray(q.options) || q.options.length < 2) {
                errors.push(`Video quiz '${q.id}' must have >= 2 options`);
              } else {
                for (const opt of q.options) {
                  if (!opt?.id || !opt?.text) errors.push(`Video quiz '${q.id}' option missing id/text`);
                  else optIds.add(opt.id);
                }
              }
              if (!Array.isArray(q.correctOptionIds) || q.correctOptionIds.length === 0) {
                errors.push(`Video quiz '${q.id}' missing correctOptionIds`);
              } else {
                for (const cid of q.correctOptionIds) {
                  if (!optIds.has(cid)) errors.push(`Video quiz '${q.id}' correctOptionId '${cid}' not in options`);
                }
              }
              if (!q.explanation || typeof q.explanation !== 'string' || q.explanation.trim().length < 10) {
                errors.push(`Video quiz '${q.id}' missing or too short explanation`);
              }
            }
            for (const [mk, cnt] of vModuleCounts.entries()) {
              if (cnt < 2) {
                errors.push(`module_video_quizzes.json module '${mk}' has ${cnt} questions (< 2)`);
              }
            }
          }
        }

        // Validate post_exercise_quizzes.json when present & non-empty
        const postQuizzesPath = path.join(CURRICULUM_DIR, 'post_exercise_quizzes.json');
        if (fs.existsSync(postQuizzesPath)) {
          const pqList = JSON.parse(fs.readFileSync(postQuizzesPath, 'utf8'));
          if (!Array.isArray(pqList)) {
            errors.push('post_exercise_quizzes.json must be an array');
          } else if (pqList.length > 0) {
            if (pqList.length !== 238) {
              errors.push(`post_exercise_quizzes.json expected 238 questions, got ${pqList.length}`);
            }
            const pSeenIds = new Set();
            const coveredParents = new Set();
            const allowedPostTypes = new Set(['single_choice', 'true_false']);

            for (const q of pqList) {
              if (!q.id || typeof q.id !== 'string') {
                errors.push('post_exercise_quizzes item missing id');
                continue;
              }
              if (pSeenIds.has(q.id)) errors.push(`Duplicate post-exercise quiz id '${q.id}'`);
              pSeenIds.add(q.id);
              if (q.quizKind && q.quizKind !== 'post_exercise') {
                errors.push(`Post-exercise quiz '${q.id}' has invalid quizKind '${q.quizKind}'`);
              }
              if (!allowedPostTypes.has(q.type || 'single_choice')) {
                errors.push(`Post-exercise quiz '${q.id}' invalid type '${q.type}'`);
              }
              if (!q.parentId || !allItemMeta.has(q.parentId)) {
                errors.push(`Post-exercise quiz '${q.id}' unknown parentId '${q.parentId}'`);
              } else {
                if (coveredParents.has(q.parentId)) {
                  errors.push(`Duplicate post-exercise quiz for parentId '${q.parentId}'`);
                }
                coveredParents.add(q.parentId);
                const meta = allItemMeta.get(q.parentId);
                if (q.arena && q.arena !== meta.arena) {
                  errors.push(`Post-exercise quiz '${q.id}' arena '${q.arena}' != parent arena '${meta.arena}'`);
                }
                if (q.topicId && q.topicId !== meta.topicId) {
                  errors.push(`Post-exercise quiz '${q.id}' topicId '${q.topicId}' != parent topicId '${meta.topicId}'`);
                }
              }
              if (!q.question || typeof q.question !== 'string' || q.question.trim().length < 10) {
                errors.push(`Post-exercise quiz '${q.id}' missing or too short question`);
              }
              const optIds = new Set();
              if (!Array.isArray(q.options) || q.options.length < 2) {
                errors.push(`Post-exercise quiz '${q.id}' must have >= 2 options`);
              } else {
                for (const opt of q.options) {
                  if (!opt?.id || !opt?.text) errors.push(`Post-exercise quiz '${q.id}' option missing id/text`);
                  else optIds.add(opt.id);
                }
              }
              if (!Array.isArray(q.correctOptionIds) || q.correctOptionIds.length === 0) {
                errors.push(`Post-exercise quiz '${q.id}' missing correctOptionIds`);
              } else {
                for (const cid of q.correctOptionIds) {
                  if (!optIds.has(cid)) errors.push(`Post-exercise quiz '${q.id}' correctOptionId '${cid}' not in options`);
                }
              }
              if (!q.explanation || typeof q.explanation !== 'string' || q.explanation.trim().length < 10) {
                errors.push(`Post-exercise quiz '${q.id}' missing or too short explanation`);
              }
            }
            for (const itemId of allItemMeta.keys()) {
              if (!coveredParents.has(itemId)) {
                errors.push(`post_exercise_quizzes.json missing coverage for item '${itemId}'`);
              }
            }
          }
        }
      }

      if (!Array.isArray(rm.gapAnalysis) || rm.gapAnalysis.length < 6) {
        errors.push('roadmap.json missing gapAnalysis (>= 6 entries)');
      } else {
        for (const g of rm.gapAnalysis) {
          if (!g.id || !g.area || !g.severity || !g.finding || !g.action || !g.source) {
            errors.push(`gapAnalysis item '${g?.id || 'unknown'}' missing required fields`);
          }
        }
      }

      if (!rm.weeklyPlan || typeof rm.weeklyPlan !== 'object') {
        errors.push('roadmap.json missing weeklyPlan summary');
      }
    } catch (err) {
      errors.push(`Invalid roadmap.json: ${err.message}`);
    }
  }

  if (!fs.existsSync(routinePath)) {
    errors.push(`Missing ${routinePath}`);
  } else {
    const routineTestScript = path.join(REPO_ROOT, 'backend', 'tests', 'test_routine_schedule.py');
    if (fs.existsSync(routineTestScript)) {
      const res = spawnSync(PYTHON_BIN, [routineTestScript], { stdio: 'inherit' });
      if (res.status !== 0) {
        errors.push('test_routine_schedule.py failed');
      }
    }
  }

  if (errors.length === 0) {
    console.log(
      `[PASS] [Roadmap & Routine 2027] 7 phases, ${totalValidatedModules} modules, ${totalValidatedItems} items, ${totalValidatedVideos} YouTube recs, 18 milestones/capstones, gapAnalysis, and 1440m 7-day schedule verified`
    );
    return true;
  }

  for (const err of errors) {
    console.error(`[FAIL] [Roadmap & Routine 2027] ${err}`);
  }
  return false;
}
