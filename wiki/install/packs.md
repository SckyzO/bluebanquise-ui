---
icon: lucide/package
---

# Connect the packs

BBUI meets the packs in three ways:

- **The browser** asks them for what the pages show, at `/webui/<pack>/api/` on the address of the page. There is nothing to set, as long as Apache serves BBUI and the packs under the same name.
- **BBUI's server** asks for the cluster's host list when somebody writes a note, an assignment or a repair, to check that the host exists. It needs an address, `BBUI_PACKS_URL`.
- **BBUI's server works with them by itself.** It asks every 30 seconds whether the nodes that somebody took are back in production, and it drains and brings back the nodes of the planned maintenances. It needs [an account of its own](#let-bbui-end-the-claims), and does neither if you give it none.

```bash
-e BBUI_PACKS_URL=https://mgmt1.example.org/webui
```

Add this option to the `docker run` command of [your installation](start.md). To change it on a container that runs, remove the container with `docker stop bbui && docker rm bbui` and give the command again: the data stays.

## Which address

- **In https, give the name that is in the certificate.** An IP address or `127.0.0.1` fails the check of the certificate.
- **Do not count on a redirect.** The default is `http://127.0.0.1/webui`. If your Apache sends it to https, set the https address: BBUI does not follow a redirect, which could take the login somewhere else.
- **Use http only when Apache is on the same machine.** BBUI sends the login of the person who writes, and anyone on the way could read it.
- **The container must reach it.** Without `--network host`, `127.0.0.1` is the container itself.

## With a private authority

BBUI does not read the machine's list of authorities. If a private one signed the certificate of your site, give BBUI the authority's own certificate, in PEM:

```bash
install -m 0644 ca.pem /etc/bluebanquise-ui/ca.pem
```

Then add this option:

```bash
-e NODE_EXTRA_CA_CERTS=/etc/bluebanquise-ui/ca.pem
```

BBUI reads the file when it starts, and uses it for every tool it calls in https. When the certificate of the authority changes, restart BBUI.

## Let BBUI end the assignments {#let-bbui-end-the-claims}

Somebody who takes a node can forget to click "Unassign". With an account on the packs, BBUI ends the assignment once the nodes are back in production. The same account runs the [planned maintenances](#what-bbui-does-for-a-planned-maintenance). Its name is always `bbui`.

1. **Make the account,** with the role `operator`, as you do [for a person](../run/logins.md#add-an-account-or-change-a-password). The planned maintenances need this role, and so does [the age of a failure](#when-failures-began): a `viewer` can end the assignments, and no more. Choose a long password that nobody uses elsewhere, since it lets its holder act on the whole cluster:

    ```yaml
    users:
      bbui:
        password_hash: 'scrypt:32768:8:1$...'
        role: operator
    ```

2. **Make a file for the password,** which only root and a group of its own can read. The last command prints the number of the group:

    ```bash
    groupadd --system bbui-service
    install -g bbui-service -m 0640 /dev/null /etc/bluebanquise-ui/service-password
    getent group bbui-service
    ```

3. **Write the password in it,** on one line, with an editor.

4. **Start BBUI with it.** Add these options to the `docker run` command of [your installation](start.md), with the number of the group in place of 992. Then remove the container with `docker stop bbui && docker rm bbui` and run the command:

    ```bash
    --group-add 992 \
    -e BBUI_SERVICE_PASSWORD_FILE=/etc/bluebanquise-ui/service-password \
    ```

5. **Check it** a minute later. `fault` must be `null` and `running` must be `true`:

    ```bash
    curl -u alice https://mgmt1.example.org/webui/bbui/api/v1/status
    ```

    ```text
    {"version":"0.4.0","schema":5,"engine":"sqlite","worker":{"running":true,"leader":true,"last_tick":"2026-12-29T20:15:30.412Z","gaps_7d":0,"fault":null,"fault_since":null}}
    ```

To change the password, write the new hash in `users.yml` and the new password in the file. BBUI reads the file again by itself.

### When an assignment ends {#when-a-claim-ends}

All the nodes of the assignment must be in production for 2 minutes in a row:

- Supervision finds no error on the node, and it is not in maintenance.
- Slurm has the node up and hears from it. This is for the nodes of Slurm alone.
- No alert is on the node, in Alertmanager or in Prometheus. A silence mutes an alert, and does not end it. An alert that is still pending counts too.

BBUI also waits until 2 minutes after you took the node, which leaves the time to drain it. What the packs say of the node must be that recent too:

- **Supervision** must have probed the node at least 2 minutes after you took it, so a repair is always checked. Its regular pass comes every 30 minutes by default, so the assignment can last up to 30 minutes more. To end it sooner, choose **Probe now** once the node is repaired and 2 minutes have passed since you took it. A host that Supervision has never probed does not wait for this.
- **Slurm** must have been read again, for a node of Slurm.

An assignment on nodes that have nothing wrong ends too: drain them, or put them in maintenance, to keep it.

BBUI writes the end in the Journal: "Back in production", by `bbui`.

BBUI ends nothing while a pack, Alertmanager or Prometheus does not answer, or while the Slurm pack cannot read Slurm. The 2 minutes start again after that. A few cases to know:

- **You remove a pack from the site.** Restart BBUI, or it waits for that pack and no assignment ends. For Slurm, see also [the planned maintenances](#if-you-remove-slurm-from-the-site).
- **BBUI starts while a pack answers 404.** A pack that has never answered BBUI, and gives a 404 twice in a row, counts as not installed. Its nodes are then judged without it, and an assignment on a node that only this pack held can end. The log says `the worker takes slurm as not installed: it answers 404`.
- **Prometheus restarts.** Its alerts come back once its rules have run again. The 2 minutes are enough when it collects and runs its rules every minute or more often. A rule that runs less often, or that needs several values, may come too late.
- **`BBUI_PROMETHEUS_API` leads to a Thanos that has no rules.** It gives no list of alerts, so no assignment ends by itself.
- **A node has left the inventory, or Supervision does not list it.** Click "Unassign" yourself.

### When failures began

Supervision does not always say since when a check fails, nor Slurm since when a node is drained or down. BBUI then counts from the first time it saw the failure. With its account, it looks by itself, so the age in Operations is right even when no page was open that night.

It looks when a host changes state in the summary of Supervision or Slurm, about every 2 minutes at most, less often when the lists are slow to come, and every 10 minutes as long as something is wrong. It then reads three lists: `supervision/api/hosts`, `slurm/api/hosts` and `slurm/api/jobs`. The packs give them to an `operator` only. As a `viewer`, the account keeps no such time.

BBUI forgets a time once the failure is over, or when nothing has shown the failure for a day. Two cases to know:

- **A failure that comes back soon keeps its first time.** BBUI forgets nothing before three refresh periods of the pack have passed since it first saw the failure.
- **A source is silent.** BBUI adds no time and forgets none while one of these lists, Alertmanager or Prometheus does not answer. After more than a day of this with no page open, the ages start again from zero. With a Thanos that has no rules, only the pages keep these times.

## What BBUI does for a planned maintenance

An operator plans it [in Operations](../use/index.md#planned-maintenances) or [with curl](../scripts/index.md#plan-a-maintenance). At the times of the plan, BBUI asks the packs, as `bbui`:

- **Slurm:** drain the nodes, and resume them at the end.
- **Supervision:** put the nodes in maintenance, probe them at the end, and end the maintenance of those that pass.

The reason names the plan and its author, such as `PDU swap (plan p-1, alice)`, so whoever meets a drained node in the packs knows whose it is.

A plan waits for Slurm and Supervision only. When Alertmanager or Prometheus is down, the assignments stay and the plans go on.

BBUI checks the role of its account even when no plan is due. If it is too low, `fault` says `bbui needs the operator level.` before a plan needs it.

### If you remove Slurm from the site

Restart BBUI. For 7 days after the last answer of the Slurm pack, BBUI still expects it back: without Slurm, a maintenance would start with no drain, on nodes that may still have jobs. So a plan that is due in these 7 days becomes `waiting`, and the journal gives the date from which BBUI does without Slurm. Before that date, **start now** only makes the plan wait again. You can still put a node in maintenance by hand, in Supervision.

After it, use [start now](../scripts/index.md#when-it-did-not-start) for a plan that waits: it does not start by itself. A plan that is due later starts at its time. Cancel those of the kind `drain`, which have nothing to do without Slurm.

A plan that had drained nodes when Slurm went ends after these 7 days as well, and names them in `held`.

A site that never had Slurm has nothing to wait for.

## Check it

On the management node, ask for the list as BBUI does, with your account:

```bash
curl -u alice https://mgmt1.example.org/webui/cluster/api/hosts
```

The answer has the list of your hosts under `"hosts"`. With a private authority, this check proves less: `curl` uses the machine's list of authorities and BBUI does not, so `curl` can pass where BBUI fails.

Then log in to BBUI as an operator, open Operations, choose **Add a note…** and write one on a host. When the note is saved, the address is right.

If the page says "Not saved" and `BBUI cannot read the cluster's host list. Try again later.`, look at `docker logs bbui`:

| Log                                                                                                                | What to do                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `the packs answered 302: check BBUI_PACKS_URL`                                                                     | Apache redirects to https: set the https address                                                                   |
| `the packs do not answer: ECONNREFUSED: check BBUI_PACKS_URL`                                                      | Nothing listens there, seen from the container                                                                     |
| `the packs do not answer: UNABLE_TO_VERIFY_LEAF_SIGNATURE: set NODE_EXTRA_CA_CERTS to their certificate authority` | [A private authority](#with-a-private-authority) signed the certificate. The code in the middle can be another one |
| `the packs do not answer: ERR_TLS_CERT_ALTNAME_INVALID: check BBUI_PACKS_URL`                                      | The certificate was made for another name                                                                          |
| `the packs do not answer: CERT_HAS_EXPIRED: renew their certificate`                                               | The certificate of your site is out of date                                                                        |
| `the packs did not answer in 5 seconds: check BBUI_PACKS_URL`                                                      | The address leads nowhere, a firewall drops the request, or the packs are too slow                                 |
| `the packs did not answer with a host list: check BBUI_PACKS_URL`                                                  | Something else answers at this address. It must end in `/webui`, as the packs' own does                            |
| `the packs gave an empty host list`                                                                                | The address is right, and the list has no host. Look at the inventory of the cluster                               |
| `the packs answered 401: they refused the writer's login`                                                          | The packs do not know this account                                                                                 |

BBUI waits 30 seconds before it asks again.

Once it has the list, BBUI keeps it for 10 minutes, and longer when the packs stop answering: notes still work while they are down. A host added to the inventory is found at once, or 30 seconds after the last read.
