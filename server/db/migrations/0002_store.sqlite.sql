-- What the team writes: notes, logbook entries, actions and claims. Every time is in ms, UTC.

-- The journal, in one list: the notes and the logbook of a host are queries on it. `hosts` is the
-- node set as it was written, folded (`c[001-004]`), empty for an action on no host.
CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  hosts TEXT NOT NULL,
  action TEXT,
  text TEXT NOT NULL,
  part TEXT,
  serial TEXT,
  ticket TEXT,
  out_since INTEGER,
  batches INTEGER,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX entries_created_at ON entries (created_at, id);

-- The same hosts, one per row, for the search by host.
CREATE TABLE entry_hosts (
  entry_id INTEGER NOT NULL REFERENCES entries (id),
  host TEXT NOT NULL,
  PRIMARY KEY (host, entry_id)
) STRICT;

CREATE TABLE claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author TEXT NOT NULL,
  since INTEGER NOT NULL
) STRICT;

-- The host is the key: the database itself refuses a host in two claims.
CREATE TABLE claim_hosts (
  host TEXT NOT NULL PRIMARY KEY,
  claim_id INTEGER NOT NULL REFERENCES claims (id)
) STRICT;

-- When a page first saw each issue of the board.
CREATE TABLE first_seen (
  key TEXT NOT NULL PRIMARY KEY,
  at INTEGER NOT NULL,
  last_sent_at INTEGER NOT NULL
) STRICT;

-- One row: the number that moves with each write.
CREATE TABLE revision (
  id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
  value INTEGER NOT NULL
) STRICT;
INSERT INTO revision (id, value) VALUES (1, 0);
