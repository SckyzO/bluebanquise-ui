---
icon: lucide/power
---

# Turn a host on or off

BBUI does it through the BMC of the host, so it works even when the system of the host no longer answers.

**In the demo only, for now.** On a live site, BBUI reads the power and changes nothing. Use the Operation pack there.

An [operator](roles.md) can turn one host on or off. For several at once, you need to be an admin.

## One host

1. Open the page of the host, then "Power".
2. Choose what to do:
    - **Power on…**
    - **Power off…** cuts the power. The jobs that run on the host are lost.
    - **Power reset…** restarts the host at once. Its jobs are lost too.
3. Read the dialog. For "Power off…" and "Power reset…", it says how many jobs it kills.
4. Give a reason, then confirm.

[![The Power menu of c004](../images/shots/task-power-menu-light.png#only-light)](../images/shots/task-power-menu-light.png)
[![The Power menu of c004](../images/shots/task-power-menu-dark.png#only-dark)](../images/shots/task-power-menu-dark.png)

[![The dialog that turns c004 off, and says how many jobs it kills](../images/shots/task-power-off-light.png#only-light)](../images/shots/task-power-off-light.png)
[![The dialog that turns c004 off, and says how many jobs it kills](../images/shots/task-power-off-dark.png#only-dark)](../images/shots/task-power-off-dark.png)

To lose no job, [take the host out of production](out-and-back.md#take-it-out) first and wait for its jobs to end.

## Choose what it starts from

"Next boot device", in the same menu, sets what the host uses at its next start. It restarts nothing by itself:

- **Network (PXE)…** reinstalls the host at its next start.
- **Disk…** starts the system that is on the disk.
- **BIOS setup…** stops in the settings of the BIOS.

An operator can do this on several hosts at once.

## Many hosts at once

Select them in Hosts, then open "Power". BBUI does not start them all together, so that the power supply and the network can follow:

- **On and reset:** 50 hosts every 10 seconds, spread over the racks.
- **Off:** 200 hosts at a time.

Keep BBUI open until the end: it is your browser that sends each part. "Stop the rest" keeps back the parts that have not gone yet: their hosts are "Not sent", which is not a failure, and "Send them" sends them after all. If your computer slept for more than 5 minutes, BBUI asks before it sends the rest.

The rest is as for [any action on many hosts](act-on-hosts.md#read-before-you-confirm).

## What a viewer sees

A viewer cannot change the power. They see the power that the cluster uses, on the Overview.
