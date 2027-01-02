---
icon: lucide/hand
---

# Take an issue

Take an issue to tell the others that you are on it, so that two people do not repair the same node. It changes nothing on the node itself.

This works in the demo and on a live site, for an [operator](roles.md).

## Take it

1. Open Operations. The issues that nobody is on come first.
2. Click the row of the issue. Its panel opens on the right, with the nodes of the issue: what is wrong with each one, its state in Slurm, its jobs, its power and who is on it. From 1920 px wide, the panel is wider and what is wrong has a column of its own; on a smaller screen it is under the name.
3. Click "Take it". Your name is now on the nodes, for everybody.

[![The panel of an issue that nobody is on, with the "Take it" button](../images/shots/task-take-light.png#only-light)](../images/shots/task-take-light.png)
[![The panel of an issue that nobody is on, with the "Take it" button](../images/shots/task-take-dark.png#only-dark)](../images/shots/task-take-dark.png)

If a colleague already has some of the nodes, "Take it" gives you the others only.

On the page of a host that needs something, the same button is "I'm on it", under the name of the host.

## Say where you are

Write in the "Thread" of the panel, under the nodes. `Enter` sends the comment, signed with your name, and `Shift` + `Enter` starts a new line. On a phone or a tablet, `Enter` starts a new line: press "Comment" to send.

Your comment also goes to the [Journal](notes-and-logbook.md#find-it-again). After a while without news from you, the list says "No update for 2 h 40" in orange.

## Take over from a colleague

When somebody has all the nodes, the button is "Take over…". It says who is on them and since when, and asks you to confirm. Talk to them first: the nodes become yours, and the Journal says so.

[![The question that "Take over…" asks, with the name of the person who is on the node](../images/shots/task-take-over-light.png#only-light)](../images/shots/task-take-over-light.png)
[![The question that "Take over…" asks, with the name of the person who is on the node](../images/shots/task-take-over-dark.png#only-dark)](../images/shots/task-take-over-dark.png)

## Let it go

Click "I'm done" in the panel, or on the page of the host. The nodes are free again.

You can also do nothing. The claim ends by itself once all its nodes are back in production, with no alert left on them. On a live site, this needs [an account for BBUI on the packs](../install/packs.md#let-bbui-end-the-claims).

## What a viewer sees

A viewer sees the issues and who is on them, but not the thread. The buttons are disabled: "Operator role needed."
