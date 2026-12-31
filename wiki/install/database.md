---
icon: lucide/database
---

# Choose the database

BBUI keeps what people write in it in a database of its own: the notes, the claims, the logbook and the journal. It also keeps when each person last read what is new.

Take SQLite, unless you already run a PostgreSQL that you back up. Choose before your team writes: BBUI does not move the data from one to the other.

## SQLite, the default

There is nothing to install or to set. The database is one file, `/var/lib/bluebanquise-ui/bbui.db`, in the directory that [step 3 of the installation](start.md) makes.

- **Mount that directory.** Without it, BBUI does not start: the data would go away with the container.
- **Keep it on a local disk,** not on NFS.
- **Leave it to uid 1000,** which BBUI runs as.

Once BBUI has started, look for the file on the machine itself:

```bash
ls -l /var/lib/bluebanquise-ui/bbui.db
```

If it is there, the data stays when the container goes away. If it is not, look at the `-v` options of your command.

Then [plan the backups](../run/backup.md).

## PostgreSQL

BBUI works with PostgreSQL 15 or later. The server must let BBUI's machine in: `listen_addresses` in `postgresql.conf`, and a line for the user and the database in `pg_hba.conf`.

1. **Create the user and an empty database that belongs to it,** in `psql`, as an administrator of PostgreSQL. The second line asks for the password:

    ```sql
    CREATE ROLE bbui LOGIN;
    \password bbui
    CREATE DATABASE bbui OWNER bbui;
    ```

2. **Make a file for the address,** which only root and a group of its own can read. The last command prints the number of the group:

    ```bash
    groupadd --system bbui-db
    install -g bbui-db -m 0640 /dev/null /etc/bluebanquise-ui/database-url
    getent group bbui-db
    ```

3. **Write the address in it,** on one line, with an editor:

    ```text
    postgresql://bbui:PASSWORD@db.example.org/bbui?sslmode=verify-full
    ```

    In the password, write `%` as `%25`, `@` as `%40`, `/` as `%2F`, `?` as `%3F` and `#` as `%23`.

4. **Start BBUI with it.** Add these options to the `docker run` command of [your installation](start.md), with the number of the group in place of 991. Then remove the container with `docker stop bbui && docker rm bbui` and run the command:

    ```bash
    --group-add 991 \
    -e BBUI_DATABASE_URL_FILE=/etc/bluebanquise-ui/database-url \
    ```

    You must see `new PostgreSQL database at schema 5` at the end of the start line.

You no longer need the mount of `/var/lib/bluebanquise-ui`. An address without a password can go in `BBUI_DATABASE_URL`, with no file. Do not put a password there: `docker inspect` shows it.

### Several BBUI on one database

Several BBUI can share a PostgreSQL database, on one machine or more. With SQLite, run only one.

- **Give them all the same settings,** but for the address below: the address of the database, the same `config.json.template`, and the same [account on the packs](packs.md#let-bbui-end-the-claims). One of them at a time ends the claims and runs the planned maintenances, and another takes over when it stops. [Watch it](../run/watch.md#version) says how to see which one.
- **Give each one its own address:** on one machine, another port in `BBUI_LISTEN` and another container name. When one stops, the others still serve the pages, if your proxy sends the requests to them.
- **Put the same accounts on each machine,** in `users.yml` and `users.d`.
- **Keep the clocks of their machines in step,** with NTP for example.
- **Each one counts the failed logins** [by itself](../run/logins.md#the-limit-of-failed-logins).
- **Before an upgrade, [stop them all](../run/upgrade.md#several-bbui-on-one-database).**

### Encryption

`sslmode=verify-full` encrypts the connection and checks the certificate of the server. `require`, `prefer` and `verify-ca` do the same, with a warning at the start. **With no `sslmode`, nothing is encrypted,** neither the notes nor the login: leave it out only when PostgreSQL is on the same machine.

If a private authority signed the certificate, put the authority's own in `/etc/bluebanquise-ui` and name it at the end of the address:

```text
postgresql://bbui:PASSWORD@db.example.org/bbui?sslmode=verify-full&sslrootcert=/etc/bluebanquise-ui/ca.pem
```

BBUI reads this file when it starts. After you renew it, restart BBUI.
