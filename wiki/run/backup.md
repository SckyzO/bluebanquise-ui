---
icon: lucide/archive
---

# Back up and restore

BBUI's database holds what your team writes: notes, assignments, the logbook, the planned maintenances and the journal. By default it is one SQLite file, `/var/lib/bluebanquise-ui/bbui.db`. For PostgreSQL, go to [the end of the page](#postgresql).

`bbui` is the name of the container here: `docker ps` gives the name of yours.

## Back up

BBUI makes the copy while it runs:

```bash
docker exec bbui node /app/dist-server/bbui.js backup "/var/lib/bluebanquise-ui/bbui-$(date +%F).db"
```

```text
bbui: backup written to /var/lib/bluebanquise-ui/bbui-2026-12-28.db
```

Move the file to another machine. It holds everyone's notes, so keep it as private as the database.

The path is one inside the container. The data directory is the same inside and outside, which is why the file goes there. A backup never replaces a file: if the name is taken, the command exits with status 1 and says so:

```text
bbui: /var/lib/bluebanquise-ui/bbui-2026-12-28.db already exists
```

`cannot write …` means that the directory does not exist in the container, or that BBUI may not write in it.

Do not copy `bbui.db` yourself while BBUI runs. The last changes may still be in the file beside it, `bbui.db-wal`.

## Restore

What was written since the backup leaves the pages. As root, with the path of your backup in the second line:

```bash
cd /var/lib/bluebanquise-ui
backup=/root/bbui-2026-12-28.db
docker stop bbui &&
  cp "$backup" restored.db &&
  aside=$(mktemp -d aside.XXXXXX) &&
  find . -maxdepth 1 \( -name bbui.db -o -name bbui.db-wal -o -name bbui.db-shm \) -exec mv -t "$aside" {} + &&
  mv restored.db bbui.db &&
  chown 1000:1000 bbui.db &&
  docker start bbui
```

This sets the old database aside, puts the backup in its place and starts BBUI. The `bbui.db-wal` and `bbui.db-shm` files have to move too: left there, SQLite would mix the old changes into the backup.

Each step runs only if the one before it worked. If the block stops halfway, **do not start BBUI yet**: it could open the backup, or make a new, empty database. If the `aside.*` directory that the block has just made holds a `bbui.db`, move its files back over those in the data directory:

```bash
mv -f "$aside"/bbui.db* .
```

Then `docker start bbui` brings BBUI back as it was, and you can try again.

Once the block has gone through, check:

1. `docker logs --tail 5 bbui` shows a line that ends with `SQLite database at schema 5`, or `moved from schema` if the backup is from an older version. If it says `new SQLite database`, BBUI did not find the file.
2. The notes are on the pages.
3. Once you trust the result, delete the `aside.*` directory.

A backup made before you [removed a text](remove-a-secret.md) brings that text back. Remove it again.

A planned maintenance that somebody cancelled since the backup is back too, and BBUI runs it at its time. [Look at the plans](../scripts/index.md#follow-it) as soon as BBUI is up, and cancel it again.

An older BBUI refuses the backup of a newer one. See [Upgrade and go back](upgrade.md).

## PostgreSQL

BBUI's `backup` command is for SQLite only. Use PostgreSQL's own tools, with the address you gave BBUI, without its password: they ask for it.

```bash
(
  umask 077
  pg_dump --format=custom --file=bbui.dump \
    'postgresql://bbui@db.example.org/bbui?sslmode=verify-full&sslrootcert=/etc/bluebanquise-ui/ca.pem'
)
```

`umask 077` keeps the dump to you alone, and the parentheses keep it to this command. It holds everyone's notes: move it to another machine, and keep it as private as the database.

`sslmode=verify-full` encrypts the connection and checks the server. These tools then need `sslrootcert`, even if BBUI's address has none: the certificate of the authority, at its path on the machine that runs the command. For a public authority, write `sslrootcert=system`, with the tools of PostgreSQL 16 or later. If BBUI's address has no `sslmode`, leave both out.

To restore, stop BBUI. Create an empty database that belongs to its user, as an administrator of PostgreSQL, and fill it:

```bash
createdb --host=db.example.org --username=postgres --owner=bbui bbui_restored
pg_restore --no-owner \
  --dbname='postgresql://bbui@db.example.org/bbui_restored?sslmode=verify-full&sslrootcert=/etc/bluebanquise-ui/ca.pem' \
  bbui.dump
```

If `pg_hba.conf` names the database, add a line for `bbui_restored` and reload PostgreSQL first.

Then give BBUI [the address of that database](../install/database.md). If the address is in a file, change the file and run `docker start bbui`. If it is in `BBUI_DATABASE_URL`, remove the container and run a new one. To go back to an older version, follow [its own steps](upgrade.md#with-postgresql) instead.
