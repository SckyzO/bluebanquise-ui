---
icon: lucide/eraser
---

# Remove a secret from a note

**Change the password first.** People may have read it, and BBUI cannot reach every copy. Then remove the text, so that nobody else reads it.

## Remove the text

You need the `admin` role. It works on a note and on a logbook entry.

1. Find the entry: in the Journal of a host, in the Journal tab of Operations, or in the thread of an issue. Search by node or by person. A search for the secret itself would stay in your browser's history.
2. Open the "…" at the end of its line and choose **Remove text…**.
3. Give a reason, such as "A password". Operators read it, so do not write the secret again.
4. Choose **Remove text**.

There is no undo. The entry stays, with its author, its time and its nodes. In place of the text, it says who removed it, when and why.

BBUI cannot remove a secret from these fields, so changing the password is the only remedy there:

- the part, the serial and the ticket of a logbook entry;
- the reason of an action that the journal recorded;
- the reason of a planned maintenance, of its cancel or of its early end;
- the reason of a removal.

## Clear the other copies

BBUI removes the text from its pages, its API and its database. Look for it yourself in:

- **Your backups.** Make a new one, then delete those that hold the text. Restoring one of them brings it back.
- **The copies made before an upgrade,** `bbui.db.schema-*` in the data directory. Without them you cannot [go back](upgrade.md) to the old version, so delete them once you trust the new one.
- **The `aside.*` directories** that a restore or a return to an old version left in the data directory.
- **The packs and Slurm,** if someone repeated the text as the reason of an action or of a planned maintenance.
- **The web server's log,** if someone searched for the secret: the address of the Journal tab holds the search, and so does a script's `GET /api/v1/journal?q=`.

The blocks of a disk can also keep what a deleted file held. BBUI's own log never holds the text of a note.

## With SQLite: check the log

BBUI writes the whole database again after a removal, so that no trace stays in the file. It answers nobody meanwhile. It needs as much free disk space as the size of the database, and about as much memory.

A full disk, or a backup under way, can hold this back. The text has left the pages, but the log (`docker logs bbui`) says:

```text
a removed text may still be in bbui.db or bbui.db-wal: database or disk is full. BBUI tries again every minute
```

Make room if the disk is full, then wait for this line:

```text
the removed texts have left bbui.db and bbui.db-wal
```

If BBUI restarts meanwhile, this line does not come. It is done if the new start does not print the first line again.

A backup made before it is done may hold the text. Make a new one and delete it.

Once a text has been removed, BBUI also does this at every start. If it stops right after `texts were removed from the database: writing it again, so that its files hold none`, give its container more memory.

## With PostgreSQL: run a VACUUM

PostgreSQL keeps the old text in the files of the table, where no query shows it. It may also keep it as a sample value in its statistics, where a query on `pg_stats` does show it. Run these two commands as the owner of the database, in this order. Do it at a quiet hour, since they lock the tables:

```sql
VACUUM (FULL, ANALYZE, VERBOSE) entries;
VACUUM (FULL, VERBOSE) pg_statistic;
```

The second one clears the old statistics from the files. Each prints this line:

```text
DETAIL:  0 dead row versions cannot be removed yet.
```

With another number than 0, the text may still be there. An older transaction, a replica or a replication slot needs the old rows: end it, then run both commands again.

A warning that says it skips a table means that this account does not own the database: nothing was cleared there.

The text also stays in PostgreSQL's write-ahead log (WAL), its archives and its replicas for as long as you keep them, and in its own log if it logs statements with their parameters.
