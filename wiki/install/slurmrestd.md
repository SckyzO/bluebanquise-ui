---
icon: lucide/cpu
---

# Connect slurmrestd

slurmrestd gives BBUI the running and pending jobs of Slurm. BBUI needs an account and a token to read them:

```bash
-e BBUI_SLURMRESTD_API=http://127.0.0.1:6820 \
-e BBUI_SLURMRESTD_USER=bbui-reader \
-e BBUI_SLURMRESTD_TOKEN_FILE=/etc/bluebanquise-ui/slurmrestd.token \
```

## 1. Check that Slurm takes tokens

BBUI shows slurmrestd a JWT token. Slurm must be set up for them, and slurmrestd must accept them:

```bash
scontrol show config | grep AuthAltTypes
```

You must see `auth/jwt`. If not, follow [Slurm's page on JWT](https://slurm.schedmd.com/jwt.html) first: it makes the key, sets `AuthAltTypes`, and says how to start slurmrestd.

## 2. Make an account

Give BBUI a system account of its own, with no privilege in Slurm. Never use `slurm` or `root`: whoever gets hold of the token can do what the account can. On the machine that runs `slurmctld`:

```bash
useradd --system --no-create-home --shell /usr/sbin/nologin bbui-reader
```

Slurm wants the same accounts, with the same numbers, across the cluster. If yours come from a directory such as LDAP, make this one there instead.

Then check that such an account sees everyone's jobs:

```bash
scontrol show config | grep PrivateData
```

If the line has `jobs`, Slurm hides the jobs of the others from this account. BBUI would say "No running job" on a busy cluster, so do not connect slurmrestd.

## 3. Write the token

These steps are for one machine that has BBUI and Slurm's commands. With two, read [the end of this section](#with-slurms-commands-on-another-machine) too.

The token file holds the token and nothing else. A token lives 30 minutes by default, so a script has to renew it. Make a group that can read it:

```bash
groupadd --system bbui-token
getent group bbui-token
```

Keep the number that the second command prints. Then write this script as `/usr/local/sbin/bbui-token`:

```bash
#!/bin/bash
set -euo pipefail
file=/etc/bluebanquise-ui/slurmrestd.token
umask 077
token=$(/usr/bin/scontrol token username=bbui-reader lifespan=3600)
[ -n "${token#SLURM_JWT=}" ]
echo "${token#SLURM_JWT=}" > "$file.new"
chgrp bbui-token "$file.new"
chmod 0640 "$file.new"
mv "$file.new" "$file"
```

`command -v scontrol` gives the path of yours: write it in full, since cron looks in few directories. `scontrol token` prints `SLURM_JWT=` before the token, and the script takes it off. If the answer is empty, the script stops and the old token stays. Only root and Slurm's own user can ask for the token of another account.

Run it, and look at the result:

```bash
chmod 0755 /usr/local/sbin/bbui-token
/usr/local/sbin/bbui-token
ls -l /etc/bluebanquise-ui/slurmrestd.token
```

You must see `-rw-r-----`, `root bbui-token`, and a size that is not 0.

Then have it run every 20 minutes, well before the hour is over, with this line in `/etc/cron.d/bbui-token`:

```text
*/20 * * * * root /usr/local/sbin/bbui-token
```

BBUI reads the file again when it changes, without a restart.

### With Slurm's commands on another machine

Make the group on BBUI's machine, `mgmt1` here: `--group-add` needs its number there. The script and its cron line go on the machine that has `scontrol`, and the script sends each new token:

```bash
#!/bin/bash
set -euo pipefail
token=$(/usr/bin/scontrol token username=bbui-reader lifespan=3600)
[ -n "${token#SLURM_JWT=}" ]
echo "${token#SLURM_JWT=}" | ssh root@mgmt1.example.org '
  set -e
  umask 077
  file=/etc/bluebanquise-ui/slurmrestd.token
  cat > "$file.new"
  [ -s "$file.new" ]
  chgrp bbui-token "$file.new"
  chmod 0640 "$file.new"
  mv "$file.new" "$file"'
```

root needs an ssh key that works with no password from one machine to the other. With this key, root of the Slurm machine is also root on `mgmt1`. Run the script by hand once, then look at the file on `mgmt1`.

## 4. Start BBUI with it

Add to the `docker run` command of [your installation](start.md) the three options at the top of this page, and a second `--group-add` with the number of `bbui-token`. Then remove the container and run the command:

```bash
docker stop bbui && docker rm bbui
```

- If slurmrestd is on another machine, use an `https://` address: in http, the token crosses the network in clear. If a private authority signed its certificate, [give BBUI the authority's own](packs.md#with-a-private-authority).
- BBUI asks for version `v0.0.46` of the API. `slurmrestd -d list` gives the versions yours has. For another one, add `-e BBUI_SLURMRESTD_VERSION=v0.0.45`, for example.

## 5. Check it

Log in as an operator and open the Slurm page. The Jobs tile gives the number of running and pending jobs: compare it with what root sees in `squeue -t RUNNING,PENDING`. BBUI leaves out the jobs in another state, such as suspended or completing.

If the tile gives no number, look at `docker logs bbui`:

| Log                                             | What to do                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `Can not use slurmrestd's token file …: ENOENT` | The file is not there. Run the script                                           |
| `Can not use slurmrestd's token file …: EACCES` | BBUI may not read it. Check the group of the file, and the second `--group-add` |
| `slurmrestd refused BBUI's request (401)`       | The token has expired, or is not that of the account                            |
| `slurmrestd gave an unexpected answer (404)`    | slurmrestd does not have this version of the API                                |
| `slurmrestd does not answer: ECONNREFUSED`      | Nothing listens at this address, seen from the container                        |

## What people see

Operators and admins see the jobs, and viewers do not. The browser gets eleven fields of each: its number, name, user, account, partition, nodes, CPUs, state, the reason Slurm gives, and when it was submitted and started. The rest, such as the command line and the working directory, stays on the server, and so does the token.

One answer of slurmrestd serves everyone for 15 seconds, however many pages are open.
