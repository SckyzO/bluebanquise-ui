---
icon: lucide/circle-arrow-up
---

# Upgrade and go back

An upgrade replaces the container. The data stays in the database, which a new version may have to change. A changed database no longer opens with the old version, so keep two things before you start: the old image and a backup.

The [changelog](https://github.com/SckyzO/bluebanquise-ui/blob/main/CHANGELOG.md) says what each version brings. Read the part of the version you install, and of each one you skip.

`bbui` is the name of the container here: `docker ps` gives the name of yours.

## Upgrade

1. Keep the old image.

    If you build the image yourself, the new one takes the name of the old one. First give the old one a second name. Do it once only: after the build, the same command would name the new image.

    ```bash
    docker tag bluebanquise-ui:latest bluebanquise-ui:previous
    ```

    Then get the new version, `v0.4.0` in this example, and build it:

    ```bash
    git fetch --tags
    git checkout v0.4.0
    make image
    ```

    If you run the released image, `ghcr.io/sckyzo/bluebanquise-ui`, write down the tag you run, and do not delete that image:

    ```bash
    docker inspect -f '{{.Config.Image}}' bbui
    ```

    Always run a version, such as `v0.4.0`. `latest` moves at each release, so it cannot take you back.

2. [Back up the database](backup.md). With PostgreSQL this is the only copy you will have.

3. Remove the container. The data directory is outside it and stays. If [several BBUI share a database](#several-bbui-on-one-database), remove them all.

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
    SQLite database moved from schema 3 to 5, copy in bbui.db.schema-3.before-0.4.0
    ```

The schema is the version of the database's layout. The copy is in the data directory, and its name gives the schema it holds. BBUI keeps the three latest copies. If it cannot make the copy, on a full disk for example, it changes nothing and does not start.

A change of schema is done whole or not at all. If it fails, BBUI does not start, and the old image still opens the database.

### Several BBUI on one database

Remove [all of them](../install/database.md#several-bbui-on-one-database) before you start the first new one. The new one changes the database. An old one that still runs does not notice, and goes on with a database that it does not know.

Start one, wait for its start line, then start the others. One that starts too early waits 5 seconds, then stops with `Another BBUI may be migrating it`. It changes nothing: start it again, unless Docker does it for you.

To go back, remove them all too, before you restore the database.

## Go back

A version from before the planned maintenances runs none, and brings no node back. [Cancel or end the plans](../scripts/index.md#cancel-it-or-end-it-early) first, and wait until their nodes are back.

If the start line did not say `moved from schema`, the database has not changed. Remove the container, then give the `docker run` command with the old image.

If the start line said `moved from schema`, the old version refuses to start. With SQLite, it says:

```text
bbui: the database is at schema 5, this BBUI knows up to 3: run a newer image, or restore bbui.db.schema-3.before-0.4.0
```

You then have to put the copy back, and **you lose what was written since the upgrade**. With PostgreSQL, go to [the end of this section](#with-postgresql). With SQLite, as root, with the name of your copy in the second line:

```bash
cd /var/lib/bluebanquise-ui
copy=bbui.db.schema-3.before-0.4.0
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
4. Give the `docker run` command with the old image. The start line ends with the old schema, such as `PostgreSQL database at schema 3`.

A [text removed](remove-a-secret.md) since the upgrade is back on the pages here too: remove it again after the next upgrade. The newer database is still on the server. Drop it once you no longer need it.

## From v0.4.0

There is nothing to change: your variables and your `config.json.template` still work. The database stays at schema 5, so to go back you only need the old image.

If the container has a memory limit, give it [1 GB](../install/requirements.md): a large journal needs up to 600 MB.

After the upgrade, reload the pages that were open. Until then, they are still those of v0.4.0.

[`overview.widgets`](../configure/tiles.md#the-map-and-the-widgets) takes two new names, `allocated` and `power`. v0.4.0 does not know them: if you go back, it leaves them out, and a banner says so.

The pages now say "assignment" where they said "claim". For your scripts, the calls and the answers keep their form and their names: it is still `/claims`. Three texts change, if something of yours looks for them:

- A release that BBUI refuses says `c001 is assigned to alice, not to jdoe.` or `c001 is not assigned to anyone.`
- Without an account on the packs, the log says at the start that `assignments do not end by themselves`.
- The `text` of a `not started` entry can give several reasons, each with the nodes it held, such as `already in a running job (c003)`.

## From v0.3.1

Your variables and your `config.json.template` still work, with nothing to add. v0.3.1 ignores the new settings, so you can make them before the upgrade, and leave them if you go back.

Before the upgrade:

- **Make the backup.** The database moves from schema 3 to 5. With PostgreSQL, BBUI makes no copy of its own.
- **If [several BBUI share a database](#several-bbui-on-one-database),** stop them all first.
- **If an account of the packs is called `bbui`,** give it another name. BBUI now uses this one for [its own account](../install/packs.md#let-bbui-end-the-claims).

After it:

- Reload the pages that were open. Until then, they are still those of v0.3.1.
- Look at the Overview. Its tiles now take the color of their state: [`overview.tilesColor`](../configure/tiles.md#how-the-first-row-starts) turns it off.
- Look at the racks, if your packs give the groups of the hosts. A group called `rack1` is now a rack, and `iceberg2` an island: [`hosts.rackPrefix` and `hosts.islandPrefix`](../configure/names.md#racks-and-islands) change it.
- To let BBUI end the assignments and run the [planned maintenances](../install/live-site.md#planned-maintenances), [make its account](../install/packs.md#let-bbui-end-the-claims). Until then, both stay off.

For your scripts, the calls and what they send stay the same. The answers change a little, mostly once BBUI has its account:

- An assignment can end before your script releases it. The release then gets a 409: nothing is left to release.
- `GET /status` has a new field, `worker`. It is `null` without the account.
- In the journal, an entry made by a plan has the id of the plan in `plan`, which was always `null`.
- A node set can have up to 30,000 nodes, in place of 10,000.

New calls [plan a maintenance](../scripts/index.md#plan-a-maintenance).

## From v0.2.0

Your variables still work, and so does your `config.json.template` if you have one. There is one key to add if you use Grafana Explore. v0.2.0 ignores the new settings, so you can make them before the upgrade, and leave them if you go back.

Before the upgrade:

- **Make the backup.** The database moves from schema 2 to 5. With PostgreSQL, BBUI makes no copy of its own.
- **If you set `BBUI_EXPLORE_URL`,** give [`logs.datasource`](../configure/names.md#logs), the uid of Loki in your Grafana. v0.2.0 took `loki` for it. Without this key, the links that open the logs in Explore are gone: "Open in Loki" on the page of a host, and "Open in Explore" on the logs. It has no variable: if you have no `config.json.template` yet, [make one](../configure/index.md#use-a-template).
- **Check `BBUI_PACKS_URL`.** BBUI now needs it each time somebody writes on a page. With a wrong address, the page says "Not saved". [Connect the packs](../install/packs.md#check-it) says how to check it.
- **If BBUI listens on another address than `127.0.0.1`,** [tell it which proxy to trust](logins.md#tell-bbui-which-proxy-to-trust). Until then, it does not limit the failed logins.
- **If you have an account called `logout`,** rename it. BBUI now keeps this name for itself, ignores the account and says so in its log.
- **Look for a script that still uses an old password.** After ten failures in five minutes, BBUI refuses every login from that address, good ones too, and people behind the same NAT or bastion share it. With [a load balancer in front of Apache](logins.md#with-a-load-balancer), it is everybody. If your `users.yml` has a `login` section for the packs, BBUI now follows it.

After it:

- Reload the pages that were open. Until then, they are still those of v0.2.0.
- Write a note from Operations. If BBUI saves it, `BBUI_PACKS_URL` is right.
- The copy of the database, or your dump, holds every text written until then. A text you remove later is still in it: see [Remove a secret from a note](remove-a-secret.md).
- If you had already given BBUI the address of Loki or slurmrestd, operators now see the logs and the jobs. For the logs, check that [the selector and the labels](../configure/names.md#logs) are those of your site. With another selector than yours, the Logs page is empty.
- A viewer no longer gets the comment and the author of a silence.
- On the Slurm map, a node that works is green and a free one blue, in the default style. A color that you have set for these states stays. If two states now look the same in your style, a banner names them.

For your scripts, the calls and what they send stay the same. The answers change a little:

- A note can have several lines, so its `text` can hold `\n`.
- Each note and each entry has a new field, `redacted`. It is `null` as long as nobody removed the text. After that, it says who removed it, when and why, and `text` is `null`.
- The journal has entries of a new kind, `removal`.
- After too many failed logins, the answer is a [429](../scripts/api.md#errors).
