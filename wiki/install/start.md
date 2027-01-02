---
icon: lucide/rocket
---

# Start BBUI

Six steps, on the management node, as root. They put BBUI beside Apache and the packs, at `https://mgmt1.example.org/webui/bbui/`: write the name of your own machine in place of `mgmt1.example.org`. Check first [what your site needs](requirements.md).

1. **Get the image.** Take the latest version in [the list](https://github.com/SckyzO/bluebanquise-ui/tags) and pull it, with its number in place of `X.Y.Z`:

    ```bash
    docker pull ghcr.io/sckyzo/bluebanquise-ui:vX.Y.Z
    ```

    Or build it yourself, which needs `git`, `make` and `flock`:

    ```bash
    git clone https://github.com/SckyzO/bluebanquise-ui
    cd bluebanquise-ui
    git checkout vX.Y.Z
    make image
    ```

    You must see the image in the list that `docker image ls` gives. The one you build is called `bluebanquise-ui:latest`.

2. **Find the group that reads the accounts.** BBUI runs as uid 1000, and people log in with the accounts of the packs:

    ```bash
    stat -c '%g %A %n' /etc/bluebanquise/webui /etc/bluebanquise/webui/users.yml
    ```

    ```text
    990 drwxr-x--- /etc/bluebanquise/webui
    990 -rw-r----- /etc/bluebanquise/webui/users.yml
    ```

    You must see a number at the start of each line, here 990, and an `r` in the middle three letters, those of the group. Keep the number for step 4. The packs read this file too, so leave its owner and its group as they are.

    If the group has no `r`, BBUI cannot read the file. Give it to the group, whose members can then read the password hashes:

    ```bash
    chmod g+rx /etc/bluebanquise/webui
    chmod g+r /etc/bluebanquise/webui/users.yml
    ```

    Do the same for the directory `users.d` beside it and its files, if you have one. If a tool such as Ansible writes these files on your site, make the change there.

3. **Make the two directories of BBUI.** These steps use SQLite. For PostgreSQL, read [Choose the database](database.md) first: BBUI does not move the data from one to the other. One directory is for the database, which belongs to uid 1000, and the other for the files you will give BBUI later.

    ```bash
    install -d -o 1000 -g 1000 -m 0700 /var/lib/bluebanquise-ui
    install -d -m 0755 /etc/bluebanquise-ui
    ls -ldn /var/lib/bluebanquise-ui
    ```

    You must see `drwx------` and `1000 1000`. Then see whether somebody has this number on the machine:

    ```bash
    getent passwd 1000
    ```

    If it prints an account, whoever has it can read the whole database. Go on only if that person may read everyone's notes. Otherwise, run BBUI on a machine where nobody has this number.

4. **Start it.** Put this in a file, such as `/root/bbui.sh`: an upgrade runs the same command again.

    ```bash
    docker run -d --name bbui --restart unless-stopped \
      --read-only --tmpfs /tmp --network host --group-add 990 \
      -v /etc/bluebanquise/webui:/etc/bluebanquise/webui:ro \
      -v /etc/bluebanquise-ui:/etc/bluebanquise-ui:ro \
      -v /var/lib/bluebanquise-ui:/var/lib/bluebanquise-ui \
      -e BBUI_MODE=live \
      -e BBUI_LISTEN=127.0.0.1:8099 \
      -e BBUI_BASE_PATH=/webui/bbui/ \
      -e BBUI_CLUSTER_NAME=zephyr \
      -e BBUI_PACKS_URL=https://mgmt1.example.org/webui \
      -e BBUI_LOKI_API=http://127.0.0.1:3100 \
      ghcr.io/sckyzo/bluebanquise-ui:vX.Y.Z
    ```

    Change four things: the number after `--group-add` (write the option twice if step 2 gave two numbers), the name of your cluster, the address of the packs, and the version on the last line. If you built the image, that line is `bluebanquise-ui:latest`.

    Give Loki's address if it is on another machine, or leave its line out if you have no Loki. If Alertmanager or Prometheus is not on this machine, add [its address](../configure/variables.md).

    Then run the file with `sh /root/bbui.sh`, and look at the log:

    ```bash
    docker logs bbui
    ```

    ```text
    bbui: serving live on 127.0.0.1:8099 under /webui/bbui/, 4 WebUI user(s), new SQLite database at schema 5
    bbui: BBUI_SERVICE_PASSWORD_FILE is not set: assignments do not end by themselves, and nobody can plan a maintenance
    ```

    You must see the first line, with the number of your accounts. With 0, nobody can log in. The second one is about [an account you can add later](packs.md#let-bbui-end-the-claims). If the first line is not there, the last one says why: see [Troubleshooting](../run/troubleshooting.md). To try again, remove the container first, with `docker rm -f bbui`.

5. **Open the way in Apache.** Add this to the https virtual host that serves the packs:

    ```apache
    RedirectMatch "^/webui/bbui$" "/webui/bbui/"
    ProxyPass "/webui/bbui/" "http://127.0.0.1:8099/webui/bbui/"
    ProxyPassReverse "/webui/bbui/" "http://127.0.0.1:8099/webui/bbui/"
    <Location "/webui/bbui/relay/">
        AddOutputFilterByType DEFLATE application/json
    </Location>
    ```

    The `<Location>` compresses the answers of the tools, for people on a slow link. It needs `mod_deflate` and `mod_filter`; leave it out if you do not have them. Then check the file, reload Apache, and ask for the page without a login. The service is `httpd` here, and `apache2` on Debian and Ubuntu:

    ```bash
    apachectl configtest
    systemctl reload httpd
    curl -sI https://mgmt1.example.org/webui/bbui/ | grep -i -e '^HTTP' -e '^www-auth'
    ```

    You must see `Syntax OK`, then a 401 that asks for a login:

    ```text
    HTTP/1.1 401 Unauthorized
    WWW-Authenticate: Basic realm="BlueBanquise"
    ```

    If `curl` prints nothing, it does not accept the certificate: add `-k` for this check. A 503 means that Apache does not reach BBUI: look at step 4 again.

6. **Log in.** Open `https://mgmt1.example.org/webui/bbui/` in a browser. It asks for a user and a password: give those you use for the packs.

    You must see the Overview, with the name of your cluster in the sidebar and your hosts on the map. At the top right, "6 services OK" says that all the tools answer, and a red banner names one that does not. The number is lower without Loki or one of the packs.

## Next

- [Look at the screens](../use/index.md), and at [what the states mean](../use/states.md).
- [Connect the packs](packs.md), so that people can write notes on the hosts.
- [Connect slurmrestd](slurmrestd.md), to see the Slurm jobs.
- [Match your site's names](../configure/names.md), if alerts or charts do not find their host, and set the time zone of Slurm's server.
- [See what works on a live site](live-site.md), and what does not yet.
- [Plan the backups](../run/backup.md), before your team writes.
- [Watch BBUI](../run/watch.md) with your own tools.

## Keep it safe

- **Serve it in https only.** The browser sends the password with every request.
- **Let nothing but Apache reach BBUI's port.** Whoever connects to it directly sends their password in clear. On `127.0.0.1`, only the machine itself can.
- **Mount the directories, not the files.** When a tool replaces a file, a container that mounts the file alone keeps the old one.
- **Do not give your files to uid 1000,** apart from the data directory. That number may be somebody's account on the machine: see step 3.

## Without `--network host`

With `--network host`, `127.0.0.1` is the machine, where BBUI finds the tools. Without it, `127.0.0.1` is the container itself. Change these options of step 4:

- `-p 127.0.0.1:8099:8099` in place of `--network host`. A bare `-p 8099:8099` would open the port to the network.
- `BBUI_LISTEN=0.0.0.0:8099`.
- `BBUI_TRUSTED_PROXY`, [the address Apache comes from](../run/logins.md#tell-bbui-which-proxy-to-trust), for the limit of failed logins.
- `BBUI_ALERTMANAGER_API`, `BBUI_PROMETHEUS_API` and the other addresses, each one that the container can reach.

## With several windows open

Over HTTP/1.1, all the windows of a browser share six connections to a site. If people keep several open, serve the site over HTTP/2: load `mod_http2` and write `Protocols h2 http/1.1` in the virtual host. Apache's `prefork` module does not do HTTP/2.
