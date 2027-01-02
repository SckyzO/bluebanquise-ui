---
icon: lucide/stethoscope
---

# Add a probe

A probe is a check that Supervision runs on your hosts. BBUI helps you to choose it, to try it, and to write its lines. It changes nothing by itself: you copy the lines into your inventory, and Ansible does the rest.

This is for an [operator](roles.md). On a live site, the form works, but BBUI cannot try a script there yet, and [your packs decide](../install/live-site.md#what-depends-on-your-site) what it can list.

## Open the form

In Hosts, open the Groups tab and click "Add a probe…". A site without this tab has the button above the list of hosts.

Then choose what you have:

- **Probe of the pack:** a script that comes with Supervision, or one of yours that is already installed.
- **Prometheus query:** a value that Prometheus has, compared with a threshold.
- **Your own script:** something that neither of them checks.

## A probe of the pack

1. Choose the probe and give its arguments, if it takes some.
2. Say where: some groups, or some hosts.
3. In the demo, name a few hosts under "Try it", 16 at most, and run it. Nothing is written: no error, no drain.
4. Click "Copy the lines". With several groups, each one has a block and its own copy button.

[![A probe on a mounted filesystem, tried on four hosts: one of them fails](../images/shots/task-probe-pack-light.png#only-light)](../images/shots/task-probe-pack-light.png)
[![A probe on a mounted filesystem, tried on four hosts: one of them fails](../images/shots/task-probe-pack-dark.png#only-dark)](../images/shots/task-probe-pack-dark.png)

Here, one host of four fails. Repair it before you add the probe, or Supervision drains it on its first pass.

When the probe goes on more than 16 hosts, BBUI asks you to type their number before it gives the lines if you tried nothing, or if every host that you tried fails.

## A Prometheus query

1. Give the probe a name and type the query, or start from an example. The query must give one value for each host.
2. Choose "above" or "below", and the threshold.
3. Say where.
4. Look at the result: which hosts would fail now, and what the last 7 days would have given.
5. Click "Copy the lines". With several groups, each one has a block and its own copy button.

[![A query on the memory temperature of the GPUs: no host would fail now, nor over the last 7 days](../images/shots/task-probe-query-light.png#only-light)](../images/shots/task-probe-query-light.png)
[![A query on the memory temperature of the GPUs: no host would fail now, nor over the last 7 days](../images/shots/task-probe-query-dark.png#only-dark)](../images/shots/task-probe-query-dark.png)

On a live site, a query has 30 seconds to answer. After that, it may be too heavy, or Prometheus may be down: BBUI cannot tell which. Above 16 hosts, it then asks you to type their number before it gives the lines, as it does when more than 16 would fail. The last 7 days are a second, heavier question, which can fail when the first one works. The result for now stays.

If a good host would fail, your threshold is too low or too high. [Today's packs](../install/live-site.md#what-depends-on-your-site) have no probe on a query: on a site that runs them, you can try one, but there are no lines to copy.

## Your own script

1. Give it a name. With `ssh_` at the start, it runs on the host. Without, it runs on the management host.
2. Copy the script that BBUI gives, and change it to check what you want.
3. Install it on the management host with the command under it.
4. Come back to "Probe of the pack" and choose it there, to get its lines. If it is not in the list, type its name.

## Put it in the inventory

Paste the lines in the file where your site already sets `bluebanquise_supervision_checks`. The form shows its usual name, `group_vars/all/bluebanquise_supervision.yml`, and yours may be another one.

If you chose some hosts rather than groups, there is a second block, which makes a group for them. Copy it too, into the file in `cluster/groups/` that the form names.

Then apply the `bluebanquise_supervision` role on the management host.

"Copy the whole block", under the lines, is only for a site that does not set this variable yet. Anywhere else, it would replace all your other probes.

To go back, remove the lines and apply the role again. A host that the probe stopped stays out until you [bring it back](out-and-back.md#bring-it-back).

## Try a probe on one host

In the demo, the Probes tab of a host has "Test a probe…". It runs one probe once, with the arguments you want, and shows what it answers. It opens on the probe that failed, if one did. The host keeps no trace of it. When it works as you want, "Add it to a group…" opens the form with the same probe. On a live site, the button is "Add a probe…".

[![One probe run once on c017: it fails, with the line of the kernel that it found](../images/shots/task-test-probe-light.png#only-light)](../images/shots/task-test-probe-light.png)
[![One probe run once on c017: it fails, with the line of the kernel that it found](../images/shots/task-test-probe-dark.png#only-dark)](../images/shots/task-test-probe-dark.png)

## What a viewer sees

A viewer has no Groups tab and no "Add a probe…".
