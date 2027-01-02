---
icon: lucide/keyboard
---

# Shortcuts, filters and time range

Press `?` on any page for the shortcuts your role can use.

## Keyboard

| Key                          | What it does                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `Ctrl` + `K`, or `Cmd` + `K` | Open the search: go to a page, a host, a rack, a set of nodes or a saved filter                      |
| `?`                          | Show the shortcuts                                                                                   |
| `/`                          | Go to the filter, on Alerts, Hosts, Logs, and the Logs and Console tabs of a host                    |
| `g` then `o`                 | Overview                                                                                             |
| `g` then `a`                 | Alerts                                                                                               |
| `g` then `h`                 | Hosts                                                                                                |
| `g` then `s`                 | Slurm, for operators                                                                                 |
| `g` then `l`                 | Logs, for operators                                                                                  |
| `j` and `k`                  | Alerts: next and previous alert                                                                      |
| `Enter`                      | Open the selected row, in Alerts, in Now of Operations and in the logs. In Now, a click opens it too |
| `x`                          | Alerts: fold or unfold the group                                                                     |
| `s`                          | Alerts: silence the alert for 2 hours, at once, for operators, in the demo only                      |
| `Shift` + `S`                | Alerts: silence its host for 2 hours, at once, for operators, in the demo only                       |
| `Esc`                        | Close the open panel or dialog                                                                       |

Except `Ctrl` + `K` and `Esc`, these keys do nothing while you type in a field or while a dialog is open. Those of Alerts need the list: they do nothing while you are in the panel of an alert. To end a silence, choose "Expire" under [Silences](silence-an-alert.md#end-it-sooner). The demo has [a few more](demo.md#the-presenters-keys), for the presenter.

To turn the single-key shortcuts off, open Profile, Preferences, Keyboard. `Ctrl` + `K` keeps working.

In the search, an operator can type a host, such as `c017`, and press `Enter` to open its page. A set such as `c[001-004]` opens the list of these hosts. In the demo, other lines act on the whole set: "Probe now", which starts at once, a drain, a maintenance or, for an admin, a power reset. A viewer finds pages and saved filters only.

## Share a link with its filters

The address of the page holds the filters, so a reload keeps them, and a colleague who opens your link sees the same view:

```text
/hosts?state=maintenance&nodes=c[001-032]
```

This works on Alerts, Hosts, Logs and Operations. The address also has the tab and, on Alerts and Operations, the open panel.

## Save a filter

On Alerts, Hosts and Logs, "Save filter…" keeps the filters under a name. "Saved", beside it, opens them again, and so does `Ctrl` + `K`.

You can save 50 filters per page. To rename or delete one, open Profile, Saved filters. They stay in your browser: to give one to a colleague, open it and send the link.

## Choose the time range

Overview, a host's page and Logs share one time range, from the last 5 minutes to the last 7 days. Pick it at the top of a host's page or of Logs, or on "Load", "Power" or "Load and power" on the Overview, and the others follow. It is in the address too.

The range is 30 minutes when you start. To change that, open Profile, Preferences, "Default chart range". On the Overview, pick a range, then "Make it my default" in the same menu.

"Pause" stops the charts, or the new lines on Logs, while you read. It ends when you leave the page.
