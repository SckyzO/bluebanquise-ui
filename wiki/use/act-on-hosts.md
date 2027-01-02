---
icon: lucide/mouse-pointer-click
---

# Act on one host, or on many

Three buttons act on hosts: "Probe now", "Power" and "Actions". You find them on the page of a host, in the panel of an issue, and above the list of Hosts once you select some. On a phone, the panel of an issue has "Actions" alone, which holds the two others.

**In the demo only, for now.** On a live site, the Actions menu has "Add note…" alone. The rest [waits](../install/live-site.md#what-waits). In the demo, all of it works, for an [operator](roles.md).

## The buttons

- **Probe now** runs the checks of Supervision at once. It asks nothing, and changes nothing on the host.
- **Power** turns the host [on or off](power.md), or chooses what it starts from.
- **Actions** has the rest: take the host [out of production](out-and-back.md), [silence its alerts](silence-an-alert.md), acknowledge its error, start or end a maintenance, add a note, drain it or resume it.

The number on "Actions" says how many things wait for you on this host. In the menu, a dot marks each of them. An item that cannot act is gray, or is not there.

[![The Actions menu of c017, with a dot on what there is to handle](../images/shots/task-actions-menu-light.png#only-light)](../images/shots/task-actions-menu-light.png)
[![The Actions menu of c017, with a dot on what there is to handle](../images/shots/task-actions-menu-dark.png#only-dark)](../images/shots/task-actions-menu-dark.png)

## Choose several hosts

1. Open Hosts. Find the hosts with the search, the states, or a set such as `c[001-020]` in the "Nodes" field, then `Enter`.
2. Tick the ones you want, or tick the box at the top to have them all. A bar says how many you have.
3. Use the buttons of the bar.

[![Twenty hosts selected in the list, with the buttons that act on them](../images/shots/task-select-light.png#only-light)](../images/shots/task-select-light.png)
[![Twenty hosts selected in the list, with the buttons that act on them](../images/shots/task-select-dark.png#only-dark)](../images/shots/task-select-dark.png)

In the panel of an issue, every node is ticked at first. Clear the ones to leave alone. An action sent from there also puts your name on the nodes that [nobody has taken](take-an-issue.md). "Probe now", a note and a silence do not.

## Read before you confirm

Every action but "Probe now" opens a dialog, which:

- names the hosts, and those left out, with the reason;
- says what will happen, such as how many jobs keep running;
- asks for a reason, which the Journal keeps with your name.

A note is simpler: it asks for its text only.

Above 16 hosts, an action also asks you to type how many there are. If the number surprises you, go back and check your selection.

[![The dialog that drains 19 nodes: it leaves out one that is already drained, and asks to type the number](../images/shots/task-many-light.png#only-light)](../images/shots/task-many-light.png)
[![The dialog that drains 19 nodes: it leaves out one that is already drained, and asks to type the number](../images/shots/task-many-dark.png#only-dark)](../images/shots/task-many-dark.png)

## See the result

For most actions, the dialog stays open and follows the hosts, in groups: the ones that failed, under each reason, the ones in progress, and the ones that are done. "Show" gives the names of these.

A group that failed can be sent again with "Retry", once the action has ended. "Copy" and "Open in Hosts" take its names elsewhere.

[![The result of an action on four nodes: one failed, with its reason and a Retry button](../images/shots/task-result-light.png#only-light)](../images/shots/task-result-light.png)
[![The result of an action on four nodes: one failed, with its reason and a Retry button](../images/shots/task-result-dark.png#only-dark)](../images/shots/task-result-dark.png)

You can close the dialog before the end: the action goes on, and [the bell](index.md#what-an-action-did) says when it is over. Its line opens the same window again. Two actions need BBUI to stay open until the end: a change of power [in several parts](power.md#many-hosts-at-once), and "Take out of production…", which starts the maintenance after the drain. When you take one host out from its own page, the dialog closes at once and [you stay on that page](out-and-back.md#take-it-out).

## What a viewer sees

A viewer has no box to select hosts and no page of a host. In the panel of an issue, "Probe now" is disabled, and so is every item of "Power" and "Actions": "Operator role needed."
