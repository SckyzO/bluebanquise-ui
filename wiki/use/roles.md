---
icon: lucide/users
---

# Roles

There are three roles. An operator can do all that a viewer can, and an admin all that an operator can.

| Page or action                                            | Viewer        | Operator      | Admin |
| --------------------------------------------------------- | ------------- | ------------- | ----- |
| Overview, Operations, Hosts, Alerts                       | Yes, in short | Yes           | Yes   |
| Profile                                                   | Yes           | Yes           | Yes   |
| The page of a host, Slurm, Logs                           | No            | Yes           | Yes   |
| Notes and reasons on hosts and in Operations, the Journal | No            | Yes           | Yes   |
| Take an issue, write a note                               | No            | Yes           | Yes   |
| Plan a maintenance, start or cancel one                   | No            | Yes           | Yes   |
| Act on the hosts, silence alerts (demo)                   | No            | Yes           | Yes   |
| Test a probe on a host (demo)                             | No            | Yes           | Yes   |
| Power several hosts at once (demo)                        | No            | One at a time | Yes   |
| Remove the text of a note                                 | No            | No            | Yes   |
| Settings                                                  | No            | No            | Yes   |

The rows marked "demo" do not exist on a live site yet: there, no page probes, drains or powers a host, for any role. See [what works on a live site](../install/live-site.md).

## Viewer

A viewer sees how the cluster is doing, without the notes and the reasons people wrote in Operations and on the hosts:

- **Overview** has the tiles, the list of what needs someone, without the notes and reasons, the map, the load and the power, but not "What happened". "Slurm queue" gives a viewer its totals alone, "Maintenances" gives no reason, and "My nodes" and "Nodes and racks" are not there.
- **Operations** says what needs someone and who is on it, without the notes and reasons. The Journal is locked, and buttons such as "Assign to me" are disabled: "Operator role needed." "Mark as seen" works. Planned has the plans, their nodes and their times, without the reasons.
- **Hosts** has the list and the racks. There are no boxes to select hosts, no Groups tab and no "Add a probe…".
- **Alerts** has the alerts, the silences and the rules, without the buttons to silence. A silence says what it covers and until when, not who made it nor why. The same goes for a silence in Operations.

Slurm and Logs are not in the menu. A link to one of them, or to a host, opens a page that says it needs the operator level. A link to Settings opens Profile instead.

## Operator

An operator opens every page but Settings. They can [take an issue](take-an-issue.md), [write notes and logbook entries](notes-and-logbook.md), prepare the lines of a new probe with "Add a probe", try a Prometheus query there before it becomes one, and get a script to start from for a probe of their own. They [plan the maintenances](plan-a-maintenance.md) that BBUI runs.

In the demo, an operator also probes, acknowledges, drains, resumes, starts maintenances, silences alerts and tests one probe alone, which changes nothing on the host. Power on, off and reset work on one host at a time: on more, the menu says "Admin only on more than one node." [How to act on hosts](act-on-hosts.md) has the details.

## Admin

An admin also opens Settings and can [remove the text](../run/remove-a-secret.md) of a note or a logbook entry. In the demo, an admin can change the power of several hosts at once. The Actions menu of a host's page also has "Edit inventory", which does nothing yet: "Coming next".

## Where the role comes from

- **In the demo**, you are `jdoe`, an operator. Change the role in the user menu, at the top right, to see what each one sees. A reload makes you an operator again. When the demo opens [on a login page](demo.md#open-it-on-a-login-page), the role is the one of the account: log out, then log in as someone else.
- **On a live site**, the role is the one of [your account](../run/logins.md), and you cannot change it in BBUI. Settings is read only. A viewer does not see who started a maintenance, nor when.
