---
icon: lucide/bell-off
---

# Silence an alert

A silence stops the notifications of an alert for a while. The alert is still there, and so is the issue in Operations.

**In the demo only, for now.** On a live site, BBUI shows the silences. To make one or to end one, use Alertmanager.

You need to be an [operator](roles.md).

## In one click, for 2 hours

1. Open Alerts and click the alert.
2. Click "Silence this alert 2 h", or "Silence host 2 h" for every alert of this host.

[![The detail of an alert, with its two buttons that silence for 2 hours](../images/shots/task-alert-light.png#only-light)](../images/shots/task-alert-light.png)
[![The detail of an alert, with its two buttons that silence for 2 hours](../images/shots/task-alert-dark.png#only-dark)](../images/shots/task-alert-dark.png)

It asks nothing more. To say why, or to choose another length, use the dialog below.

## With a reason, and for as long as you need

1. On the page of the host, open "Actions" and choose "Silence…".
2. Choose the scope: this alert only, or every alert of the host.
3. Choose how long: from 1 to 48 hours, or "Custom", from 5 minutes to 30 days. For a host in maintenance, "Until the maintenance ends" is often the right one.
4. Say why in the comment. Alertmanager keeps it, with your name.
5. Click "Create silence".

[![The dialog of a silence on c145, with its scope, its length and its comment](../images/shots/task-silence-light.png#only-light)](../images/shots/task-silence-light.png)
[![The dialog of a silence on c145, with its scope, its length and its comment](../images/shots/task-silence-dark.png#only-dark)](../images/shots/task-silence-dark.png)

"Matchers" shows exactly what Alertmanager will use, and the line under it says how many alerts go quiet now.

For many hosts, select them in Hosts first. For a whole rack, [Alerts has a button](index.md#alerts).

## End it sooner

A silence ends by itself. To end it now, open Alerts, find it under Silences and click "Expire". On the page of a host, it is "Expire silence…", in the Actions menu. The alerts that still fire notify again.

## What a viewer sees

A viewer sees what is silenced and until when, without who did it or why. They have no button to silence.
