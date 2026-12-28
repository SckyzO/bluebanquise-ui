# What the states mean

Each host has one general state, made from what Supervision, Operation and Slurm say of it. The map calls it "Federated".

| State       | What it means                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| OK          | Nothing to look at                                                                                   |
| Error       | A check failed and nobody has acknowledged it, the BMC does not answer, or the node is down in Slurm |
| Maintenance | Someone took the host out for maintenance, or it is drained in Slurm                                 |
| Unknown     | No recent data, or the host was never checked. BBUI cannot tell if it is fine                        |

BBUI follows the rules of BlueBanquise. Here they are, one by one.

## Maintenance comes before Error

When the packs disagree, the general state is the first of these that one of them gives: Maintenance, Error, Unknown, OK. A maintenance could hide an error, so the map puts a red dot on the host: "Error under maintenance".

A pack that has nothing to say about a host does not count. If Operation or Slurm stops answering, BBUI gives the state without it, and the map says "Not on the map" with its name. If Supervision stops answering, its hosts turn gray once its data is too old.

## An error stays until someone acknowledges it

A check that failed and now passes does not clear the error. The host stays in Error until someone acknowledges it, so a problem that comes and goes at night is still there in the morning.

## A host in maintenance is left alone

Supervision's regular checks skip it. It gets no event and no automatic action until the maintenance ends.

## Powered off is not an error

For Operation, a host that is off is fine. A BMC that does not answer is an error. Supervision may still report the host, since it cannot reach it.

## Old data turns gray

When the data of a pack is older than three of its refresh periods, its hosts become Unknown. If Slurm is read every 30 seconds, that is after 90 seconds. Old data never shows as OK.

If you come back to a tab that was hidden, or to a computer that slept, the hosts keep their last state while BBUI asks again, for 35 seconds at most.

## Drained is a maintenance, down is an error

This goes for a node that Slurm is draining too. The page of the host says "Draining" while jobs still run on it, then "Drained". The lists, the counts and the map say "Drained" for both.

## A drained node that stops answering stays Drained

Say you drain a node, then power it off to repair it. It stays "Drained", with "not responding" beside it, and keeps who drained it and why.

- The time of the drain shows only if BBUI finds that drain among the recent actions of the Slurm pack. It does not for a drain sent by hand, nor for a viewer on a live site.
- The Slurm pack counts this node as an error. The general state is then Error, or Maintenance with the red dot.

## A resumed node is Resuming first

After a resume, the node shows "Resuming" until its Slurm daemon, `slurmd`, answers. After 5 minutes without an answer, it shows "Down".

BBUI knows about the resume from the actions of the Slurm pack. If someone resumed the node by hand, it shows "Down" until it answers. Viewers on a live site see "Down" too. The old drain reason is not shown.

## A drain reason says who wrote it

Slurm keeps it as `[alice] DIMM swap`. When Supervision drained the node, the reason names the checks that failed, as `supervision: ssh_check_dmesg_errors` or `[supervision] ssh_check_dmesg_errors`. BBUI reads both.

## A host adds up the checks of its groups

A host gets the checks of all its inventory groups, in the order `bluebanquise_supervision_checks` writes them. When two groups set the same check or the same action, the later one wins. The drift check, which compares the host with the inventory, and the SSH user come from the last group that sets them.

The Probes section of a host's page shows what each group gives and which one wins.

## Not checked is neither passed nor failed

Supervision can report a check as "Not checked", for example when it needs Prometheus and Prometheus does not answer. That raises no error, drains nothing, and does not clear an error that is already there.

On a live site, you see it only if your version of Supervision reports it.

BBUI adds a rule of its own. Such a check holds back a host that is out of production only if it may be what stopped it:

- Supervision's drain names it.
- An error names it: the one still to acknowledge, or one from the 7 days before the host was taken out, or since.
- BBUI cannot read an error, and so cannot rule it out.

To see one in the demo, choose "Stop Prometheus" in the [Director](demo.md), then "Probe now" on the page of `g042`.

## A viewer gets the summaries only

Viewers see the state of every host, but not its page, nor the notes and reasons people wrote. See [Roles](roles.md).

## A state never depends on color alone

Each state also has its own fill or shape on the map, and its name in the legend. If you [change the style](../configure/look.md#node-map-style) and two states differ by color alone, the editor warns you. It does not save two states that look the same.
