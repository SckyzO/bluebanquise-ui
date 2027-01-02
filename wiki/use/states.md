---
icon: lucide/traffic-cone
---

# What the states mean

BlueBanquise has three packs:

- **Supervision** checks the hosts. The screen calls a check a probe.
- **Operation** reads their power through the BMC, the small controller that answers even when the host is off.
- **Slurm** runs the jobs. A drained node finishes its jobs and takes no new one.

BBUI makes one state from the three. The map calls it "Federated".

| State       | What it means                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| OK          | Nothing to look at                                                                                             |
| Error       | A probe fails, or failed and nobody has acknowledged it, the BMC does not answer, or the node is down in Slurm |
| Maintenance | Someone took the host out for maintenance, or it is drained in Slurm                                           |
| Unknown     | No recent data, the host was never checked, or none of its probes could be made                                |

## Maintenance comes before Error

A host with both shows as Maintenance, with a red dot on the map: "Error under maintenance". With another [style of the map](../configure/look.md#node-map-style) than BlueBanquise, the dot is a small diamond with an outline.

If Operation or Slurm stops answering, the map says "Not on the map" with its name.

## An error stays until someone acknowledges it

To acknowledge is to say "I have seen it". Until then the host stays in Error, even if the probe passes again. If the probe still fails, repair the host first: it stays in Error. [Bring it back](out-and-back.md#bring-it-back) has the steps in order.

## A host in maintenance is left alone

Supervision's regular probes skip it. It gets no event and no automatic action.

## Powered off is not an error

For Operation, a host that is off is fine. Supervision may still report it.

## Old data turns gray

When a pack answers with data older than three of its refresh periods, what it says is Unknown. The same goes for Supervision when it no longer answers. Without Operation or Slurm, [BBUI gives the state from the others](../install/live-site.md#how-often-bbui-reads). A host that was OK becomes Unknown. One that another pack has in Error or in Maintenance stays so.

## Drained is a maintenance, down is an error

A host's page says "Draining" while jobs still run on it, then "Drained". The lists and the map say "Drained" for both.

## A drained node that stops answering stays Drained

If you power off a drained node to repair it, it stays "Drained", with "not responding" beside it. Its general state is then Error, or Maintenance with the mark of an error.

## A resumed node is Resuming first

The node shows "Resuming" until it answers Slurm, and "Down" after 5 minutes without an answer. If someone resumed the node by hand, it shows "Down" until it answers.

## A drain reason says who wrote it

For example `[alice] DIMM swap`. When Supervision drained the node, the reason names the probes that failed: `supervision: ssh_check_dmesg_errors`.

## A host adds up the checks of its groups

The inventory puts hosts in groups, and a group can set probes. A host gets those of all its groups, in the order of the inventory. When two groups set the same probe, the later one wins. The host's page shows which, in Probes, in the demo alone: [today's packs](../install/live-site.md#what-depends-on-your-site) do not say it.

## Not checked is neither passed nor failed

A probe is "Not checked" when it could not be made, for example because Prometheus does not answer. It raises no error, drains nothing, and clears no error. You see this state in the demo alone: today's packs do not have it.

The host's page says what the probe found when it was last checked, for example "Failed when last checked, 09:46".

Such a probe holds back a host that is out of production only if it may be what stopped it, or if it failed when it was last checked. The host's page says so.

The host waits until the probe is checked again. If the probe can no longer be checked, correct it in the inventory or take it out, or bring the host back by hand from its Actions menu.

To see one in the demo, choose "Stop Prometheus" in the [Director](demo.md), then "Probe now" on the page of `g042`.

## A viewer gets the summaries only

They see the state of every host, but not its page. See [Roles](roles.md).

## A state never depends on color alone

Each state also has its own fill or shape on the map. Profile, Node map, shows the style of your site on a few sample nodes, and there you can make your own. The editor warns you when two states differ by color alone.
