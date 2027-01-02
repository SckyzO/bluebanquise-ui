---
icon: lucide/calendar-clock
---

# Plan a maintenance

You give the nodes and the times. BBUI drains the nodes before the start, puts them in maintenance, checks them at the end and brings them back. You do not have to keep a page open.

This works in the demo and on a live site, for an [operator](roles.md). A live site needs [an account for BBUI on the packs](../install/packs.md#let-bbui-end-the-claims). Without it, there is no "Planned" tab.

## Make the plan

1. In Operations, click "Plan a maintenance…". You can also open the "Planned" tab and click the calendar at the time you want.
2. Choose the kind:
    - **Maintenance** drains the nodes, puts them in maintenance, then brings them back.
    - **Update** does the same, under another name.
    - **Drain only** drains the nodes, and resumes them at the end.
3. Type the nodes, such as `c[065-068]`. The line under the field says how many jobs run on them now.
4. Give the reason. It goes with the drain in Slurm, so that users know why the node is out.
5. Choose the start and the end. A plan lasts 7 days at most.
6. In "Drain from", say how long before the start the nodes stop taking new jobs. Take longer than your usual jobs: BBUI kills none, and a job that still runs at the start goes on.
7. "Who intervenes" has your name. Change it if somebody else does the work.
8. Click "Plan maintenance".

[![The form of a maintenance, planned for the next morning on four nodes](../images/shots/task-plan-light.png#only-light)](../images/shots/task-plan-light.png)
[![The form of a maintenance, planned for the next morning on four nodes](../images/shots/task-plan-dark.png#only-dark)](../images/shots/task-plan-dark.png)

Two plans cannot have the same node at the same time. A plan has its nodes from the start of its drain to its end. If another plan has one of yours then, the form says which one.

## Follow it

The "Planned" tab has the plans in a calendar. Click one to see its nodes, its state, and what it did so far.

[![The Planned tab, with two plans in the calendar of the week](../images/shots/task-planned-light.png#only-light)](../images/shots/task-planned-light.png)
[![The Planned tab, with two plans in the calendar of the week](../images/shots/task-planned-dark.png#only-dark)](../images/shots/task-planned-dark.png)

## Change your mind

You cannot edit a plan. Open it, then:

- **Before it starts:** "Cancel…". The nodes that it already drained go back to production. Then make another plan.
- **While it runs:** "End now…". BBUI checks the nodes at once and brings back those that pass. After a "Drain only", they all go back at once.

## If it goes wrong

- A plan that is up to 15 minutes late starts by itself. After that, [it waits for you](index.md#when-a-plan-did-not-start): a banner says so, with "Start now…".
- A node that fails its checks at the end stays in maintenance, and the plan is "Held". See [what to do then](../run/troubleshooting.md#a-planned-maintenance-left-nodes-out).

## What a viewer sees

A viewer sees the plans, their nodes and their times, without the reasons. They cannot make, cancel or end one.
