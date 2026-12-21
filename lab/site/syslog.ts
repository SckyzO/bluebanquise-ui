import { connect, type Socket } from 'node:net';
import type { SimLog, World } from '../../src/sim/world';

// The lines of the site as RFC 5424 syslog, the way rsyslog on the management host forwards them.

const FACILITY_KERNEL = 0;
const FACILITY_DAEMON = 3;
const SEVERITY = { info: 6, warning: 4, error: 3 } as const;

// The line the packs' APIs write, as `daemon.info` from the management host.
const AUDIT_PRIORITY = FACILITY_DAEMON * 8 + SEVERITY.info;
const AUDIT_HOST = 'mg1';

function message(priority: number, ts: number, host: string, app: string, text: string): string {
  return `<${priority}>1 ${new Date(ts).toISOString()} ${host} ${app} - - - ${text}`;
}

/** The syslog message of a line a host logs: `kern` for the kernel, `daemon` for any other unit. */
export function hostMessage(log: SimLog): string {
  const facility = log.unit === 'kernel' ? FACILITY_KERNEL : FACILITY_DAEMON;
  return message(facility * 8 + SEVERITY[log.level], log.ts, log.host, log.unit, log.text);
}

/** The syslog message of a line a pack prints to its journal, from the management host. */
export function auditMessage(entry: World['journal'][number]): string {
  return message(
    AUDIT_PRIORITY,
    entry.ts,
    AUDIT_HOST,
    `bluebanquise-${entry.pack}-api`,
    entry.line
  );
}

/**
 * The octet-counted frame of a message, as the loki role's rsyslog sends it: the count of bytes of
 * the message and its line feed, a space, the message, the line feed.
 */
export function frame(text: string): string {
  const body = `${text}\n`;
  return `${Buffer.byteLength(body)} ${body}`;
}

/** The host and port of a `<host>:<port>` address, or null when either part is missing or invalid. */
export function parseSyslogAddress(value: string): { host: string; port: number } | null {
  const match = /^(.+):(\d+)$/.exec(value);
  if (!match) return null;
  const port = Number(match[2]);
  return port >= 1 && port <= 65_535 ? { host: match[1] as string, port } : null;
}

export type SyslogSender = {
  /** Queues an unframed RFC 5424 message; it leaves in order once the connection is up. */
  send(message: string): void;
  /** Stops retrying and destroys the socket. Never waits on the peer. */
  close(): Promise<void>;
};

/**
 * A TCP sender to Alloy that behaves like rsyslog's forwarding without a disk queue: it connects at
 * once, reconnects every `retryMs` after a failure or a close, keeps at most `queueMax` frames
 * while it waits (the oldest go first, and are counted), and writes only as fast as the socket
 * takes. It logs an outage once, the return of the connection, and the lines it dropped. It never
 * keeps the process alive, neither its socket nor its retry: a site that fails to start still ends.
 */
export function createSyslogSender(opts: {
  host: string;
  port: number;
  log(line: string): void;
  retryMs?: number;
  queueMax?: number;
}): SyslogSender {
  const { host, port, log } = opts;
  const retryMs = opts.retryMs ?? 1000;
  const queueMax = opts.queueMax ?? 10_000;
  const target = `${host}:${port}`;
  const queue: string[] = [];
  let dropped = 0;
  let socket: Socket | null = null;
  let connected = false;
  let waitingForDrain = false;
  let inOutage = false;
  let errorReason = '';
  let timer: NodeJS.Timeout | null = null;
  let closed = false;

  // Writes while the socket takes it, then reports the drops once the queue is empty.
  function flush(): void {
    while (socket && connected && !waitingForDrain && queue.length > 0) {
      if (!socket.write(queue.shift() as string)) waitingForDrain = true;
    }
    if (queue.length === 0 && dropped > 0) {
      log(`syslog: ${dropped} lines dropped while ${target} was unreachable or not reading`);
      dropped = 0;
    }
  }

  function open(): void {
    timer = null;
    const current = connect({ host, port }).unref();
    socket = current;
    current.on('connect', () => {
      connected = true;
      waitingForDrain = false;
      if (inOutage) {
        inOutage = false;
        log(`syslog: connected to ${target}`);
      }
      flush();
    });
    current.on('drain', () => {
      waitingForDrain = false;
      flush();
    });
    current.on('error', (error: NodeJS.ErrnoException) => {
      errorReason = error.code ?? error.message;
      if (!inOutage && !closed) {
        inOutage = true;
        log(`syslog: ${target} unreachable (${errorReason}), retrying every ${retryMs} ms`);
      }
    });
    current.on('close', () => {
      connected = false;
      socket = null;
      if (!closed) timer = setTimeout(open, retryMs).unref();
    });
  }

  open();

  return {
    send(message) {
      if (closed) return;
      queue.push(frame(message));
      if (queue.length > queueMax) {
        queue.shift();
        dropped++;
      }
      flush();
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      const current = socket;
      if (!current) return Promise.resolve();
      return new Promise<void>((resolve) => {
        current.once('close', () => resolve());
        current.destroy();
      });
    },
  };
}
