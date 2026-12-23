-- Who has used BBUI, and when they last marked the board as read (ms, UTC).
CREATE TABLE users (
  name TEXT NOT NULL PRIMARY KEY,
  last_visit INTEGER
) STRICT;
