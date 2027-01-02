---
icon: lucide/clapperboard
---

# The demo and its Director

The demo runs on a simulated cluster, in your browser: 488 hosts, or [20, or 10,000](#change-the-size-of-the-cluster). It touches nothing real, and a reload puts the cluster back as it was.

## Start it

[Try it online](https://sckyzo.github.io/bluebanquise-ui/demo/), with nothing to install. It opens on [a login page](#open-it-on-a-login-page): click a name, then "Log in". It is the demo of the last release, and the cluster is your own: nobody else sees what you do.

To run it on your machine, you need Docker:

```bash
docker run --rm --read-only --tmpfs /tmp -p 127.0.0.1:8080:8080 ghcr.io/sckyzo/bluebanquise-ui:latest
```

Then open <http://localhost:8080/?director=1>. To build the image yourself, see step 1 of [Start BBUI](../install/start.md), then use `bluebanquise-ui:latest` in this command.

To stop the demo, press `Ctrl` + `C` in the terminal.

On your machine, the demo opens at once. You are `jdoe`, an operator, and the user menu, at the top right, switches to another [role](roles.md).

The demo sends actions, which the pages of a live site [cannot do yet](../install/live-site.md). Links to other tools, such as Grafana, only say what they would open.

## Open it on a login page

The demo online opens on a login page, to see the cluster as several people do. To have it on your machine, start the demo with `BBUI_DEMO_LOGIN=yes`:

```bash
docker run --rm --read-only --tmpfs /tmp -p 127.0.0.1:8080:8080 \
  -e BBUI_DEMO_LOGIN=yes \
  ghcr.io/sckyzo/bluebanquise-ui:latest
```

It then asks who you are. The password of everyone is `demo`, and the page says so: click a name to fill it in.

| User name  | Role     |
| ---------- | -------- |
| `jdoe`     | operator |
| `alice`    | operator |
| `mlefevre` | admin    |
| `guest`    | viewer   |

Each account has a portrait, wherever its name shows with an avatar. On a live site, the avatars have initials, but for the photo that you set in Profile, which shows there and in the top bar. To put a photo in place of your own portrait, open "Profile" in the user menu. Your browser keeps one photo, for whichever account you log in with.

"Log out", in the user menu, comes back to this page, and the cluster goes on: log in as `alice` to see what `jdoe` has just done. What `jdoe` had not sent yet, such as the last batches of a power reset, is not sent, and the Journal says so. A reload keeps you logged in, in this tab alone, and puts the cluster back as it was.

This page protects nothing. Everything runs in the browser of each visitor, who has a cluster of their own.

## Play a scenario

The Director is the panel at the bottom right. It makes things happen on the cluster, one step at a time. Without `?director=1` in the address, choose "Simulated cluster" in the top bar ("Demo" on a phone), or press `Shift` + `D`. The same again hides it: the page and the scenario stay where they are.

[![The Director open over the demo, with the steps of the scenario that is running](../images/shots/director-light.png#only-light)](../images/shots/director-light.png)
[![The Director open over the demo, with the steps of the scenario that is running](../images/shots/director-dark.png#only-dark)](../images/shots/director-dark.png)

1. Pick a scenario.
2. Choose "Start", then "Next step" for each step. "Autoplay" runs them for you, 7 seconds apart.
3. Watch the page. With "Follow" on, BBUI opens the page of each step.

You can pick another scenario before the end of one. The cluster stays as the first one left it: "Reset cluster" puts it back in order.

### GPU failure on g042

One failure from start to end. A GPU overheats and then stops answering, the checks fail and the node is drained. `jdoe` acknowledges the node, swaps the GPU and brings the node back.

Look at the page of `g042`: the GPU's temperature, the alerts, and "Back to production", where the steps get done one after the other. After the last step, wait up to half a minute: the node is Resuming, then in production.

### Rack r05 power loss

The 32 nodes `c[129-160]` go dark together, then come back.

Look at the Overview: "Rack r05 is down" comes first in "What needs someone", the tile of the compute nodes turns red, and the map shows the rack. Then look at Alerts, where the alerts of the rack are grouped. One node, `c145`, stays in error at the end: it had another problem before the scenario.

### Planned maintenance on c[065-068]

`jdoe` plans an update of four nodes. The plan drains them, starts their maintenance, checks them at the end and brings them back without anyone.

Look at Operations: the plan in Planned, the nodes in Now while the maintenance runs, then "Back today". To play it again before the plan has ended, choose "Reset cluster" first.

### Missed plan

BBUI was stopped when the maintenance of `c[033-064]` was due, and is back 80 minutes later. The plan waits for someone.

Look at Now and Planned in Operations: the banner, then the panel of the plan, which says why. The second step starts it. You can also start or cancel it yourself. The scenario plays once: to play it again, choose "Reset cluster" first.

## What the demo does its own way

- A power on or a reset of more than 50 hosts goes in batches of 50, one every 10 seconds, spread over the racks. A power off of more than 200 goes in parts of 200, each once the one before has ended. The dialog says how long a power on or a reset takes; for a power off, the time shows after the first part. The page sends them: keep its tab open and in view until the last one. "Stop the rest" leaves out the ones not sent yet: it is at the top of the result, and in a message at the top of every page once you close the result. If the tab slept for more than 5 minutes, it asks before it sends more. A new cluster (a reset, a step back or another size) drops the batches left.
- A silence "until the maintenance ends" stops after 7 days.
- "Back today", in Operations, has only what was done in BBUI.
- "Add a probe" tries a query on one series of the demo at a time, such as `node_load1`, alone or in `max by (host) (…)`. It says so for any other query.
- "Test a probe" and the trial of a script in "Add a probe" make up what a script answers from the state of the demo's hosts. The mount of `/scratch` is lost on c003, so that a trial has something to find.

## The presenter's keys

| Key                | What it does                                            |
| ------------------ | ------------------------------------------------------- |
| `Shift` + `D`      | Show or hide the Director                               |
| `→` or `Page Down` | Next step                                               |
| `←` or `Page Up`   | Previous step                                           |
| `Esc`              | Close the Director, after a click on one of its buttons |

The arrows and the page keys need a scenario. They work with the Director hidden, so a remote clicker can drive the demo.

"Previous step" plays the scenario again up to the step before. What you did by hand since the start is lost.

## Change the size of the cluster

The three buttons at the top of the Director change the cluster:

- **Small** has 20 hosts in one rack.
- **Medium** has 488. The demo starts there, and the scenarios play on this one only.
- **Large** has 10,000, with islands, and hundreds of nodes out of production. The page stops for about 2 seconds while it is made.

A change of size makes a new cluster: what you did by hand is lost. "Reset cluster" keeps the size, and a reload of the page goes back to Medium.

## The other buttons

- **Freeze Operation data** stops the updates of the power states. After three minutes they are too old, and [turn gray](states.md#old-data-turns-gray).
- **Stop Prometheus** shows BBUI without its metrics.
- **Reset cluster** puts the cluster back as it was at the start. Your preferences, your saved filters and what you changed in Settings stay.
