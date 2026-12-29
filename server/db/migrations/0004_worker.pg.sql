-- Which server does the store's own work, and when none did. Every time is in ms, UTC.

-- One row: the server that has the lease, by the id of its start, and its last heartbeat. A server
-- that stops empties `holder` and leaves the heartbeat.
CREATE TABLE worker (
  id BIGINT NOT NULL PRIMARY KEY CHECK (id = 1),
  holder TEXT,
  heartbeat_at BIGINT
);
INSERT INTO worker (id) VALUES (1);

-- Each time without a worker for more than 30 s, from the last heartbeat to the next.
CREATE TABLE gaps (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at BIGINT NOT NULL,
  ended_at BIGINT NOT NULL
);
