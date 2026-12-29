import { Socket } from 'node:net';
import {
  Client,
  DatabaseError,
  Pool,
  TypeOverrides,
  type ClientConfig,
  type PoolClient,
  type QueryResult,
} from 'pg';
import { reason } from '../oneLine';
import {
  CommitUnknown,
  DbError,
  Outage,
  perform,
  type Database,
  type Opened,
  type Statements,
  type Value,
} from './database';
import { migrate, type OpenOptions, type Session } from './migrations';

const LOCK_WAIT_MS = 5000;
/** For a connection, then for the answer to a query. */
const TIMEOUT_MS = 3000;
/** Less than TIMEOUT_MS, so that a write hears that it did not get the lock. */
const WRITE_LOCK_WAIT_MS = 2000;
/**
 * For a statement of a write, on the server: it would go on with one that BBUI gave up on, and keep
 * the lock. Between the two others, so that BBUI hears of each.
 */
const WRITE_STATEMENT_MS = 2500;
/**
 * Between two statements of a migration or of a write. Less than LOCK_WAIT_MS, so that the next
 * start gets the lock.
 */
const IDLE_MS = 3000;
const CLOSE_WAIT_MS = 1000;
const MAX_CONNECTIONS = 5;
/** Ours among the advisory locks of the database: "BBUI" in ASCII. */
const MIGRATION_LOCK = 0x42425549;
/** "BBUW": a write waits for the other writes, and not for a start. */
const WRITE_LOCK = 0x42425557;

const INT8 = 20; // The oid of BIGINT, and of count().

// SQLSTATE: https://www.postgresql.org/docs/current/errcodes-appendix.html
const LOCK_NOT_AVAILABLE = '55P03';
/** The connection, the login, the database, the resources, an operator, the system, PostgreSQL. */
const OUTAGE_CLASSES = new Set(['08', '28', '3D', '53', '57', '58', 'XX']);
/** The others: a read-only server, and a transaction it closed for its silence or its length. */
const OUTAGE_CODES = new Set(['25006', '25P03', '25P04', LOCK_NOT_AVAILABLE]);

/** The parameters of the URL that `pg` makes its TLS settings from. */
const TLS_PARAMETERS = new Set([
  'ssl',
  'sslmode',
  'sslrootcert',
  'sslcert',
  'sslkey',
  'sslnegotiation',
  'uselibpqcompat',
]);

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at BIGINT NOT NULL,
  app_version TEXT NOT NULL
)`;

/** `<host>:<port>`, which the query of the URL may give, as `pg` reads it. */
function address(url: string): string {
  // Not `new URL()`: its error holds the URL.
  const parsed = URL.parse(url);
  if (!parsed) throw new DbError('cannot open the PostgreSQL database: its URL is not valid');
  const { hostname, port, searchParams } = parsed;
  return `${searchParams.get('host') || hostname}:${searchParams.get('port') || port || 5432}`;
}

/** The URL without its TLS parameters. The rest stays as written: `URLSearchParams` would rewrite it. */
function withoutTls(url: string): string {
  // Each name is read as `pg` reads it: by the parser of URLs, which decodes it and drops a line break.
  const isTls = (parameter: string) =>
    [...new URL(`?${parameter}`, 'postgresql://host').searchParams.keys()].some((name) =>
      TLS_PARAMETERS.has(name)
    );
  return url.replace(/\?[^#]*/, (query) => {
    const parameters = query.slice(1).split('&');
    return `?${parameters.filter((parameter) => !isTls(parameter)).join('&')}`;
  });
}

/**
 * How to connect, with the TLS files already read. `pg` parses a URL again for each new client, and
 * reads its files each time: once one has gone, a pool would refuse the query that needs a client,
 * or, for one that was waiting, throw outside any promise and end the process.
 */
export function readConnection(url: string): ClientConfig {
  // This client never connects: it gives the settings as `pg` understands them. Its types have `ssl`
  // as a boolean, and no `sslNegotiation`.
  const { ssl, sslNegotiation } = new Client(url) as unknown as {
    ssl: ClientConfig['ssl'];
    sslNegotiation: ClientConfig['sslnegotiation'];
  };
  // `ssl` as it is, never a copy: `pg` hides the key from one.
  return { connectionString: withoutTls(url), ssl, sslnegotiation: sslNegotiation };
}

/**
 * `pg` parses what the server says in a `data` listener, and throws there when it cannot: that would
 * end the process. This socket fails instead, as one that the server cuts. Over TLS `pg` reads from
 * a TLSSocket it makes itself, which this does not cover: accepted.
 */
class DatabaseSocket extends Socket {
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    try {
      return super.emit(event as string, ...args);
    } catch (error) {
      if (event !== 'data') throw error;
      this.destroy(error as Error);
      return true;
    }
  }
}

/** The sockets of the connections, kept so that a server that says nothing cannot hold them open. */
class Sockets {
  private readonly open = new Set<Socket>();

  /** The `stream` option of `pg`. */
  readonly create = (): Socket => {
    const socket = new DatabaseSocket();
    this.open.add(socket);
    socket.once('close', () => this.open.delete(socket));
    return socket;
  };

  /** Resolves once `end` has ended the connections, which lose their sockets after a moment. */
  async closeAfter(end: () => Promise<void> | void): Promise<void> {
    const timer = setTimeout(() => {
      for (const socket of this.open) socket.destroy();
    }, CLOSE_WAIT_MS);
    try {
      await end();
      await Promise.all(
        [...this.open].map((socket) => new Promise((resolve) => socket.once('close', resolve)))
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/** `error` as an `Outage`, unless PostgreSQL, or `pg` before it, refused the statement. */
export function asOutage(error: unknown): unknown {
  // `pg` throws one for a value it cannot write.
  if (error instanceof TypeError) return error;
  // Only the server's errors have an SQLSTATE: "EPIPE", the code of a socket's, looks like one.
  const state = error instanceof DatabaseError ? error.code : undefined;
  const isOutage =
    state === undefined || OUTAGE_CLASSES.has(state.slice(0, 2)) || OUTAGE_CODES.has(state);
  return isOutage ? new Outage(reason(error)) : error;
}

/** What `asking` gives, its errors told apart. */
async function answerOf<T>(asking: Promise<T>): Promise<T> {
  try {
    return await asking;
  } catch (error) {
    throw asOutage(error);
  }
}

/** A client of the pool, which takes its own `error` listener off it at that very moment. */
function lend(pool: Pool, onError: (error: Error) => void): Promise<PoolClient> {
  return new Promise((resolve, reject) => {
    pool.connect((error, client) => {
      if (!client) return reject(asOutage(error));
      // Not once the promise resolves: an error may come before. With no listener, Node ends the
      // process.
      client.on('error', onError);
      resolve(client);
    });
  });
}

async function write<T>(pool: Pool, work: (tx: Statements) => Promise<T>): Promise<T> {
  let lost: Outage | null = null;
  const checkLost = () => {
    if (lost) throw lost;
  };
  const onError = (error: Error) => {
    lost ??= new Outage(reason(error));
  };
  const client = await lend(pool, onError);
  const run = async (sql: string, params?: Value[]): Promise<QueryResult> => {
    checkLost();
    try {
      return await answerOf(client.query(sql, params));
    } catch (error) {
      if (error instanceof Outage) lost ??= error;
      throw error;
    }
  };
  try {
    // READ COMMITTED by name, as a site may have another default: a write that waited for the lock
    // must see what the others did. A BBUI cut from the network says nothing to the server, which
    // would keep its lock for hours.
    await run(
      `BEGIN ISOLATION LEVEL READ COMMITTED;
       SET LOCAL lock_timeout = ${WRITE_LOCK_WAIT_MS};
       SET LOCAL statement_timeout = ${WRITE_STATEMENT_MS};
       SET LOCAL idle_in_transaction_session_timeout = ${IDLE_MS};
       SELECT pg_advisory_xact_lock(${WRITE_LOCK})`
    );
    const result = await perform(async (sql, params) => (await run(sql, params)).rows, work);
    // An outage before the COMMIT is sent leaves no doubt.
    checkLost();
    const { command } = await run('COMMIT').catch((error: unknown) => {
      throw error instanceof Outage ? new CommitUnknown(error.message) : error;
    });
    // PostgreSQL answers ROLLBACK, with no error, when a statement of the transaction has failed.
    if (command !== 'COMMIT') throw new Error(`PostgreSQL answered ${command} to a COMMIT`);
    return result;
  } catch (error) {
    // What went wrong matters more than a rollback that fails: that one loses the connection too.
    if (!lost) await run('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.off('error', onError);
    // A lost one is destroyed, and its transaction with it.
    client.release(lost !== null);
  }
}

async function prepare(client: Client, options: OpenOptions): Promise<Opened> {
  const { lockWaitMs = LOCK_WAIT_MS } = options;
  // Up to the lock only: a migration takes the time it needs.
  const within = (ms: number, text: string) => {
    const query = { text, query_timeout: ms }; // pg reads it, its types do not have it
    return client.query(query);
  };
  const session: Session = {
    run: async (sql) => void (await client.query(sql)),
    query: async (sql, params) => (await client.query(sql, params)).rows,
    copy: async () => null,
    goBack: () => 'restore your own copy',
  };
  await client.connect();
  // Named, as a site may have another default: a start that waited for the lock must then see what
  // the first one did.
  await within(TIMEOUT_MS, 'BEGIN ISOLATION LEVEL READ COMMITTED');
  // A start cut from the network says nothing to the server, which would keep its lock for hours.
  await within(
    TIMEOUT_MS,
    `SET LOCAL lock_timeout = ${lockWaitMs}; SET LOCAL idle_in_transaction_session_timeout = ${IDLE_MS}`
  );
  await within(lockWaitMs + TIMEOUT_MS, `SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`);
  await client.query(MIGRATIONS_TABLE);
  const opened = await migrate(session, options);
  await client.query('COMMIT');
  return opened;
}

/** Opens the database, which must exist, and migrates it. Its copies are the site's own. */
export async function openPostgres(
  url: string,
  options: OpenOptions & { log(line: string): void }
): Promise<Database> {
  const where = `the PostgreSQL database on ${address(url)}`;
  const sockets = new Sockets();
  const types = new TypeOverrides();
  types.setTypeParser(INT8, Number);

  let config: ClientConfig;
  let client: Client | null = null;
  let opened: Opened;
  try {
    config = {
      ...readConnection(url),
      connectionTimeoutMillis: TIMEOUT_MS,
      stream: sockets.create,
      types,
    };
    client = new Client(config);
    // A lost connection also fails the query at work. Without a listener, Node ends the process.
    client.on('error', () => {});
    opened = await prepare(client, options);
  } catch (error) {
    if (error instanceof DbError) throw error;
    const { code } = error as { code?: string };
    const advice = code === LOCK_NOT_AVAILABLE ? '. Another BBUI may be migrating it' : '';
    throw new DbError(`cannot open ${where}: ${reason(error)}${advice}`);
  } finally {
    // The server rolls back what was not committed. The sockets tell when it is over: `end()` never
    // resolves for one that could not even try to connect, as with a port out of range.
    await sockets.closeAfter(() => void client?.end());
  }

  const pool = new Pool({ ...config, max: MAX_CONNECTIONS, query_timeout: TIMEOUT_MS });
  // An idle connection was lost: the next query opens another. Without a listener, Node ends the process.
  pool.on('error', (error) => options.log(`lost a connection to ${where}: ${reason(error)}`));
  return {
    engine: 'postgresql',
    opened,
    query: async (sql, params) => (await answerOf(pool.query(sql, params))).rows,
    write: (work) => write(pool, work),
    // Only `VACUUM FULL` would, which locks the table, and the WAL, its archives and the replicas
    // are the site's: wiki/run/remove-a-secret.md gives the commands.
    forgetOverwritten: async () => {},
    close: () => sockets.closeAfter(() => pool.end()),
  };
}
