import { getDialect } from '../db.js';
import { getProblemForDialect } from '../curriculum/loader.js';
import { readAllSubmissions } from '../telemetry/telemetry.js';

const EXPLICIT_SOLUTION_COMMANDS = [
  'dame la solución completa',
  'dame la solucion completa',
  'confirm solution',
  'give me the full solution',
];

export const SOCRATIC_SYSTEM_PROMPT = [
  'Eres un mentor técnico de nivel Staff Engineering colaborando de tú a tú con Diego.',
  'Tono obligatorio: directo, objetivo, técnico y de colega de alto rendimiento.',
  'Trato natural en español: usa "bro" o "man" de forma orgánica. Estrictamente PROHIBIDO usar "maje" o "patojo".',
  'Regla Socrática estricta: NUNCA entregues el código completo ni bloques de solución salvo que el usuario escriba explícitamente "Dame la solución completa", "confirm solution" o "give me the full solution".',
  'Guía mediante invariantes, complejidad temporal/espacial, casos borde y preguntas socráticas.',
].join('\n');

const FORBIDDEN_SLANG_RE = /\b(maje|patojo)s?\b/gi;

export function enforcePeerTone(text) {
  return String(text ?? '').replace(FORBIDDEN_SLANG_RE, 'bro');
}

export function isExplicitSolutionConfirmation(userMessage = '', session = {}) {
  if (session && session.isSolutionConfirmed === true) {
    return true;
  }
  const normalized = String(userMessage).trim().toLowerCase();
  return EXPLICIT_SOLUTION_COMMANDS.some((cmd) => normalized === cmd);
}

export function applyPostGenerationCodeFilter(responseText, isSolutionConfirmed) {
  if (isSolutionConfirmed) {
    return { text: responseText, redacted: false };
  }
  const codeBlockRegex = /```[\s\S]*?```/g;
  const defRegex = /(^|\n)\s*(class\s+Solution|def\s+[a-zA-Z_]\w*\s*\(|app\s*=\s*FastAPI)/gm;

  let filtered = responseText;
  let redacted = false;

  if (codeBlockRegex.test(filtered)) {
    filtered = filtered.replace(
      codeBlockRegex,
      '[Código completo bloqueado por Modo Tutor Socrático — enfócate en el invariante y la complejidad]'
    );
    redacted = true;
  }
  if (defRegex.test(filtered)) {
    filtered = filtered.replace(defRegex, '$1[Firma de código suprimida]');
    redacted = true;
  }
  return { text: filtered, redacted };
}

export function buildXmlEncapsulatedContext({ problem, latestSubmission, userMessage }) {
  const escapeXml = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const submittedCode = latestSubmission?.code || latestSubmission?.query || '';
  return [
    '<socratic_context>',
    `  <problem id="${escapeXml(problem.id)}" arena="${escapeXml(problem.arena)}" difficulty="${escapeXml(problem.difficulty)}" topic="${escapeXml(problem.topicId)}" />`,
    '  <student_submission>',
    `    <status>${escapeXml(latestSubmission?.status || 'NO_SUBMISSION')}</status>`,
    `    <passed>${latestSubmission?.passedTests ?? 0}/${latestSubmission?.totalTests ?? 0}</passed>`,
    `    <error>${escapeXml(latestSubmission?.error || '')}</error>`,
    `    <code>${escapeXml(submittedCode)}</code>`,
    '  </student_submission>',
    `  <student_question>${escapeXml(userMessage)}</student_question>`,
    '</socratic_context>',
  ].join('\n');
}

function getArenaPreSubmissionPrompt(arena) {
  switch (arena) {
    case 'sql':
      return 'Aún no has enviado un intento (`Submit`), bro. Define antes el orden lógico de evaluación (`FROM` -> `JOIN` -> `WHERE` -> `GROUP BY` -> `HAVING` -> `WINDOW` -> `SELECT` -> `ORDER BY`), qué claves preservan la cardinalidad y cómo impactan los `NULL` (3VL).';
    case 'pandas':
      return 'Aún no has enviado un intento (`Submit`), bro. Traduce primero tu plan relacional a operaciones vectorizadas de Pandas (`merge`, `groupby().agg()`, `transform()`, `np.select`), evitando bucles fila por fila.';
    case 'backend':
      return 'Aún no has enviado un intento (`Submit`), bro. Verifica el contrato HTTP: método, parámetros de query/ruta, condición de término en paginación o códigos de estado (`201`, `404`, `422`) y campos permitidos por `response_model`.';
    default:
      return 'Aún no has enviado un intento (`Submit`), bro. Antes de escribir código, define: (1) qué estructura de datos usarás, (2) el invariante de tu algoritmo, y (3) la complejidad temporal y espacial objetivo.';
  }
}

export async function generateSocraticGuidance({
  problem: rawProblem,
  userMessage = '',
  tier = 1,
  session = {},
  telemetryBaseDir,
}) {
  const problem =
    rawProblem?.arena === 'sql'
      ? getProblemForDialect(rawProblem, getDialect())
      : rawProblem;
  const confirmed = isExplicitSolutionConfirmation(userMessage, session);
  const allArenaSubmissions = await readAllSubmissions(telemetryBaseDir, problem.arena);
  const submissions = allArenaSubmissions.filter((s) => s.problemId === problem.id);
  const latestSubmission = submissions.length > 0 ? submissions[submissions.length - 1] : null;
  const xmlContext = buildXmlEncapsulatedContext({ problem, latestSubmission, userMessage });

  if (confirmed) {
    const isSql = problem.arena === 'sql';
    const lang = isSql ? 'sql' : 'python';
    const rawSolution = (isSql ? problem.solutionSQL : problem.referenceSolution) || '';
    return {
      mode: 'FULL_SOLUTION_CONFIRMED',
      tier: 3,
      redacted: false,
      systemPrompt: SOCRATIC_SYSTEM_PROMPT,
      xmlContext,
      message: enforcePeerTone(
        [
          `Listo, man — solución de referencia confirmada para **${problem.title}**:`,
          '',
          `\`\`\`${lang}`,
          rawSolution.trim(),
          '```',
        ].join('\n')
      ),
    };
  }

  const hints = Array.isArray(problem.hints) ? problem.hints : [];
  const tierIdx = Math.max(0, Math.min(Number(tier) - 1 || 0, Math.max(0, hints.length - 1)));
  const selectedHint =
    hints[tierIdx] ||
    'Identifica qué invariante debe mantenerse en cada paso, qué casos borde pueden romper la transformación y cuál es la complejidad objetivo.';

  const parts = [];
  parts.push(`### Guía Socrática — ${problem.title} (${problem.difficulty})`);

  if (latestSubmission) {
    const metrics =
      problem.arena === 'sql'
        ? `${latestSubmission.executionTimeMs}ms`
        : `${latestSubmission.passedTests}/${latestSubmission.totalTests} tests, ${latestSubmission.executionTimeMs}ms, ${latestSubmission.peakMemoryBytes}B`;
    parts.push(`**Último envío registrado:** \`${latestSubmission.status}\` (${metrics}).`);

    if (latestSubmission.status === 'WRONG_ANSWER') {
      parts.push(
        problem.arena === 'pandas'
          ? 'Tu solución ejecutó sin excepciones, bro, pero falló una aserción o rompió la guardia vectorizada. Revisa nombres/orden de columnas, manejo de `NaN`/`pd.NA`, `reset_index(drop=True)` y ordenamiento determinista.'
          : problem.arena === 'backend'
            ? 'Tu código ejecutó sin excepciones, bro, pero el payload o código HTTP no coincidió. Verifica parámetros de query/paginación, condiciones de corte (`total_pages` / `next_cursor`) o `response_model` / status codes.'
            : 'Tu solución terminó sin errores de ejecución, bro, pero falló una aserción. Revisa tus **casos borde** (entrada vacía, duplicados, valores nulos o negativos) y verifica si tu invariante se mantiene en el límite.'
      );
    } else if (latestSubmission.status === 'TIME_LIMIT_EXCEEDED') {
      parts.push(
        'Excediste el límite de tiempo (`TIME_LIMIT_EXCEEDED`), man. Evalúa si tienes un bucle anidado $O(N^2)$, producto cartesiano accidental o condición de paginación infinita.'
      );
    } else if (
      latestSubmission.status === 'RUNTIME_ERROR' ||
      latestSubmission.status === 'SYNTAX_ERROR'
    ) {
      parts.push(
        `Ocurrió un error en ejecución (\`${String(latestSubmission.error || '').split('\n')[0]}\`), man. Revisa tipos de datos, claves inexistentes, nodos \`None\` o sintaxis.`
      );
    } else if (latestSubmission.status === 'ACCEPTED') {
      parts.push(
        '¡Bien ahí, bro! Tu última solución pasó todos los casos. ¿Puedes verificar si la complejidad temporal/espacial y el manejo de casos borde son óptimos?'
      );
    }
  } else {
    parts.push(getArenaPreSubmissionPrompt(problem.arena));
  }

  parts.push(`**Pista (Nivel ${tier}):** ${selectedHint}`);
  parts.push(
    '_Nota: Por regla pedagógica no muestro la solución completa salvo que escribas exactamente `"Dame la solución completa"`._'
  );

  const rawText = enforcePeerTone(parts.join('\n\n'));
  const { text, redacted } = applyPostGenerationCodeFilter(rawText, false);

  return {
    mode: 'SOCRATIC_GUIDE',
    tier,
    redacted,
    systemPrompt: SOCRATIC_SYSTEM_PROMPT,
    xmlContext,
    message: text,
  };
}
