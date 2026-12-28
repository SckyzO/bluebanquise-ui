-- Who removed the text of a note or a logbook entry, when (ms, UTC) and why: null while the text is
-- there. `text` is then empty.
ALTER TABLE entries ADD COLUMN redacted_by TEXT;
ALTER TABLE entries ADD COLUMN redacted_at INTEGER;
ALTER TABLE entries ADD COLUMN redacted_reason TEXT;
