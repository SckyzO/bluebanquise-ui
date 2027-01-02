---
icon: lucide/life-buoy
---

# When something is wrong

Search this page for the message you see. Start with the log, `docker logs bbui`: most faults have a line there.

## The container stops at once

The last line of the log starts with `bbui:` and says why. A line that names a variable, such as `BBUI_LISTEN must be <host>:<port>`, is about its value: see [the variables](../configure/variables.md). The others:

| Message                                                                      | What to do                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cannot read /etc/bluebanquise/webui/users.yml: ENOENT`                      | The file is not in the container. Mount its directory                                                                                                                                                                                                                                                                                                                                     |
| `cannot read /etc/bluebanquise/webui/users.yml: …`, with a line and a column | The file has a YAML error at that place. Correct it                                                                                                                                                                                                                                                                                                                                       |
| `cannot read …: EACCES`                                                      | Give the container the file's group, with `--group-add` and its number                                                                                                                                                                                                                                                                                                                    |
| `cannot open /var/lib/bluebanquise-ui/bbui.db: …`                            | Mount the data directory, writable, and make it belong to uid 1000                                                                                                                                                                                                                                                                                                                        |
| `cannot open …`, with `Another BBUI may be migrating it` at the end          | Another BBUI had the database for more than 5 seconds. Wait for its start line, then [start this one again](upgrade.md#several-bbui-on-one-database). With SQLite, only one BBUI may run: stop the other                                                                                                                                                                                  |
| `cannot open the PostgreSQL database on …`                                   | The end of the line gives PostgreSQL's reason. See [the database](../install/database.md)                                                                                                                                                                                                                                                                                                 |
| `the database is at schema …, this BBUI knows up to …`                       | A newer version has changed the database: [run that version, or go back](upgrade.md)                                                                                                                                                                                                                                                                                                      |
| `cannot copy … to …`                                                         | BBUI copies a SQLite database before it changes it, and could not. The end of the line says why. Check that the data directory has room for one more copy. The database has not changed                                                                                                                                                                                                   |
| `migration … failed: …`                                                      | BBUI could not bring the database to its own version. The database has not changed. If the end of the line names a cause on your side, correct it and start BBUI again: a full disk, or a `lock timeout`, which a `pg_dump` that still runs can cause. Else [go back](upgrade.md#go-back) to the version you had, and [report the line](https://github.com/SckyzO/bluebanquise-ui/issues) |
| `port … is already taken on …`                                               | Another program, or another BBUI, uses the port. Stop it, or change `BBUI_LISTEN`                                                                                                                                                                                                                                                                                                         |

## BBUI shows a cluster that is not mine

That is the [demo](../use/demo.md), and the log says `bbui: serving the demo on`. Set `BBUI_MODE=live`. The first version that knows it is v0.2.0.

## Nobody can log in

The start line gives the number of accounts. With `0 WebUI user(s)`, `users.yml` holds none that BBUI can use.

For one person, search the log for the name. If it is not there at all, BBUI has no account of that name: look for a typing mistake.

- `needs a password_hash and a role (viewer, operator, admin), ignored`: complete the entry.
- `Authentication failed for user`: the password is wrong, or `password_hash` is not a hash, for example the password itself. If you are sure of the password, make [a new hash](logins.md). `WebUI user has an invalid password_hash` also asks for a new one.

## BBUI cannot check logins at the moment. Try again later.

`users.yml` has become unreadable. The log says why after `Can not read WebUI users file`. Correct the file: BBUI reads it again by itself.

## Too many failed logins from …

Wait for the time it gives, or see [the limit of failed logins](logins.md). If the address is your proxy's, `BBUI_TRUSTED_PROXY` is wrong, and the log says so: `X-Forwarded-For of … ignored: BBUI_TRUSTED_PROXY does not have this address.` Put that address in the variable.

`A login failed with no client address in X-Forwarded-For` is the opposite: the proxy sends no address, and BBUI does not limit its logins.

## BBUI is checking too many logins at once. Try again in a few seconds.

More than 200 logins are waiting, most often because a script tries passwords. Block it in the proxy or the firewall. People already at work are not cut off.

## BBUI does not answer

- With `BBUI has not answered for 5 minutes.` in a red banner, the open page cannot reach BBUI any more. Check your network, then that the container runs, then [its state](watch.md). The page shows what it read before and goes on by itself once BBUI is back. Nothing can be saved until then. A note or an assignment sent just before the cut may have been saved all the same: check it once BBUI is back.
- With `BBUI has given only errors for 5 minutes.`, BBUI answers each question with an error. Its log has the reason.
- With `Trying again every 5 seconds.`, the page cannot reach BBUI. Check that the container runs, then [its state](watch.md).
- With `Reload the page to try again.`, reload: BBUI was most likely upgraded while the page was open.

## Your login is no longer accepted.

The account was removed, its password changed, or you logged out in another tab. Reload the page and log in again.

## Log out was not confirmed

BBUI did not answer, so the browser may still have your login. Close the browser to be sure.

## … has not answered for 5 minutes.

A red banner names the source that is silent, or `has given no answer BBUI can read`, and says [what you miss](../use/index.md#when-a-service-does-not-answer). The pages keep its last data. For Alertmanager, Prometheus, Loki and slurmrestd, BBUI's log has the reason:

- `Prometheus does not answer: ECONNREFUSED`: nothing listens at the address BBUI has. In a container without `--network host`, `127.0.0.1` is the container itself.
- `Prometheus took more than 30 seconds`: it is too slow.
- `Prometheus refused BBUI's request (401)`: it asks for a login, and BBUI gives it none.
- `Prometheus gave an unexpected answer (302)`: something else is at this address, often a login page or a redirect to https.
- `slurmrestd refused BBUI's request (401)`: its token is wrong or has expired. [Renew it](../install/slurmrestd.md).
- `Can not use slurmrestd's token file …`: the end of the line says what is wrong with the file.

`BBUI had an internal error.` in this banner is a fault of BBUI for one of its questions, while it answers the others: its log has the reason too.

The browser asks the packs itself, so that log does not say why a pack is silent. Open the pack's own page, with the same account. `Slurm refused a login that BBUI accepts.` means that this pack does not accept the account.

## … gives old data, 9 minutes old.

The pack answers, and what it gives has not changed for more than three of its refresh periods: the part of it that reads the hosts is late or stopped. Look at the log of that pack. For a tool such as Prometheus, BBUI has just asked again after a pause and got no answer: the banner turns red at the next failure, or goes away.

`Slurm not read: …` is what the Slurm pack says when it answers and cannot read Slurm itself. The rest of the line is the error of Slurm's command.

## Not on the map: Slurm (unavailable).

The pack is silent, and BBUI gives the state of the hosts without it. A node that only Slurm had drained then looks fine. `(BBUI does not answer)` in place of `(unavailable)` means that [BBUI is what is silent](#bbui-does-not-answer), and not the pack.

## Assignments do not end by themselves {#claims-do-not-end-by-themselves}

Look at `fault` in the answer of [`/status`](watch.md#version). When `worker` is `null`, BBUI has [no account on the packs](../install/packs.md#let-bbui-end-the-claims).

- `BBUI_SERVICE_PASSWORD_FILE cannot be read: EACCES.` Give the container the file's group, with `--group-add` and its number. With `ENOENT`, the file is not in the container.
- `BBUI_SERVICE_PASSWORD_FILE is empty.` Write the password in the file.
- `The packs refused the login of bbui.` The account is missing in the packs' `users.yml`, or the password of the file is not its own. BBUI tries again after 5 minutes, or as soon as the file changes.
- `bbui needs the operator level.` Give the account the role `operator`. The assignments end without it, but no planned maintenance runs, and BBUI does not look by itself [when failures began](../install/packs.md#when-failures-began).

Without a fault, the log has a line for a source that does not answer, such as `the worker cannot read slurm: …`. One silent source keeps every assignment, even on nodes it says nothing of. For a pack or the host list (`cluster`), the reasons are those of [the packs](../install/packs.md#check-it), and BBUI waits 30 seconds for an answer. With `the pack does not read Slurm`, look at the Slurm controller: the Slurm page has the error. For Alertmanager and Prometheus:

- `it does not answer: ECONNREFUSED`: nothing listens at `BBUI_ALERTMANAGER_API` or `BBUI_PROMETHEUS_API`.
- `no answer in 10 seconds`: it is too slow.
- `it answered 401`: it asks for a login, and BBUI gives it none.
- `the answer makes no sense` or `it did not answer in JSON`: something else is at this address, or a Thanos that has no rules.

With neither, a node of the assignment is not back yet: see [when an assignment ends](../install/packs.md#when-a-claim-ends). An alert often stays for minutes after a reboot, and a silenced alert still counts. The assignment also waits for a probe made after you took the node: **Probe now** brings one.

## A planned maintenance did not start

The plan is `waiting`: its drain or its start was more than 15 minutes late. The journal says why after `Not started: due at … UTC`, in the panel of the plan, in the Journal tab of Operations or [with curl](../scripts/index.md#follow-it):

| In the journal                                                                                           | What to do                                                                                                                                |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `BBUI was down from … to … UTC`                                                                          | Nothing to correct if you know why it was down                                                                                            |
| `Slurm did not answer` or `Supervision did not answer`                                                   | Look in the log for `the worker cannot read slurm` or `supervision`. The reasons are those of [the packs](../install/packs.md#check-it)   |
| `the packs refused the login of bbui`, `bbui needs the operator level` or `BBUI_SERVICE_PASSWORD_FILE …` | Correct the account, as for [the assignments](#claims-do-not-end-by-themselves)                                                           |
| `Slurm's pack is not found, though it answered on … UTC`                                                 | Put the pack back. If the site no longer has Slurm, [wait until the date it gives](../install/packs.md#if-you-remove-slurm-from-the-site) |
| `BBUI cannot read the node set of job …, which Slurm's pack still runs`                                  | Wait for the end of this job                                                                                                              |
| `BBUI was frozen, or cut off from its database`                                                          | Look at the machine and at the database                                                                                                   |
| `already in a running job`                                                                               | Slurm's pack was draining or resuming these nodes for somebody else. Wait for the end of that job                                         |
| `other errors, in the pack's log`                                                                        | There were more than five reasons. Look at the log of the pack                                                                            |
| Another sentence                                                                                         | Usually what the pack said when it refused the nodes                                                                                      |
| Nothing after the time                                                                                   | BBUI does not know, for example because it restarted meanwhile. Look at the log                                                           |

The nodes in brackets after a reason, as in `already in a running job (c003)`, are those it held. When there are too many names, it is a number, such as `(250 nodes)`. With no brackets, it held them all. A node that no reason names did not hold the plan, for example because it is not in Slurm or was out already, or BBUI does not know what held it.

Then start the plan now or cancel it, [in Operations](../use/index.md#when-a-plan-did-not-start) or [with curl](../scripts/index.md#when-it-did-not-start). It keeps its nodes until then: no other plan can take them. At its end, BBUI cancels it.

A plan that is late and still `scheduled` often waits for another one, which has to give back a node they share. It starts by itself after that. If there is no such plan, perhaps no BBUI runs the plans: look at `worker` in [`/status`](watch.md#version).

To find a fault before the next plan, look at `fault` in [`/status`](watch.md#version).

## A planned maintenance does not end

After its end, a plan stays `running` until its nodes are back. BBUI tries for as long as it takes, and the log says what it waits for:

```text
the return of plan p-1 has waited for Supervision for 15 minutes: Supervision did not answer
```

- **The pack is down.** Bring it back: the plan goes on by itself.
- **The pack is there, and does not answer for one node.** After 15 minutes, BBUI gives up on this node and brings back the others. It can only do so when another node of the plan shows that Supervision takes calls. If the plan has no such node, end the maintenance by hand in Supervision: the plan then ends.
- **BBUI has lost its account.** The plan waits until it has it again: see `fault` in [`/status`](watch.md#version).
- **A probe is long.** It has 15 minutes. After that, its node stays out.
- **Slurm has left the site.** The plan ends [7 days after its last answer](../install/packs.md#if-you-remove-slurm-from-the-site).

## A planned maintenance left nodes out

The plan is `held`, and does nothing more. [Bring its nodes back by hand](../scripts/index.md#when-nodes-stay-out). On the Now tab of Operations, a node still in the maintenance of the plan has a title that starts with "Plan ended".

| In the journal                                                            | Meaning                                                                                                     |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `its checks did not pass`                                                 | A check fails, or an error waits for someone to acknowledge it. The page of the node says which             |
| `Supervision has drained it again`                                        | The node failed a check after the plan had drained it, and Supervision drained it under its own name        |
| `it is still drained`                                                     | Somebody ended its maintenance during the return, before it had passed its checks. Resume it once it is fit |
| `Slurm refuses it`                                                        | For example, it has less memory than `slurm.conf` says. Slurm's reason is on the page of the node           |
| `its probe did not end in 15 minutes` or `its probe ended with no result` | Probe the node by hand                                                                                      |
| `Supervision did not answer for the node`                                 | Supervision answered for others, and not for this one                                                       |
| `Supervision does not have the node any more`                             | The node has left the inventory. It is still drained in Slurm                                               |
| `already in a running job`                                                | An action of the Slurm pack held the node when the plan needed it                                           |
| `not resumed, Slurm's pack is not found and last answered on … UTC`       | The node is out of maintenance, and still drained in Slurm                                                  |
| `not asked in time`                                                       | The step ended before BBUI could ask for this node                                                          |
| `Slurm did not answer` or `Supervision did not answer`                    | The pack was silent for this node until the step was 15 minutes late                                        |
| `BBUI was down` or `BBUI was frozen, or cut off from its database`        | BBUI could not finish the step in time                                                                      |
| `the packs refused the login of bbui` or `bbui needs the operator level`  | Correct the account, as for [the assignments](#claims-do-not-end-by-themselves)                             |
| `its job ended with no result` or `other errors, in the pack's log`       | Look at the job in the pack                                                                                 |
| Another sentence                                                          | Usually what the pack said when it refused the node                                                         |

## config.json has invalid values

The banner names each wrong value, and BBUI uses the default for it. Correct your [settings](../configure/index.md), then restart BBUI. A change to a `BBUI_…` variable needs a new container.

`custom links out (…): they are not shown.` names the links that BBUI leaves out, and why. `config.json is not valid JSON: using the defaults.` often means a `${BBUI_…}` without quotes in your own template.

## Not configured

Your site has not given BBUI the address of the tool that the card names, Loki or slurmrestd. See [what works on a live site](../install/live-site.md).

## Not saved

The message under it says why. `… is not in the inventory` means that the cluster's host list does not have this node.

`BBUI cannot read the cluster's host list. Try again later.` means that BBUI could not check the node's name with the packs. The log says why:

| Log                                                         | What to do                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `the packs answered 302: check BBUI_PACKS_URL`              | Often a redirect to https. Set the `https://` address            |
| `the packs do not answer: …: check BBUI_PACKS_URL`          | The address does not lead to the packs from inside the container |
| `…: set NODE_EXTRA_CA_CERTS to their certificate authority` | Mount the authority's certificate and name it in that variable   |
| `the packs answered 401: they refused the writer's login`   | The packs do not accept this account                             |

BBUI waits 30 seconds before it asks again. [Connect the packs](../install/packs.md) explains the address.

`BBUI's database does not answer. Try again later.`: nothing was saved. The log says why after `the database does not answer:`.

## Not confirmed

BBUI got no clear answer, so the change may have been saved. Look for it on the page before you write it again.
