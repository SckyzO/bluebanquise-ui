---
icon: lucide/circle-check
---

# What works on a live site

BBUI reads the whole cluster and keeps what your team writes. Its pages do not act on the cluster yet: none probes, drains, powers off or silences anything. BBUI acts in one case, the [planned maintenances](#planned-maintenances).

## What works

| Page          | What it gives                                                                                                                                                                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview      | What needs someone, the nodes in production, the jobs, the CPUs, the GPUs, the cluster map, the power, and how each source is. For an operator, "What happened": the actions of Operation and Slurm, and with Loki the packs' events of the last 24 hours and the alerts since the page was opened |
| Operations    | What needs someone, by stage and by cause. You take an issue, comment on it, and say when you are done. The Journal has what was written in BBUI, and Planned the [maintenances to come](#planned-maintenances)                                                                                    |
| Hosts         | Every host with its state. An operator can add a note to several at once, and prepare the inventory lines of a new probe                                                                                                                                                                           |
| A host's page | For an operator: its probes, charts, GPUs, jobs, logs, console, addresses and Journal, and the steps back to production                                                                                                                                                                            |
| Slurm         | For an operator: the partitions, the nodes out of production with their reason, and the running and pending jobs                                                                                                                                                                                   |
| Alerts        | The alerts, the silences, and the alerts that fire in Prometheus and have not reached Alertmanager after 2 minutes. A second tab has your rules                                                                                                                                                    |
| Logs          | For an operator: the newest 400 lines of the time range, 50 on a phone, with filters. New lines come in while the page is open                                                                                                                                                                     |
| Settings      | For an admin: the configuration in use, read only                                                                                                                                                                                                                                                  |

[A script](../scripts/index.md) can read and write the notes, the assignments and the logbook too. A viewer reads no note and no reason, and has no page of a host.

## Planned maintenances

BBUI drains nodes, puts them in maintenance and brings them back, at the times an operator gives. The server does it, with no page open. It needs [an account on the packs](packs.md#let-bbui-end-the-claims).

Without that account, a site has no Planned tab and no "Plan a maintenance…" button.

[Plan it in Operations](../use/index.md#planned-maintenances), or [with curl](../scripts/index.md#plan-a-maintenance). The Journal shows each step, and Now has the nodes while they are in maintenance.

## What waits

- The actions on the hosts: probe, maintenance, drain, resume and power.
- Silences made from BBUI.
- The list of what came back today.
- The errors that Supervision finds, in "What happened". The page of a host has them.

## What depends on your site

- An assignment ends by itself once its nodes are back in production if you give BBUI [an account on the packs](packs.md#let-bbui-end-the-claims). Otherwise its holder clicks "Unassign", or someone else "Reassign…".
- Today's packs give neither the groups of each host nor the configuration of the probes. So a site has no rack, hardware or OS of its hosts, and no Groups tab on Hosts, and a host's page does not say which group set each probe. "Add a probe" still works, but cannot see which groups set the probe already.
- Today's packs do not list the scripts of the probes. "Add a probe" offers the ones that come with the pack, and you type the name of [your own](../use/add-a-probe.md#your-own-script).
- BBUI cannot run one probe alone on a site yet. "Add a probe" says how to try a script of the pack by hand, on a host in maintenance.
- Today's packs have no probe on a Prometheus query. "Add a probe" tries a query on your hosts all the same, and gives no lines to copy.
- Today's packs say only that a probe passes or fails: no page of a site says ["Not checked"](../use/states.md#not-checked-is-neither-passed-nor-failed).
- Without [slurmrestd](slurmrestd.md) or Loki, the cards that need it say "Not configured", and the Logs page is not there.
- A pack that is not installed takes its columns and its page with it.

## How often BBUI reads

| What                                                                                    | Every                                                    |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Alertmanager, and who is on what                                                        | 10 seconds                                               |
| The alerts of Prometheus                                                                | 15 seconds                                               |
| The summary of each pack, the Slurm nodes, the jobs, the packs' actions                 | 30 seconds                                               |
| The list of Supervision                                                                 | 2 minutes, or at once when its summary changes a host    |
| The list of hosts, and which of them have GPUs                                          | 10 minutes                                               |
| The charts                                                                              | 15 seconds, more for a long range: 1 minute for 6 hours  |
| The charts of what the BMCs give: the power of a host, of the cluster                   | 1 minute, more for a long range: 4 minutes for 24 hours  |
| The alert rules, while the Rules tab or a host's charts are open                        | 1 minute                                                 |
| On a host's page: its probes and its events                                             | 30 seconds                                               |
| On a host's page: its console, while you look at it                                     | 5 seconds                                                |
| The new lines of the logs, while you look at them                                       | 5 seconds                                                |
| On a host's page: the last lines of its logs, in its Overview                           | 30 seconds                                               |
| In Operations, Hosts and "My nodes": who started a maintenance, and when a check failed | 5 minutes, or sooner when the host changes               |
| How many lines a host has of each level, in its Logs tab and Overview                   | 30 seconds, or 5 minutes for more than a day             |
| How many lines the cluster has of each level, up to 1 hour                              | 30 seconds, until a count takes Loki more than 2 seconds |

A tab in the background reads Alertmanager alone, for the notifications.

A chart that could not be read is asked again after 30 seconds, then after twice as long each time, up to its usual pace. When the computer wakes from sleep, the charts are read at once.

A GPU that is new to Prometheus can take 10 minutes to show on its host's page. Reload the page to see it sooner.

When a source misses two reads in a row, or a pack gives old data, [a banner](../use/index.md#when-a-service-does-not-answer) says so, and the pages keep its last data.

The state of the hosts then depends on the pack:

- **Supervision is silent:** its hosts turn gray once its data is older than three of its refresh periods, unless another pack has them in Error or in Maintenance.
- **Operation or Slurm is silent:** BBUI gives the state without that pack, and the map says so. A node that only Slurm had drained then looks fine. See [Not on the map](../run/troubleshooting.md#not-on-the-map-slurm-unavailable).
- **A pack answers, with data older than three of its refresh periods:** the same.

## Known limits

- BBUI gives up a pack's answer after 35 seconds, and then leaves the pack alone for 2 minutes. When it is Supervision, its hosts can turn gray meanwhile.
- With a pack that refreshes more often than every 15 seconds, hosts can turn gray between two reads.
- With more than 100 hosts in maintenance, Operations says who started it, and why, for the first 100 by name. When fewer are, BBUI also looks up when the checks of the hosts in error failed, up to 100 hosts in all.
- When a maintenance ends and another starts at once on the same host, Operations can show the old author and reason for 5 minutes.
- The age of a failed check, or of a drain that Slurm gives no date for, can count from when BBUI first saw it, later than the failure. With [an account on the packs](packs.md#when-failures-began), BBUI looks by itself. Without one, it only sees what an open page of an operator shows. A viewer can read "unknown".
- The Journal of Operations has nothing of a command run in a shell.
- The packs' actions are the newest 1000 of the last 24 hours.
- After an outage of Loki of more than about an hour, a page of logs left open lacks some lines. A page opened during an outage, or in the minutes after it, can lack those that reach Loki late. The page then says "Lines from … to … may be missing", and "Read again" gets those of the time range you picked. After a long outage the message can come back once, about 6 minutes after Loki is back, for the late lines.
- BBUI does not know of an outage that ended before you opened it, or that passed while its tab was hidden. It can also miss one of a minute or two, since a single question without an answer does not count as an outage. If lines seem to be missing, reload the page.
- "Open in Explore", for a list of about 1000 hosts, makes an address of more than 8 KB, which a proxy in front of Grafana may refuse.
- I have not tested Safari, nor Log out with a Grafana that Apache protects with the packs' login.
