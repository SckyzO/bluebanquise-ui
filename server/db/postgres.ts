import { Socket } from 'node:net';
import { Client, Pool, TypeOverrides, type ClientConfig } from 'pg';
import { DbError, type Database, type Opened } from './database';
import { migrate, type OpenOptions, type Session } from './migrations';

const LOCK_WAIT_MS = 5000;
/** For a connection, then for the answer to a query. */
const TIMEOUT_MS = 3000;
const CLOSE_WAIT_MS = 1000;
const MAX_CONNECTIONS = 5;
/** Ours among the advisory locks of the database: "BBUI" in ASCII. */
const MIGRATION_LOCK = 0x42425549;

const INT8 = 20; // The oid of BIGINT, and of count().
const LOCK_NOT_AVAILABLE = '55P03'; // https://www.postgresql.org/docs/current/errcodes-appendix.html

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at BIGINT NOT NULL,
  app_version TEXT NOT NULL
)`;

/** What `pg` or the server says, on one line. Only the message: the error itself may hold the URL. */
function reason(error: unknown): string {
  const { message, code } = error as { message: string; code?: string };
  // Node gives no message when `localhost` refuses on both its addresses.
  return (message || code || 'unknown error').replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** `<host>:<port>`, which the query of the URL may give, as `pg` reads it. */
function address(url: string): string {
  const { hostname, port, pathname, search, hash, searchParams } = new URL(url);
  // `a@b/c` as a password: the parser takes `b` for the host, and a message would show it.
  if ((pathname + search + hash).includes('@')) {
    throw new DbError(
      'cannot open the PostgreSQL database: its URL has an "@" after the host. Write it as %40, and "/", "?" and "#" as %2F, %3F and %23 in a password'
    );
  }
  return `${searchParams.get('host') || hostname}:${searchParams.get('port') || port || 5432}`;
}

/** The sockets of the connections, kept so that a server that says nothing cannot hold them open. */
class Sockets {
  private readonly open = new Set<Socket>();

  /** The `stream` option of `pg`. */
  readonly create = (): Socket => {
    const socket = new Socket();
    this.open.add(socket);
    socket.once('close', () => this.open.delete(socket));
    return socket;
  };

  /** Resolves once `end` has ended the connections, which lose their sockets after a moment. */
  async closeAfter(end: () => Promise<void>): Promise<void> {
    const timer = setTimeout(() => {
      for (const socket of this.open) socket.destroy();
    }, CLOSE_WAIT_MS);
    await end();
    await Promise.all(
      [...this.open].map((socket) => new Promise((resolve) => socket.once('close', resolve)))
    );
    clearTimeout(timer);
  }
}

async function prepare(client: Client, options: OpenOptions): Promise<Opened> {
  const session: Session = {
    run: async (sql) => void (await client.query(sql)),
    query: async (sql, params) => (await client.query(sql, params)).rows,
    copy: async () => null,
    goBack: () => 'restore your own copy',
  };
  await client.connect();
  // Named, as a site may have another default: a start that waited for the lock must then see what
  // the first one did.
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  await client.query(`SET LOCAL lock_timeout = ${options.lockWaitMs ?? LOCK_WAIT_MS}`);
  await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`);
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
  const config: ClientConfig = {
    connectionString: url,
    connectionTimeoutMillis: TIMEOUT_MS,
    stream: sockets.create,
    types,
  };

  let client: Client | null = null;
  let opened: Opened;
  try {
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
    // The server rolls back what was not committed.
    await sockets.closeAfter(async () => client?.end());
  }

  const pool = new Pool({ ...config, max: MAX_CONNECTIONS, query_timeout: TIMEOUT_MS });
  // An idle connection was lost: the next query opens another. Without a listener, Node ends the process.
  pool.on('error', (error) => options.log(`lost a connection to ${where}: ${reason(error)}`));
  return {
    engine: 'postgresql',
    opened,
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    close: () => sockets.closeAfter(() => pool.end()),
  };
}
