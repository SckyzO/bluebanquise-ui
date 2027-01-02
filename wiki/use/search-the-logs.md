---
icon: lucide/scroll-text
---

# Search the logs

The Logs page has the lines of every host in one place. You can look for a word on the whole cluster without opening a terminal.

This works in the demo, and on a live site that has Loki. It is for an [operator](roles.md).

## Find a line

1. Open Logs.
2. Choose the time range, at the top right.
3. Keep some hosts, with "Hosts" or "Group". "Rack" is there too when your inventory gives racks.
4. Keep one program with "Unit", such as `slurmd`.
5. Turn off the levels that you do not want. To see the errors only, turn off "warning" and "info".
6. Type a word or a phrase in "Line contains".

Each level button says how many lines of the range match the other filters, whether the level is shown or not. Errors that newer lines hide still count. On this page the numbers are there up to a range of 1 hour: Loki would take too long to count a day of the whole cluster, and your lines would wait for it. They also go when Loki takes more than 2 seconds to count. Choose other hosts, another unit or another text, or open the page again, to have them back.

Each filter takes lines away, and you need only the ones that help you. [The page of the screens](index.md#logs) says what each field accepts.

[![The Logs page, with the lines of slurmd alone](../images/shots/task-logs-light.png#only-light)](../images/shots/task-logs-light.png)
[![The Logs page, with the lines of slurmd alone](../images/shots/task-logs-dark.png#only-dark)](../images/shots/task-logs-dark.png)

The page shows the newest 400 lines that match, and the newest 50 on a phone, with the last one first. If the line you want is older, add a filter or choose a shorter range.

## Read one line

Click a line, or press Enter on it. The panel has the whole text, its host, its unit and its level. Click the "+" beside one of them to keep the lines that have the same value.

[![A kernel error, open in its panel, with the "+" buttons beside its host, its unit and its level](../images/shots/task-log-line-light.png#only-light)](../images/shots/task-log-line-light.png)
[![A kernel error, open in its panel, with the "+" buttons beside its host, its unit and its level](../images/shots/task-log-line-dark.png#only-dark)](../images/shots/task-log-line-dark.png)

## Stop the lines while you read

New lines come in by themselves. Click "Pause" to hold them, and "Resume" to go on. They also stop when you scroll back, until you return to the newest line or click "Resume" or "Jump to latest".

On a phone the newest line is at the top, so a new one would push down the one you read. The lines stop by themselves once you have scrolled past the newest, and go on when you come back to the top of the page.

## Keep the search, or share it

- Copy the address of the page: a colleague who opens it gets the same filters.
- "Save filter…" keeps it [under a name](shortcuts.md#save-a-filter).
- "Open in Explore" opens the same search in Grafana, when your site has a link to it.

## The logs of one host

The page of a host has a Logs tab, with the lines of that host alone. It has the same filters, without those that choose hosts. The address keeps them too. The level buttons have their numbers for any range. The numbers are read again every 30 seconds, or every 5 minutes for a range of more than a day. A button has no number when Loki does not answer, or when it gives no level that BBUI knows.

The lines stop when you scroll back, and the whole page of the host with them, until you return to the newest line, click "Resume" or "Jump to latest", or open another tab of the host. On a phone, the top of the page also starts them again.

## Find a line in the console

The Console tab of a host has what the machine wrote on its serial port, with the boot and the kernel's last words. Type a text in "Find in the console": "Previous" and "Next" go from one line that has it to another.

[![The console of a host that has lost a GPU, on the second line that the NVIDIA driver wrote](../images/shots/task-console-light.png#only-light)](../images/shots/task-console-light.png)
[![The console of a host that has lost a GPU, on the second line that the NVIDIA driver wrote](../images/shots/task-console-dark.png#only-dark)](../images/shots/task-console-dark.png)

The search reads the lines on the page, not the whole log of conman. On a phone, they are the last 50, and the search stays at the top of the screen while you read them.

## What a viewer sees

Logs is not in the menu of a viewer. A link to it opens a page that says it needs the operator level.
