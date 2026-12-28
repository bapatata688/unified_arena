import crypto from 'node:crypto';
import pool, { ensureAppSchema, getDialect, getPool } from '../db.js';
import { ExecutionMutex } from './sandbox_mutex.js';

const sqlMutex = new ExecutionMutex();
const PG_REF_CACHE_MAX_ENTRIES = 200;
const pgRefResultCache = new Map();

function normalizeBatchPart(sql) {
  return typeof sql === 'string' ? sql.trim().replace(/;+\s*$/, '') : '';
}

function buildPgRefCacheKey({ dialect, sandboxRole, schemaDDL, seedDML, solutionSQL, expectedColumns }) {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        dialect,
        sandboxRole: sandboxRole || '',
        schemaDDL: schemaDDL || '',
        seedDML: seedDML || '',
        solutionSQL: solutionSQL || '',
        expectedColumns: Array.isArray(expectedColumns) ? expectedColumns : [],
      })
    )
    .digest('hex');
}

function getCachedPgRef(cacheKey) {
  const entry = pgRefResultCache.get(cacheKey);
  if (!entry) return null;
  // Refresh LRU recency
  pgRefResultCache.delete(cacheKey);
  pgRefResultCache.set(cacheKey, entry);
  return {
    expectedRows: structuredClone(entry.expectedRows),
    expectedColumns: [...entry.expectedColumns],
  };
}

function setCachedPgRef(cacheKey, expectedRows, expectedColumns) {
  if (pgRefResultCache.has(cacheKey)) {
    pgRefResultCache.delete(cacheKey);
  } else if (pgRefResultCache.size >= PG_REF_CACHE_MAX_ENTRIES) {
    const oldestKey = pgRefResultCache.keys().next().value;
    if (oldestKey !== undefined) {
      pgRefResultCache.delete(oldestKey);
    }
  }
  pgRefResultCache.set(cacheKey, {
    expectedRows: structuredClone(expectedRows),
    expectedColumns: [...expectedColumns],
  });
}

function scanPostgresTokens(sql) {
  const tokens = [];
  let i = 0;

  while (i < sql.length) {
    const char = sql[i];
    const nextChar = sql[i + 1];

    // Line comment: in PostgreSQL, -- always starts a line comment
    if (char === '-' && nextChar === '-') {
      const start = i;
      i += 2;
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') {
        i++;
      }
      tokens.push({ type: 'comment', text: sql.slice(start, i) });
      continue;
    }

    // Nested block comments /* /* ... */ */
    if (char === '/' && nextChar === '*') {
      const start = i;
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      tokens.push({ type: 'comment', text: sql.slice(start, i) });
      continue;
    }

    // U&"..." or u&"..." Unicode delimited identifier
    if (
      (char === 'U' || char === 'u') &&
      nextChar === '&' &&
      sql[i + 2] === '"' &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))
    ) {
      const start = i;
      i += 3;
      while (i < sql.length) {
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'uident', text: sql.slice(start, i) });
      continue;
    }

    // U&'...' or u&'...' Unicode escaped string literal
    if (
      (char === 'U' || char === 'u') &&
      nextChar === '&' &&
      sql[i + 2] === "'" &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))
    ) {
      const start = i;
      i += 3;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'ustring', text: sql.slice(start, i) });
      continue;
    }

    // E'...' or e'...' escaped string literal
    if (
      (char === 'E' || char === 'e') &&
      nextChar === "'" &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))
    ) {
      const start = i;
      i += 2;
      while (i < sql.length) {
        if (sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'string', text: sql.slice(start, i) });
      continue;
    }

    // Standard-conforming single-quoted string '...' (\ is literal)
    if (char === "'") {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'string', text: sql.slice(start, i) });
      continue;
    }

    // Delimited identifier "..." ("" escapes ")
    if (char === '"') {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'ident', text: sql.slice(start, i) });
      continue;
    }

    // Dollar-quoted string $tag$...$tag$ or $$...$$
    if (char === '$' && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))) {
      const tagMatch = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (tagMatch) {
        const tag = tagMatch[0];
        const start = i;
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx !== -1) {
          i = closeIdx + tag.length;
        } else {
          i = sql.length;
        }
        tokens.push({ type: 'string', text: sql.slice(start, i), dollarTag: tag });
        continue;
      }
    }

    if (char === ';') {
      tokens.push({ type: 'semi', text: ';' });
      i++;
      continue;
    }

    // Regular code run
    const start = i;
    while (i < sql.length) {
      const c = sql[i];
      const n = sql[i + 1];
      if (
        c === ';' ||
        c === "'" ||
        c === '"' ||
        c === '$' ||
        (c === '-' && n === '-') ||
        (c === '/' && n === '*') ||
        ((c === 'E' || c === 'e') &&
          n === "'" &&
          (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))) ||
        ((c === 'U' || c === 'u') &&
          n === '&' &&
          (sql[i + 2] === '"' || sql[i + 2] === "'") &&
          (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1])))
      ) {
        break;
      }
      i++;
    }
    if (i === start) {
      tokens.push({ type: 'code', text: sql[i] });
      i++;
    } else {
      tokens.push({ type: 'code', text: sql.slice(start, i) });
    }
  }

  return tokens;
}

function splitPostgresStatements(sql) {
  const tokens = scanPostgresTokens(sql);
  const statements = [];
  let currentParts = [];
  let hasCode = false;

  for (const tok of tokens) {
    if (tok.type === 'semi') {
      const stmtText = currentParts.join('');
      if (hasCode && stmtText.trim().length > 0) {
        statements.push(stmtText);
      }
      currentParts = [];
      hasCode = false;
      continue;
    }
    currentParts.push(tok.text);
    if (tok.type !== 'comment' && tok.text.trim().length > 0) {
      hasCode = true;
    }
  }

  const tail = currentParts.join('');
  if (hasCode && tail.trim().length > 0) {
    statements.push(tail);
  }

  return statements;
}

function splitMysqlStatements(sql) {
  const tokens = scanMysqlTokens(sql);
  const statements = [];
  let currentParts = [];
  let hasCode = false;

  for (const tok of tokens) {
    if (tok.type === 'semi') {
      const stmtText = currentParts.join('');
      if (hasCode && stmtText.trim().length > 0) {
        statements.push(stmtText);
      }
      currentParts = [];
      hasCode = false;
      continue;
    }
    currentParts.push(tok.text);
    if (tok.type !== 'comment' && tok.text.trim().length > 0) {
      hasCode = true;
    }
  }

  const tail = currentParts.join('');
  if (hasCode && tail.trim().length > 0) {
    statements.push(tail);
  }

  return statements;
}

export function splitStatements(sql, dialect = getDialect()) {
  if (typeof sql !== 'string') return [];
  if (dialect === 'postgres') {
    return splitPostgresStatements(sql);
  }
  return splitMysqlStatements(sql);
}

function stripPostgresCommentsOnly(sql) {
  return scanPostgresTokens(sql)
    .map((t) => (t.type === 'comment' ? ' ' : t.text))
    .join('');
}

function stripPostgresCommentsAndStrings(sql, { includeQuotedIdents = true } = {}) {
  return scanPostgresTokens(sql)
    .map((t) => {
      if (t.type === 'comment') return ' ';
      if (t.type === 'string' || t.type === 'ustring') return "''";
      if (t.type === 'ident') {
        return includeQuotedIdents ? ` ${t.text.slice(1, -1).replace(/""/g, '"')} ` : ' __IDENT__ ';
      }
      if (t.type === 'uident') {
        return includeQuotedIdents ? ` ${t.text} ` : ' __IDENT__ ';
      }
      return t.text;
    })
    .join('');
}

const PG_CROSS_SCHEMA_REGEX =
  /(?:^|[^a-z0-9_$])(public|pg_catalog|information_schema|pg_toast|pg_temp\w*)\s*\./i;

const PG_CATALOG_RELATIONS_REGEX =
  /\b(pg_settings|pg_roles|pg_user|pg_shadow|pg_authid|pg_auth_members|pg_tables|pg_views|pg_matviews|pg_indexes|pg_class|pg_namespace|pg_proc|pg_attribute|pg_type|pg_database|pg_stat_activity|pg_stat_all_tables|pg_stat_user_tables|pg_extension|pg_available_extensions|pg_hba_file_rules|pg_file_settings|pg_config|pg_replication_slots|pg_publication|pg_subscription|pg_largeobject)\b/i;

const PG_DENIED_FUNCS_REGEX =
  /\b(pg_stat\w*|pg_read_\w*|pg_read_binary_file|pg_ls_\w*|pg_ls_dir|pg_stat_file|pg_write_\w*|pg_execute_\w*|pg_terminate_\w*|pg_cancel_\w*|pg_get_viewdef|pg_relation_filepath|pg_tablespace_location|pg_backend_pid|pg_postmaster_start_time|pg_conf_load_time|dblink\w*|lo_\w*|(?:table|schema|database|cursor|query)_to_xml\w*|xmltable|xpath\w*|current_setting|set_config|inet_client_addr|inet_server_addr|txid_current)\b/i;

const PG_DENIED_KEYWORDS_REGEX =
  /\b(SET|SHOW|RESET|DO|CALL|COPY|LISTEN|NOTIFY|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|GRANT|REVOKE)\b/i;

function scanMysqlTokens(sql) {
  const tokens = [];
  let i = 0;

  while (i < sql.length) {
    const char = sql[i];
    const nextChar = sql[i + 1];

    if (char === '-' && nextChar === '-' && (sql[i + 2] === undefined || /\s/.test(sql[i + 2]))) {
      const start = i;
      i += 2;
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
      tokens.push({ type: 'comment', text: sql.slice(start, i) });
      continue;
    }
    if (char === '#') {
      const start = i;
      i++;
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
      tokens.push({ type: 'comment', text: sql.slice(start, i) });
      continue;
    }
    if (char === '/' && nextChar === '*') {
      const isConditional = sql[i + 2] === '!';
      const start = i;
      i += 2;
      while (i < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          i += 2;
          break;
        }
        i++;
      }
      tokens.push({
        type: isConditional ? 'conditional_comment' : 'comment',
        text: sql.slice(start, i),
      });
      continue;
    }
    if (char === "'") {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'string', text: sql.slice(start, i) });
      continue;
    }
    if (char === '"') {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'dstring', text: sql.slice(start, i) });
      continue;
    }
    if (char === '`') {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === '`') {
          if (sql[i + 1] === '`') {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      tokens.push({ type: 'ident', text: sql.slice(start, i) });
      continue;
    }
    if (char === ';') {
      tokens.push({ type: 'semi', text: ';' });
      i++;
      continue;
    }
    const start = i;
    while (i < sql.length) {
      const c = sql[i];
      const n = sql[i + 1];
      if (
        c === ';' ||
        c === "'" ||
        c === '"' ||
        c === '`' ||
        c === '#' ||
        (c === '/' && n === '*') ||
        (c === '-' && n === '-' && (sql[i + 2] === undefined || /\s/.test(sql[i + 2])))
      ) {
        break;
      }
      i++;
    }
    tokens.push({ type: 'code', text: sql.slice(start, i) });
  }
  return tokens;
}

function unwrapMysqlConditionalComment(text) {
  return text.replace(/^\/\*!\d*\s*/, '').replace(/\*\/$/, '');
}

function stripMysqlCommentsOnly(sql) {
  return scanMysqlTokens(sql)
    .map((t) => {
      if (t.type === 'comment') return ' ';
      if (t.type === 'conditional_comment') return ` ${unwrapMysqlConditionalComment(t.text)} `;
      return t.text;
    })
    .join('');
}

function stripMysqlCommentsAndStrings(sql, { includeIdents = true } = {}) {
  return scanMysqlTokens(sql)
    .map((t) => {
      if (t.type === 'comment') return ' ';
      if (t.type === 'conditional_comment') {
        return ` ${stripMysqlCommentsAndStrings(unwrapMysqlConditionalComment(t.text), { includeIdents })} `;
      }
      if (t.type === 'string' || t.type === 'dstring') return "''";
      if (t.type === 'ident') {
        return includeIdents ? ` ${t.text.slice(1, -1).replace(/``/g, '`')} ` : ' __IDENT__ ';
      }
      return t.text;
    })
    .join('');
}

const MYSQL_CROSS_SCHEMA_REGEX =
  /(?:^|[^a-z0-9_$])(information_schema|performance_schema|mysql|sys)\s*\./i;

const MYSQL_DENIED_FUNCS_REGEX = /\b(LOAD_FILE|SLEEP|BENCHMARK)\s*\(/i;

const MYSQL_OUTFILE_REGEX = /\bINTO\s+(OUTFILE|DUMPFILE)\b/i;

const MYSQL_DENIED_KEYWORDS_REGEX =
  /\b(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|GRANT|REVOKE|SET|SHOW|CALL|DO|LOCK|UNLOCK|LOAD|HANDLER|PREPARE|EXECUTE|DEALLOCATE)\b/i;

export function validateMysqlStudentSQL(stmt) {
  const tokens = scanMysqlTokens(stmt);
  if (tokens.some((t) => t.type === 'conditional_comment')) {
    return "MySQL conditional comments ('/*!...*/') are not permitted in the SQL sandbox.";
  }

  const strippedWithIdents = stripMysqlCommentsAndStrings(stmt, { includeIdents: true });
  const strippedUnquoted = stripMysqlCommentsAndStrings(stmt, { includeIdents: false });

  const schemaMatch = MYSQL_CROSS_SCHEMA_REGEX.exec(strippedWithIdents);
  if (schemaMatch) {
    return `Access to schema '${schemaMatch[1]}' is not permitted in the SQL sandbox.`;
  }

  const outfileMatch = MYSQL_OUTFILE_REGEX.exec(strippedUnquoted);
  if (outfileMatch) {
    return `Clause 'INTO ${outfileMatch[1].toUpperCase()}' is not permitted in the SQL sandbox.`;
  }

  const funcMatch = MYSQL_DENIED_FUNCS_REGEX.exec(strippedWithIdents);
  if (funcMatch) {
    return `Function '${funcMatch[1].toUpperCase()}' is not permitted in the SQL sandbox.`;
  }

  const kwMatch = MYSQL_DENIED_KEYWORDS_REGEX.exec(strippedUnquoted);
  if (kwMatch) {
    return `Command '${kwMatch[1].toUpperCase()}' is not permitted in the SQL sandbox.`;
  }

  return null;
}

export function validatePostgresStudentSQL(stmt) {
  const tokens = scanPostgresTokens(stmt);
  if (tokens.some((t) => t.type === 'uident' || t.type === 'ustring')) {
    return "Unicode escape syntax ('U&') is not permitted in the SQL sandbox.";
  }

  const strippedWithIdents = stripPostgresCommentsAndStrings(stmt, { includeQuotedIdents: true });
  const strippedUnquoted = stripPostgresCommentsAndStrings(stmt, { includeQuotedIdents: false });

  if (/\bu&\s*['"]/i.test(strippedUnquoted)) {
    return "Unicode escape syntax ('U&') is not permitted in the SQL sandbox.";
  }

  const schemaMatch = PG_CROSS_SCHEMA_REGEX.exec(strippedWithIdents);
  if (schemaMatch) {
    return `Access to schema '${schemaMatch[1]}' is not permitted in the SQL sandbox.`;
  }

  const catalogRelMatch = PG_CATALOG_RELATIONS_REGEX.exec(strippedWithIdents);
  if (catalogRelMatch) {
    return `Access to system catalog relation '${catalogRelMatch[1]}' is not permitted in the SQL sandbox.`;
  }

  const funcMatch = PG_DENIED_FUNCS_REGEX.exec(strippedWithIdents);
  if (funcMatch) {
    return `Function '${funcMatch[1]}' is not permitted in the SQL sandbox.`;
  }

  const kwMatch = PG_DENIED_KEYWORDS_REGEX.exec(strippedUnquoted);
  if (kwMatch) {
    return `Command '${kwMatch[1].toUpperCase()}' is not permitted in the SQL sandbox.`;
  }

  return null;
}

function isTimeoutError(err) {
  if (!err) return false;
  if (err.code === 'PROTOCOL_SEQUENCE_TIMEOUT') return true;
  if (err.code === 'ER_QUERY_TIMEOUT') return true;
  if (err.code === '57014') return true;
  if (err.errno === 3024 || err.errno === 1317) return true;
  if (
    err.message &&
    /timeout|max_statement_time|max_execution_time|canceling statement/i.test(err.message)
  ) {
    return true;
  }
  return false;
}

function normalizeValue(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'bigint') {
    return val <= BigInt(Number.MAX_SAFE_INTEGER) && val >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(val)
      : val.toString();
  }
  if (val instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    const y = val.getFullYear();
    const m = pad(val.getMonth() + 1);
    const day = pad(val.getDate());
    const h = pad(val.getHours());
    const min = pad(val.getMinutes());
    const s = pad(val.getSeconds());
    if (h === '00' && min === '00' && s === '00') {
      return `${y}-${m}-${day}`;
    }
    return `${y}-${m}-${day} ${h}:${min}:${s}`;
  }
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return '__SQL_NAN__';
    if (!Number.isFinite(val)) return val > 0 ? '__SQL_POS_INF__' : '__SQL_NEG_INF__';
    return Number.isInteger(val) ? val : Number(val.toFixed(4));
  }
  if (typeof val === 'string') {
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(val)) {
      const num = Number(val);
      if (Number.isFinite(num)) {
        return Number.isInteger(num) ? num : Number(num.toFixed(4));
      }
    }
    return val;
  }
  return String(val);
}

function normalizeRow(row) {
  const norm = {};
  for (const key of Object.keys(row)) {
    norm[key.toLowerCase()] = normalizeValue(row[key]);
  }
  return norm;
}

function rowHash(row) {
  const sortedKeys = Object.keys(row).sort();
  return sortedKeys.map((k) => `${k}:${JSON.stringify(row[k])}`).join('|');
}

function compareResultSets(problem, studentRows, studentColumns, expectedRows, expectedColumns) {
  const diff = {
    columnMismatch: false,
    columnOrderMismatch: false,
    rowCountMismatch: false,
    actualColumns: studentColumns,
    expectedColumns: expectedColumns,
    actualRowCount: studentRows.length,
    expectedRowCount: expectedRows.length,
    sampleMismatches: [],
  };

  const normStudentCols = studentColumns.map((c) => c.toLowerCase());
  const normExpectedCols = expectedColumns.map((c) => c.toLowerCase());

  if (normExpectedCols.length > 0) {
    if (normStudentCols.length !== normExpectedCols.length) {
      diff.columnMismatch = true;
    } else {
      let exactOrder = true;
      for (let i = 0; i < normExpectedCols.length; i++) {
        if (normStudentCols[i] !== normExpectedCols[i]) {
          exactOrder = false;
          break;
        }
      }

      if (!exactOrder) {
        const isSameSet =
          normExpectedCols.every((c) => normStudentCols.includes(c)) &&
          normStudentCols.every((c) => normExpectedCols.includes(c));
        if (isSameSet) {
          diff.columnOrderMismatch = true;
        } else {
          diff.columnMismatch = true;
        }
      }
    }
  }

  if (studentRows.length !== expectedRows.length) {
    diff.rowCountMismatch = true;
  }

  const normStudentRows = studentRows.map(normalizeRow);
  const normExpectedRows = expectedRows.map(normalizeRow);

  if (!problem.orderMatters) {
    normStudentRows.sort((a, b) => rowHash(a).localeCompare(rowHash(b)));
    normExpectedRows.sort((a, b) => rowHash(a).localeCompare(rowHash(b)));
  }

  const maxRowsToCheck = Math.max(normStudentRows.length, normExpectedRows.length);
  for (let i = 0; i < maxRowsToCheck; i++) {
    const sRow = normStudentRows[i];
    const eRow = normExpectedRows[i];

    if (!sRow || !eRow || rowHash(sRow) !== rowHash(eRow)) {
      if (diff.sampleMismatches.length < 5) {
        diff.sampleMismatches.push({
          index: i,
          expected: eRow || null,
          actual: sRow || null,
        });
      }
    }
  }

  const isMatch =
    !diff.columnMismatch &&
    !diff.columnOrderMismatch &&
    !diff.rowCountMismatch &&
    diff.sampleMismatches.length === 0;

  return { isMatch, diff };
}

async function executePostgresSingleDataset(problem, statements, seedDMLOverride) {
  await ensureAppSchema();

  const schemaDDL = problem.schemaDDL_pg ?? problem.schemaDDL;
  const seedDML =
    seedDMLOverride !== undefined ? seedDMLOverride : (problem.seedDML_pg ?? problem.seedDML);
  const solutionSQL = problem.solutionSQL_pg ?? problem.solutionSQL;

  const rawSandboxRole = process.env.PG_SANDBOX_ROLE;
  const sandboxRole =
    rawSandboxRole && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(rawSandboxRole) ? rawSandboxRole : '';

  const refCacheKey = buildPgRefCacheKey({
    dialect: 'postgres',
    sandboxRole,
    schemaDDL,
    seedDML,
    solutionSQL,
    expectedColumns: problem.expectedColumns,
  });
  const cachedRef = getCachedPgRef(refCacheKey);

  const setupParts = ['BEGIN', 'SET LOCAL search_path TO sql_sandbox'];
  if (sandboxRole) {
    setupParts.push(`SET LOCAL ROLE ${sandboxRole}`);
  }
  const normSchema = normalizeBatchPart(schemaDDL);
  if (normSchema) setupParts.push(normSchema);
  const normSeed = normalizeBatchPart(seedDML);
  if (normSeed) setupParts.push(normSeed);
  setupParts.push('SET LOCAL statement_timeout = 5000');
  setupParts.push(cachedRef ? 'SAVEPOINT stu_sp' : 'SAVEPOINT ref_sp');
  const setupBatchSql = setupParts.join('\n;\n') + ';';

  const pgPool = getPool();
  let client;
  let txActive = false;
  let destroyOnRelease = false;
  let studentExecutionTimeMs = 0;

  try {
    client = await pgPool.connect();
    // Mark transaction active BEFORE batched setup so any mid-batch DDL/DML failure
    // rolls back and/or destroys the connection instead of returning a poisoned tx to pgPool.
    txActive = true;
    try {
      await client.query(setupBatchSql);
    } catch (setupErr) {
      destroyOnRelease = true;
      throw setupErr;
    }

    let expectedRows;
    let expectedColumns;

    if (cachedRef) {
      expectedRows = cachedRef.expectedRows;
      expectedColumns = cachedRef.expectedColumns;
    } else {
      // 2. Execute Reference Solution standalone inside SAVEPOINT ref_sp (no trailing RELEASE in same query)
      let expectedRes;
      try {
        const normSolution = normalizeBatchPart(solutionSQL);
        expectedRes = await client.query(normSolution);
      } catch (refErr) {
        return {
          status: 'ERROR',
          error: `Reference solution execution error: ${refErr.message}`,
          executionTimeMs: 0,
          output: null,
          expected: null,
        };
      }

      const finalExpectedRes = Array.isArray(expectedRes)
        ? expectedRes[expectedRes.length - 1]
        : expectedRes;

      expectedRows = Array.isArray(finalExpectedRes?.rows) ? finalExpectedRes.rows : [];
      expectedColumns =
        Array.isArray(finalExpectedRes?.fields) && finalExpectedRes.fields.length > 0
          ? finalExpectedRes.fields.map((f) => f?.name).filter(Boolean)
          : expectedRows.length > 0
            ? Object.keys(expectedRows[0])
            : problem.expectedColumns || [];

      setCachedPgRef(refCacheKey, expectedRows, expectedColumns);

      // Prepare student savepoint with fresh 5000ms statement_timeout
      await client.query('RELEASE SAVEPOINT ref_sp; SAVEPOINT stu_sp; SET LOCAL statement_timeout = 5000;');
    }

    // 3. Execute Student SQL standalone inside SAVEPOINT stu_sp (never append RELEASE after student SQL)
    const queryToExecute = statements[0].trim().replace(/;+$/, '');
    const studentQueryStart = Date.now();
    let studentRes;
    try {
      studentRes = await client.query(queryToExecute);
      studentExecutionTimeMs = Date.now() - studentQueryStart;
    } catch (sqlErr) {
      studentExecutionTimeMs = Date.now() - studentQueryStart;
      if (isTimeoutError(sqlErr)) {
        return {
          status: 'TIME_LIMIT_EXCEEDED',
          error: 'Query execution time limit exceeded (5000ms)',
          executionTimeMs: studentExecutionTimeMs,
          output: null,
          expected: null,
        };
      }
      return {
        status: 'SYNTAX_ERROR',
        error: sqlErr.message,
        executionTimeMs: studentExecutionTimeMs,
        output: null,
        expected: null,
      };
    }

    const finalStudentRes = Array.isArray(studentRes)
      ? studentRes[studentRes.length - 1]
      : studentRes;

    const studentRows = Array.isArray(finalStudentRes?.rows) ? finalStudentRes.rows : [];
    const studentColumns =
      Array.isArray(finalStudentRes?.fields) && finalStudentRes.fields.length > 0
        ? finalStudentRes.fields.map((f) => f?.name).filter(Boolean)
        : studentRows.length > 0
          ? Object.keys(studentRows[0])
          : [];

    const { isMatch, diff } = compareResultSets(
      problem,
      studentRows,
      studentColumns,
      expectedRows,
      expectedColumns
    );

    return {
      status: isMatch ? 'ACCEPTED' : 'WRONG_ANSWER',
      executionTimeMs: studentExecutionTimeMs,
      output: studentRows,
      expected: expectedRows,
      diff: isMatch ? null : diff,
    };
  } finally {
    if (client) {
      if (txActive) {
        try {
          await client.query('ROLLBACK');
        } catch {
          destroyOnRelease = true;
        }
      }
      try {
        client.release(destroyOnRelease);
      } catch {
        // Ignore release error
      }
    }
  }
}

async function executeMysqlSingleDataset(problem, statements, seedDMLOverride) {
  let conn;
  let studentResult;
  let studentFields;
  let studentExecutionTimeMs = 0;

  try {
    conn = await pool.getConnection();

    // 1. Reset Sandbox Tables
    await conn.query('USE sql_arena_sandbox;');
    if (problem.schemaDDL) {
      await conn.query(problem.schemaDDL);
    }
    const seedDML = seedDMLOverride !== undefined ? seedDMLOverride : problem.seedDML;
    if (seedDML) {
      await conn.query(seedDML);
    }

    // 2. Execute Reference Solution
    let expectedResult;
    let expectedFields;
    try {
      [expectedResult, expectedFields] = await conn.query({
        sql: problem.solutionSQL,
        timeout: 5000,
      });
    } catch (refErr) {
      return {
        status: 'ERROR',
        error: `Reference solution execution error: ${refErr.message}`,
        executionTimeMs: 0,
        output: null,
        expected: null,
      };
    }

    // 3. Set query timeout for student execution
    try {
      await conn.query('SET SESSION max_execution_time = 5000;');
    } catch {
      // Ignore if session variable not supported
    }

    // 4. Execute Student SQL
    const queryToExecute = statements[0].trim().replace(/;+$/, '');
    const studentQueryStart = Date.now();
    try {
      [studentResult, studentFields] = await conn.query({
        sql: queryToExecute,
        timeout: 5000,
      });
      studentExecutionTimeMs = Date.now() - studentQueryStart;
    } catch (sqlErr) {
      studentExecutionTimeMs = Date.now() - studentQueryStart;
      if (isTimeoutError(sqlErr)) {
        try {
          conn.destroy();
          conn = null;
        } catch {
          // Ignore destroy error
        }
        return {
          status: 'TIME_LIMIT_EXCEEDED',
          error: 'Query execution time limit exceeded (5000ms)',
          executionTimeMs: studentExecutionTimeMs,
          output: null,
          expected: null,
        };
      }
      return {
        status: 'SYNTAX_ERROR',
        error: sqlErr.message,
        executionTimeMs: studentExecutionTimeMs,
        output: null,
        expected: null,
      };
    }

    const rawStudentFields =
      Array.isArray(studentFields) && Array.isArray(studentFields[0])
        ? studentFields[0]
        : studentFields;
    const rawStudentResult =
      Array.isArray(studentResult) && Array.isArray(studentResult[0])
        ? studentResult[0]
        : studentResult;

    const studentRows = Array.isArray(rawStudentResult) ? rawStudentResult : [];
    const studentColumns =
      Array.isArray(rawStudentFields) && rawStudentFields.length > 0
        ? rawStudentFields.map((f) => f?.name).filter(Boolean)
        : studentRows.length > 0
          ? Object.keys(studentRows[0])
          : [];

    const rawExpectedFields =
      Array.isArray(expectedFields) && Array.isArray(expectedFields[0])
        ? expectedFields[0]
        : expectedFields;
    const rawExpectedResult =
      Array.isArray(expectedResult) && Array.isArray(expectedResult[0])
        ? expectedResult[0]
        : expectedResult;

    const expectedRows = Array.isArray(rawExpectedResult) ? rawExpectedResult : [];
    const expectedColumns =
      Array.isArray(rawExpectedFields) && rawExpectedFields.length > 0
        ? rawExpectedFields.map((f) => f?.name).filter(Boolean)
        : expectedRows.length > 0
          ? Object.keys(expectedRows[0])
          : problem.expectedColumns || [];

    const { isMatch, diff } = compareResultSets(
      problem,
      studentRows,
      studentColumns,
      expectedRows,
      expectedColumns
    );

    return {
      status: isMatch ? 'ACCEPTED' : 'WRONG_ANSWER',
      executionTimeMs: studentExecutionTimeMs,
      output: studentRows,
      expected: expectedRows,
      diff: isMatch ? null : diff,
    };
  } finally {
    if (conn) {
      try {
        conn.release();
      } catch {
        // Ignore release error
      }
    }
  }
}

function buildRedactedHiddenDatasetFailure(idx, dsRes, totalExecMs) {
  if (dsRes.status === 'WRONG_ANSWER') {
    return {
      status: 'WRONG_ANSWER',
      executionTimeMs: totalExecMs,
      output: null,
      expected: null,
      error: `Wrong Answer on hidden verification dataset #${idx + 1} (dataset details redacted).`,
      diff: {
        hiddenDatasetFailure: true,
        datasetIndex: idx + 1,
        columnMismatch: Boolean(dsRes.diff?.columnMismatch),
        columnOrderMismatch: Boolean(dsRes.diff?.columnOrderMismatch),
        rowCountMismatch: Boolean(dsRes.diff?.rowCountMismatch),
        actualColumns: dsRes.diff?.actualColumns || [],
        expectedColumns: dsRes.diff?.expectedColumns || [],
        actualRowCount: dsRes.diff?.actualRowCount ?? 0,
        expectedRowCount: dsRes.diff?.expectedRowCount ?? 0,
        sampleMismatches: [],
      },
    };
  }
  return {
    status: dsRes.status,
    executionTimeMs: totalExecMs,
    output: null,
    expected: null,
    error:
      dsRes.status === 'TIME_LIMIT_EXCEEDED'
        ? dsRes.error
        : `Error on hidden verification dataset #${idx + 1}: ${dsRes.error || 'Execution error'}`,
  };
}

async function runWithHiddenDatasets(problem, statements, dialect, isSubmit) {
  const runSingle =
    dialect === 'postgres' ? executePostgresSingleDataset : executeMysqlSingleDataset;
  const primary = await runSingle(problem, statements);
  if (
    !isSubmit ||
    primary.status !== 'ACCEPTED' ||
    !Array.isArray(problem.hiddenDatasets) ||
    problem.hiddenDatasets.length === 0
  ) {
    return primary;
  }

  let totalExecMs = primary.executionTimeMs || 0;
  for (let idx = 0; idx < problem.hiddenDatasets.length; idx++) {
    const ds = problem.hiddenDatasets[idx] || {};
    const seedOverride =
      dialect === 'postgres' ? (ds.seedDML_pg ?? ds.seedDML ?? '') : (ds.seedDML ?? '');
    const dsRes = await runSingle(problem, statements, seedOverride);
    totalExecMs += dsRes.executionTimeMs || 0;
    if (dsRes.status !== 'ACCEPTED') {
      return buildRedactedHiddenDatasetFailure(idx, dsRes, totalExecMs);
    }
  }

  return {
    ...primary,
    executionTimeMs: totalExecMs,
  };
}

export async function executeQuery(problem, studentSQL, isSubmit = false) {
  if (!studentSQL || typeof studentSQL !== 'string' || studentSQL.trim() === '') {
    return {
      status: 'SYNTAX_ERROR',
      error: 'Query is empty',
      executionTimeMs: 0,
      output: null,
      expected: null,
    };
  }

  const dialect = getDialect();
  const statements = splitStatements(studentSQL, dialect);
  if (statements.length > 1) {
    return {
      status: 'ERROR',
      error: 'Multiple statements are not permitted',
      executionTimeMs: 0,
      output: null,
      expected: null,
    };
  }
  if (statements.length === 0) {
    return {
      status: 'SYNTAX_ERROR',
      error: 'Query is empty',
      executionTimeMs: 0,
      output: null,
      expected: null,
    };
  }

  const cleanStmt =
    dialect === 'postgres'
      ? stripPostgresCommentsOnly(statements[0]).trim()
      : stripMysqlCommentsOnly(statements[0]).trim();

  const unparenthesized = cleanStmt.replace(/^(?:\s|\()+/, '').trim();
  const firstWord = unparenthesized.split(/\s+/)[0]?.toUpperCase();
  const allowedStatements = ['SELECT', 'WITH'];
  if (!allowedStatements.includes(firstWord)) {
    return {
      status: 'ERROR',
      error: `Only SELECT and WITH statements are permitted. Found: ${firstWord || 'UNKNOWN'}`,
      executionTimeMs: 0,
      output: null,
      expected: null,
    };
  }

  if (dialect === 'postgres') {
    const pgViolation = validatePostgresStudentSQL(statements[0]);
    if (pgViolation) {
      return {
        status: 'ERROR',
        error: pgViolation,
        executionTimeMs: 0,
        output: null,
        expected: null,
      };
    }
  } else {
    const mysqlViolation = validateMysqlStudentSQL(statements[0]);
    if (mysqlViolation) {
      return {
        status: 'ERROR',
        error: mysqlViolation,
        executionTimeMs: 0,
        output: null,
        expected: null,
      };
    }
  }

  return sqlMutex.runExclusive(() => runWithHiddenDatasets(problem, statements, dialect, isSubmit));
}
