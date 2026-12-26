import mysql from 'mysql2/promise';
import pg from 'pg';

let pgTypesConfigured = false;
let activePool = null;
let activeDialect = null;

export function getDialect() {
  const usePostgres =
    Boolean(process.env.DATABASE_URL) || process.env.DB_DIALECT === 'postgres';
  return usePostgres ? 'postgres' : 'mysql';
}

function configurePgTypes() {
  if (pgTypesConfigured) return;
  pgTypesConfigured = true;

  // DATE (OID 1082) -> 'YYYY-MM-DD'
  pg.types.setTypeParser(1082, (val) => val);

  // TIMESTAMP WITHOUT TIME ZONE (OID 1114) -> 'YYYY-MM-DD HH:MM:SS'
  pg.types.setTypeParser(1114, (val) => {
    if (typeof val !== 'string') return val;
    return val.replace('T', ' ').slice(0, 19);
  });

  // TIMESTAMPTZ (OID 1184) -> 'YYYY-MM-DD HH:MM:SS' (UTC)
  pg.types.setTypeParser(1184, (val) => {
    if (typeof val !== 'string') return val;
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return val;
    return d.toISOString().replace('T', ' ').slice(0, 19);
  });
}

function resolvePgSsl(connectionString) {
  if (!connectionString) return false;
  try {
    const parsed = new URL(connectionString);
    const host = (parsed.hostname || '').toLowerCase();
    const sslmode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslmode === 'disable') return false;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return { rejectUnauthorized: false };
  } catch {
    const isLocal = /@(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(connectionString);
    return isLocal ? false : { rejectUnauthorized: false };
  }
}

export function getPool() {
  const dialect = getDialect();
  if (activePool && activeDialect === dialect) {
    return activePool;
  }

  if (dialect === 'postgres') {
    configurePgTypes();
    const connectionString = process.env.DATABASE_URL;
    const config = {
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: resolvePgSsl(connectionString),
    };
    if (connectionString) {
      config.connectionString = connectionString;
    } else {
      config.host = process.env.PGHOST || process.env.DB_HOST || '127.0.0.1';
      config.port = process.env.PGPORT
        ? Number(process.env.PGPORT)
        : process.env.DB_PORT
          ? Number(process.env.DB_PORT)
          : 5432;
      config.user = process.env.PGUSER || process.env.DB_USER || 'postgres';
      config.password =
        process.env.PGPASSWORD !== undefined
          ? process.env.PGPASSWORD
          : process.env.DB_PASSWORD !== undefined
            ? process.env.DB_PASSWORD
            : '';
      config.database = process.env.PGDATABASE || process.env.DB_NAME || 'postgres';
    }

    const pgPool = new pg.Pool(config);
    pgPool.on('error', (err) => {
      console.error('[PG Pool Error]', err.message);
    });
    activePool = pgPool;
    activeDialect = 'postgres';
    return activePool;
  }

  const mysqlPool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
    database: process.env.DB_NAME || 'sql_arena_sandbox',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    multipleStatements: true,
    dateStrings: true,
    supportBigNumbers: true,
  });

  activePool = mysqlPool;
  activeDialect = 'mysql';
  return activePool;
}

export async function query(sql, params) {
  const dialect = getDialect();
  const pool = getPool();
  if (dialect === 'postgres') {
    return params !== undefined ? pool.query(sql, params) : pool.query(sql);
  }
  const [rows, fields] = await pool.query(sql, params);
  return {
    rows: Array.isArray(rows) ? rows : [],
    fields,
    rowCount: Array.isArray(rows) ? rows.length : rows?.affectedRows ?? 0,
  };
}

export async function closePool() {
  if (!activePool) return;
  const toClose = activePool;
  activePool = null;
  activeDialect = null;
  try {
    const mig = await import('./db_migrations.js');
    mig.resetAppSchemaCache();
  } catch (_) {}
  await toClose.end();
}

export async function ensureAppSchema(options) {
  const mig = await import('./db_migrations.js');
  return mig.ensureAppSchema(options);
}

const poolCompat = {
  get pool() {
    if (getDialect() === 'mysql') {
      return getPool().pool;
    }
    return getPool();
  },
  async query(sqlOrOpts, params) {
    const dialect = getDialect();
    const pool = getPool();
    if (dialect === 'postgres') {
      const sql = typeof sqlOrOpts === 'string' ? sqlOrOpts : sqlOrOpts?.sql;
      const res = params !== undefined ? await pool.query(sql, params) : await pool.query(sql);
      return [res.rows, res.fields];
    }
    return pool.query(sqlOrOpts, params);
  },
  async getConnection() {
    const dialect = getDialect();
    const pool = getPool();
    if (dialect === 'postgres') {
      const client = await pool.connect();
      let released = false;
      return {
        async query(sqlOrOpts, params) {
          const sql = typeof sqlOrOpts === 'string' ? sqlOrOpts : sqlOrOpts?.sql;
          const res =
            params !== undefined ? await client.query(sql, params) : await client.query(sql);
          return [res.rows, res.fields];
        },
        release(destroyOrErr) {
          if (released) return;
          released = true;
          client.release(destroyOrErr);
        },
        destroy() {
          if (released) return;
          released = true;
          client.release(true);
        },
      };
    }
    return pool.getConnection();
  },
  async end() {
    await closePool();
  },
};

export default poolCompat;
