-- Which server does the store's own work, and when none did. Every time is in ms, UTC.

-- One row: the server that has the lease, by the id of its start, and its last heartbeat. A server
-- that stops empties `holder` and leaves the heartbeat.
CREATE TABLE worker (
  id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
  holder TEXT,
  heartbeat_at INTEGER
) STRICT;
INSERT INTO worker (id) VALUES (1);

-- Each time without a worker for more than 30 s, from the last heartbeat to the next.
CREATE TABLE gaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL
) STRICT;
