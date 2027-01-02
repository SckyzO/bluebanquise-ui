---
icon: lucide/wrench
---

# Take a node out and bring it back

Take a node out of production before you repair it: Slurm sends it no new job, and Supervision leaves it alone.

**In the demo only, for now.** On a live site, you drain and resume with Slurm's or the packs' own tools. BBUI shows the steps back to production and ticks them as you go, but does not do them for you. To have BBUI do all of it there, [plan a maintenance](plan-a-maintenance.md).

You need to be an [operator](roles.md).

## Take it out

1. On the page of the node, open "Actions" and choose "Take out of production…".
2. Give the reason.
3. Read what will happen, then confirm. The dialog closes, and the page shows how it goes.

[![The dialog that takes c004 out of production: its job keeps running, and no new one starts](../images/shots/task-take-out-light.png#only-light)](../images/shots/task-take-out-light.png)
[![The dialog that takes c004 out of production: its job keeps running, and no new one starts](../images/shots/task-take-out-dark.png#only-dark)](../images/shots/task-take-out-dark.png)

BBUI drains the node in Slurm, then starts its maintenance in Supervision. The jobs that run go on until they end, so wait for the last one before you touch the machine. The node says "Draining", then "Drained".

Stay on the page of the node until BBUI has started the maintenance. If you leave before, the node is drained but not in maintenance. If Slurm refuses the drain, the maintenance does not start.

## Bring it back

The page of a node that is out has a card, "Back to production", with the steps in order:

1. Drain it in Slurm.
2. Repair it, then write down what was done, in [a note or a logbook entry](notes-and-logbook.md#write-down-a-repair).
3. Probe it, until every probe passes.
4. Acknowledge the error.
5. End the maintenance.
6. Resume it in Slurm.

A step with nothing to do is already ticked, and a node that is not in Slurm has no step for Slurm. A step that has to wait says what for.

[![The card "Back to production" of c017: it is drained, and the next step is to write down the repair](../images/shots/task-back-light.png#only-light)](../images/shots/task-back-light.png)
[![The card "Back to production" of c017: it is drained, and the next step is to write down the repair](../images/shots/task-back-dark.png#only-dark)](../images/shots/task-back-dark.png)

Each step has its button. To do the rest in one go, click "Run the remaining steps…" and give a reason. BBUI needs the repair written down first. It stops at the first step that fails, and "Stop" ends it between two steps. Stay on the page until the end: the steps stop when you leave it.

[![The dialog that runs the last two steps for c211](../images/shots/task-run-light.png#only-light)](../images/shots/task-run-light.png)
[![The dialog that runs the last two steps for c211](../images/shots/task-run-dark.png#only-dark)](../images/shots/task-run-dark.png)

On a live site, this card has the same steps, without any button. Write the repair in the Journal card. The steps get ticked as the packs see the change.

## Drain or resume from the Slurm page

Use this form when you only want to drain, without a maintenance, or for a list of nodes.

[![The form of the Slurm page, filled in to drain four nodes](../images/shots/task-drain-form-light.png#only-light)](../images/shots/task-drain-form-light.png)
[![The form of the Slurm page, filled in to drain four nodes](../images/shots/task-drain-form-dark.png#only-dark)](../images/shots/task-drain-form-dark.png)

Type the nodes, or click them on the map. "Drain" needs a reason, which Slurm keeps with your name in front, as in `[jdoe] disk swap`. "Resume" needs none.

## What a viewer sees

A viewer sees in Operations that the node is in maintenance and who is on it, without the reason. The page of a host and Slurm are for operators.
