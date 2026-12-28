# Upgrade and go back

An upgrade replaces the container. The data stays in the database, which a new version may have to change. A changed database no longer opens with the old version, so keep two things before you start: the old image and a backup.

`bbui` is the name of the container here: `docker ps` gives the name of yours.

## Upgrade

1. Keep the old image.

    If you build the image yourself, the new one takes the name of the old one. First give the old one a second name. Do it once only: after the build, the same command would name the new image.

    ```bash
    docker tag bluebanquise-ui:latest bluebanquise-ui:previous
    ```

    Then get the new version, `v0.3.0` in this example, and build it:

    ```bash
    git fetch --tags
    git checkout v0.3.0
    make image
    ```

    If you run the released image, `ghcr.io/sckyzo/bluebanquise-ui`, write down the tag you run, and do not delete that image:

    ```bash
    docker inspect -f '{{.Config.Image}}' bbui
    ```

    Always run a version, such as `v0.2.0`. `latest` moves at each release, so it cannot take you back.

2. [Back up the database](backup.md). With PostgreSQL this is the only copy you will have.

3. Remove the container. The data directory is outside it and stays:

    ```bash
    docker stop bbui && docker rm bbui
    ```

4. Change the version in the file that holds your `docker run` command, `/root/bbui.sh` in [the installation](../install/start.md), and run it:

    ```bash
    sh /root/bbui.sh
    ```

    If you build the image yourself, there is nothing to change in the file.

5. Look at the line BBUI prints when it starts, with `docker logs bbui`. If the database had to change, the line ends with what was done. With SQLite, it also names the copy that BBUI made first:

    ```text
    SQLite database moved from schema 2 to 3, copy in bbui.db.schema-2.before-0.3.0
    ```

The schema is the version of the database's layout. The copy is in the data directory, and its name gives the schema it holds. BBUI keeps the three latest copies. If it cannot make the copy, on a full disk for example, it changes nothing and does not start.

A change of schema is done whole or not at all. If it fails, BBUI does not start, and the old image still opens the database.

## Go back

If the start line did not say `moved from schema`, the database has not changed. Remove the container, then give the `docker run` command with the old image.

Otherwise the old version refuses to start. With SQLite, it says:

```text
bbui: the database is at schema 3, this BBUI knows up to 2: run a newer image, or restore bbui.db.schema-2.before-0.3.0
```

You then have to put the copy back, and **you lose what was written since the upgrade**. With PostgreSQL, go to [the end of this section](#with-postgresql). With SQLite, as root, with the name of your copy in the second line:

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

If the block stops halfway, do not start BBUI yet: it could open the copy, or make a new, empty database. If the `aside.*` directory that the block has just made holds a `bbui.db`, move its files back over those in the data directory with `mv -f "$aside"/bbui.db* .`, then try again.

Once it is done, give the `docker run` command with the old image: `bluebanquise-ui:previous`, or `ghcr.io/sckyzo/bluebanquise-ui:` and the tag you wrote down.

A [text removed](remove-a-secret.md) since the upgrade is back on the pages: remove it again after the next upgrade.

The newer database is in `aside.*`. Delete it once you no longer need it.

### With PostgreSQL

BBUI makes no copy, and the message ends with `restore your own copy`: the dump you made before the upgrade.

1. Remove the container. Do not bring it back with `docker start`: it has the new image, which would change the restored database again.

    ```bash
    docker stop bbui && docker rm bbui
    ```

2. [Restore the dump into a new database](backup.md#postgresql), with the `createdb` and `pg_restore` commands.
3. Put the name of that database in the address you give BBUI, in [its file](../install/database.md#postgresql) or in `BBUI_DATABASE_URL`.
4. Give the `docker run` command with the old image. The start line ends with the old schema, such as `PostgreSQL database at schema 2`.

A [text removed](remove-a-secret.md) since the upgrade is back on the pages here too: remove it again after the next upgrade. The newer database is still on the server. Drop it once you no longer need it.

## From v0.2.0

- The database moves from schema 2 to 3. The copy holds every text written until then, so a text you remove later is still in it. See [Remove a secret from a note](remove-a-secret.md).
- BBUI now limits failed logins. If it listens on another address than `127.0.0.1`, [tell it which proxy to trust](logins.md).
