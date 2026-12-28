# Upgrade and go back

An upgrade replaces the container. The data stays in the database, which a new version may have to change. A changed database no longer opens with the old version, so keep two things before you start: the old image and a backup.

`bbui` is the name of the container here: `docker ps` gives the name of yours.

## Upgrade

### 1. Keep the old image

If you build the image yourself, the new one takes the name of the old one. Give the old one a second name first, then check out the new version and build it:

```bash
docker tag bluebanquise-ui:latest bluebanquise-ui:previous
make image
```

If you run the released image, `ghcr.io/sckyzo/bluebanquise-ui`, write down the tag you run:

```bash
docker inspect -f '{{.Config.Image}}' bbui
```

Always run a version, such as `v0.2.0`. `latest` moves at each release, so it cannot take you back. Do not delete the old image from the machine.

### 2. Back up the database

[Make a backup](backup.md). With PostgreSQL this is the only copy you will have.

### 3. Replace the container

Remove the old one. The data directory is outside it and stays:

```bash
docker stop bbui && docker rm bbui
```

Then run the `docker run` command of [your installation](../install/start.md) again, with the new image and the same options.

### 4. Read the start line

Look at the line BBUI prints when it starts, with `docker logs bbui`. If the database had to change, the line ends with what was done. With SQLite, it also names the copy that BBUI made first:

```text
SQLite database moved from schema 2 to 3, copy in bbui.db.schema-2.before-0.3.0
```

The schema is the version of the database's layout. The copy is in the data directory, and its name gives the schema it holds and the version that made it. BBUI keeps the three latest copies. If it cannot make the copy, on a full disk for example, it changes nothing and does not start.

A change of schema is done whole or not at all. If it fails, BBUI does not start, and the old image still opens the database.

## Go back

If the start line did not say `moved from schema`, the database has not changed. Remove the container, then give the `docker run` command with the old image.

Otherwise the old version refuses to start:

```text
bbui: the database is at schema 3, this BBUI knows up to 2: run a newer image, or restore bbui.db.schema-2.before-0.3.0
```

You then have to put the copy back, and **you lose what was written since the upgrade**. As root, with the name of your copy in the second line:

```bash
cd /var/lib/bluebanquise-ui
copy=bbui.db.schema-2.before-0.3.0
docker stop bbui &&
  cp "$copy" restored.db &&
  aside=$(mktemp -d aside.XXXXXX) &&
  find . -maxdepth 1 \( -name bbui.db -o -name bbui.db-wal -o -name bbui.db-shm \) -exec mv -t "$aside" {} + &&
  mv restored.db bbui.db &&
  chown 1000:1000 bbui.db &&
  docker rm bbui
```

Then give the `docker run` command with the old image: `bluebanquise-ui:previous`, or `ghcr.io/sckyzo/bluebanquise-ui:` and the tag you wrote down. Do not restart the container of the new version: it would change the copy again.

A [text removed](remove-a-secret.md) since the upgrade is back on the pages: remove it again after the next upgrade.

The newer database is in `aside.*`. Delete it once you no longer need it.

With PostgreSQL, BBUI makes no copy, and the message ends with `restore your own copy`. Stop BBUI, [restore the dump](backup.md) you made before the upgrade, then run the old image on it.

## From v0.2.0

- The database moves from schema 2 to 3. The copy holds every text written until then, so a text you remove later is still in it. See [Remove a secret from a note](remove-a-secret.md).
- BBUI now limits failed logins. If it listens on another address than `127.0.0.1`, [tell it which proxy to trust](logins.md).
