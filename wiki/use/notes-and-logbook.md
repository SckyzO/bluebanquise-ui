---
icon: lucide/notebook-pen
---

# Write a note or a repair

A **note** is for the team: what you saw, or what is left to do. A **logbook entry** is for the history of the machine: what was done, which part, its serial number, and the ticket.

Both work in the demo and on a live site, for an [operator](roles.md). BBUI keeps them, with your name and the time. They change nothing on the node.

## Write a note

- **On one host:** open its page, go to the Journal card, type the note and click "Add".
- **On several hosts:** in Operations, click "Add a note…". Type the nodes, such as `c[001-004]`, then the note.
- **On hosts that you selected:** in Hosts, tick them, then choose "Add note…" in the Actions menu.

The field grows as you type, so you can read all your text. In the Journal card, `Enter` adds the note, which has one line there. In the "Add a note" dialogs, `Enter` adds it too, and `Shift` + `Enter` starts a new line. On a phone or a tablet, `Enter` starts a new line in these dialogs.

A note has 1000 characters at most. If it is about an issue, you can also write it in [the thread of the issue](take-an-issue.md#say-where-you-are).

## Write down a repair

1. Open the page of the host.
2. In the Journal card, change "Note" to "Logbook entry", type what was done and click "Add". A dialog opens with your text.
3. Add the part, its serial number, and the ticket or RMA number. You can leave these three empty.
4. Click "Add entry", or press `Enter`. An entry has one line, 1000 characters at most: if you paste several lines, they become one.

In the demo, "Logbook entry…" under "Back to production" opens the same dialog.

[![A logbook entry for c017, with the part, its serial number and the RMA number](../images/shots/task-logbook-light.png#only-light)](../images/shots/task-logbook-light.png)
[![A logbook entry for c017, with the part, its serial number and the RMA number](../images/shots/task-logbook-dark.png#only-dark)](../images/shots/task-logbook-dark.png)

Do this before you [bring the node back](out-and-back.md#bring-it-back): a note or a logbook entry is one of the steps back to production.

## Find it again

The page of a host has its own Journal, with the notes, the logbook and the events of the packs. Keep one kind with "Notes", "Logbook" or "Events".

For the whole cluster, open Operations, then Journal. Search a word, a serial number or a ticket, or keep one kind, a period, a node, a group or a person. [Its limits](index.md#find-an-issue-or-an-old-entry) are on the page of the screens.

[![The Journal of Operations, with its search and its filters above the entries](../images/shots/task-journal-light.png#only-light)](../images/shots/task-journal-light.png)
[![The Journal of Operations, with its search and its filters above the entries](../images/shots/task-journal-dark.png#only-dark)](../images/shots/task-journal-dark.png)

## Remove a text

You cannot change an entry. If a text should not be there, such as a password, an admin can [remove it](../run/remove-a-secret.md).

## What a viewer sees

None of this. Notes, logbook entries and the Journal are for operators.
