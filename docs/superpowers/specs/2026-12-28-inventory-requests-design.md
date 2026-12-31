# Asking for a change of the inventory's probes

An operator prepares a change of a probe in BBUI. BBUI keeps it as a request, with its author and its reason, and never writes the inventory. Someone on the management server accepts it with a small program, `bbui-inventory`, then runs Ansible.

This is the design of issue #138. The code waits for BBUI's actions on a live site (#264) and for the Ansible role (#137). It builds on the panel "Add a probe", built with #122 (its design: `git show 40dbb3e8:docs/superpowers/specs/2026-12-27-manual-probes-design.md`), and on `2026-12-15-bbui-store-design.md` (the store, the logins, the worker, the role).

The mockup is in `.superpowers/sdd/2026-12-28-138-mockup/` of the batch worktree (local, git-ignored). I approved it on 2026-12-28. "My call" marks what I settled while writing, without a question.

## Decided on 2026-12-28

| Question | Answer |
|---|---|
| How far | BBUI proposes, a person accepts |
| What can change | The probes of a group and their arguments: add, change, remove. Anything else is refused |
| Where the inventory is | On the management servers, with git behind a virtual address (VIP). BBUI may run on another server than git |
| Accepting | A small program on the management server |
| Reading the inventory | The same program sends BBUI the probes. BBUI has no git, no key and no copy of the inventory |
| Running Ansible | A person. BBUI gives the command |
| Who asks | A setting with three values. By default operators and admins ask, and whoever accepts on the server reads |
| A site without the program | The request, with the lines to copy |
| Where the requests are | A tab of Operations |
| "Edit inventory" on a host | Removed |
| What BBUI does not edit | A variable set in two files, that comes from a template, or that is encrypted: no request, the lines to copy ("What the program reads") |
| The number to type above 16 hosts | Asked for a change and for a removal too ("The typed number") |
| The comments of the file | They stay on the server |
| The command that applies the change | The site's own, with no default |
| Passwords | They should be variables of Ansible Vault or OpenBao, never in clear |

**A branch, later.** The program could push each request to a branch `bbui/…`, for a site that reviews with git. Nothing is prepared for it: no setting, no code.

## Why

- Today the panel ends with lines to copy. The reader still has to find the right file and the right place. Of two equal keys, YAML keeps the last one, so a bad paste can lose a probe.
- Someone with no access to the server has no way to ask, and nothing keeps who wanted a change, or why.
- The inventory is applied as root on the whole cluster. A web page that writes it would give root to whoever breaks into that page. So BBUI asks, and the server decides.

## Out of scope

- Any other variable of the inventory, `on_fail`, `drift_check` and `ssh.username` among them.
- "Some hosts" in the panel: it makes a group in another file, so it keeps its lines to copy (my call, from "anything else is refused").
- The alert rules and their thresholds, which are Prometheus'.
- Running Ansible, `git push`, and any merge of two changes.
- Removing the reason of a request that was accepted: git has it, and BBUI would clean one copy of two. For one closed without being accepted, an admin has `Remove text…`, as for a note (my call).

## The panel

### Add a probe

Steps 1 to 3 stay. Step 4 is now `Ask for it`:

- **The change on the real file**, as a diff titled with the file's name. A comment of the file shows as `# …`: the program does not send comments. The new line goes last in the group's `probes:`.
- Under it, "Inventory read 1 min ago, commit 3f2a91c".
- **`Reason`**, required, one line of 1000 characters at most. "Kept with the request, and written in git when it is accepted."
- "Nothing changes yet: somebody with access to the management server accepts it there, then runs Ansible." When an admin approves first: "Another admin approves it first. Then somebody accepts it on the management server and runs Ansible."
- In the footer: `Close`, `Copy the lines`, and `Send the request`, the primary one. `Copy the whole block` stays only where every file was read and none sets the variable, or on a site without the program (my call).

A request is for one probe on one group. With several groups chosen, the button is `Send 3 requests`: they are saved together, or not at all, and each one is accepted alone (my call).

**A group with no block yet** gets three lines, after every other group. The program cannot tell whether a group has hosts, so BBUI says it here, as today: "BBUI does not know which hosts are in this group…".

### Change or remove a probe

On the Groups tab each probe becomes a button, `Change ssh_check_gpu_nvidia on fn_gpu`. The panel is "GPU health, on fn_gpu", "BBUI prepares the change. The inventory holds it.", with three steps:

1. `What changes`: `Change it` or `Remove it`, what the probe checks, and its `Arguments`, with "Today: 85" under them.
2. `Where`: the hosts, what a failure does to them, and the other groups that set this probe, as in "Add a probe". For a removal, when no other group sets it: "No other group sets this probe: nothing will watch the GPUs of these 64 hosts any more. A host it has stopped keeps its error and its drain, until you acknowledge and resume it." When it is the last probe of some hosts, and they have no drift check: "It is the last probe of 14 hosts: Supervision will no longer watch them at all."
3. `Ask for it`, as above.

- The tab shows what Supervision runs. When the inventory already has something else, the panel starts from the inventory and says so: "The inventory has / 80 since commit b71d0e4. It is not applied yet."
- A probe with a request says it on its button: "#42 waits", "#41 to redo", "#40, 60 of 64".
- The button is for operators and admins. Hosts › Groups needs Supervision's proposal 6, as today. Without it the tab is not there, and only "Add a probe" can send a request.

### The typed number

It is the rule of "Add a probe", above 16 hosts: "Type 64 to see the change".

| Case | Asked | Text |
|---|---|---|
| A new probe or a change, nothing was tried | Always | "Asked because nothing was tried on these 64 hosts." |
| A new probe or a change that was tried | When more than 16 hosts would be stopped | "Asked when more than 16 hosts would be stopped, as for every action." |
| A new probe or a change that was tried on a few hosts, and every host checked fails | When it goes on more than 16 hosts | "Asked because every host checked fails. The other 60 were not tried." |
| A removal | Always | "Asked because this takes a probe off 64 hosts." |

### What can be typed

The panel, the server and the program each check it, with the same rules:

- **The probe:** the name of a script, never a path, with a name after `@` where the pack allows one.
- **The group, the probe and the name after `@`:** letters, digits, `_`, `.` and `-`, starting with a letter or `_`.
- None may be a word that YAML reads as something else, such as `on`, `yes` or `null`.
- **The arguments:** plain words, as in the panel today: letters, digits and `/ . , : @ + - _ = %`. For `check_prometheus`: a query, `above` or `below`, and a number.
- **Printable ASCII only**, and no `{{`, `{%` or `{#`: "Ansible would read this as a template."
- **No password.** An argument that looks like one is refused: "This looks like a password. Put it in the vault, and write the line by hand."

What falls outside keeps `Copy the lines` where the panel gives lines today.

## The requests

A fourth tab of Operations, `Requests`, for operators and admins, with the count of the open ones. A viewer does not see it, as for Groups.

- Two chips, `Open (3)` and `All (5)`, then the date and commit of the last reading.
- The columns: Request, Change, Arguments (`85 → 88`), Group, Hosts, State, Asked by, Reason, Asked. Newest first, 50 per page.
- **A search**, over the number, the probe, the group and the author, as on Groups (my call). The pictures had none, and "All" only grows.
- **On a phone** the picture cuts the tab: the four tabs are about 33 px too wide at 390 px. Under 640 px each tab has 6 px of padding on its sides instead of 12, so all four and their counts fit. On a narrower screen the open tab is scrolled into view, count included (my call).

An open request is a drawer: the steps Asked, Approved (only when needed), Accepted and Applied, then what it is, the diff, and what is left to do. Its address is `/operations?tab=requests&request=42`.

### States

BBUI does not store most states: it works them out from the inventory and from Supervision, with one rule in `src/store/` for the simulator and the server.

| State | When | What the drawer says |
|---|---|---|
| Needs an admin | The setting asks for it, and nobody has approved yet | "An admin other than mlefevre approves it." |
| Waiting | The inventory still has the line the request started from | `bbui-inventory accept 42` |
| To redo | It has neither that line nor the one asked | What the line was, what it is now, and since which commit |
| In the inventory | It has the line asked | The command to run Ansible |
| Applied on 60 of 64 | The same, and some hosts run it | The hosts that do not, and which of them are in maintenance |
| Applied | Every host of the group runs it | |
| Replaced | A later request for the same probe and group is in the inventory | "Replaced by #43." |
| Refused, Withdrawn | An admin, or the author, closed it | Who, when and why |

- **The inventory wins.** A line written by hand moves the request too, approved or not. A line that comes back, after a `git revert` or a VIP that moved to an older copy, moves it back.
- **Applied, Replaced, Refused and Withdrawn are final.** Without "Replaced", a request held at 60 of 64 by one host in maintenance would come back to `Waiting` the day a later one restores the old value.
- **"Not read" is never "no line".** A reading that has a word in place of the probes ("Sending") changes no state. The requests keep theirs, with the reason above the list, and no new one can be sent.
- **To redo:** `Do it again…` opens the panel on today's line. Sending it withdraws the old request. BBUI never merges two changes.
- **One request at a time** for a probe of a group, until it is in the inventory: "Request #42 already changes this probe."
- **Closing one:** its author has `Withdraw…`, an admin has `Refuse…`, each with a reason, until it is in the inventory.

### Knowing that it is applied

The worker (#134) reads the last pass of the hosts of the group.

- Where Supervision gives its groups (proposal 6), one call says what it has loaded. The worker reads the hosts only once the line asked is there. Elsewhere it reads each host again every 10 minutes at most.
- It reads 64 hosts per round of 30 s, for all the requests together, and never again a host that is done. These reads come after the steps of the plans and never delay one.
- A host is done when its last pass has the probe with the arguments asked, or with those of a later group that sets it too. For a removal, when the pass has no such probe, or only another group's.
- A host that loses its last probe is no longer supervised: Supervision answers 404, in JSON. For a removal that is done. A 404 that is not JSON comes from Apache, and says nothing.
- A host in maintenance has no new pass, so it holds the count until it is back. A host that does not answer still gets a pass, with the new arguments, and counts as done.
- A host that leaves the group leaves the count.
- A group with no block yet is unknown to Supervision until the role is applied. The request waits for it: "Supervision does not know this group yet."
- For a group whose hosts nothing gives, or on a site without a service account, the request ends at "In the inventory" and leaves the open ones.

### Who asks, who approves

A card "Probe requests" in Settings, Operations, with an icon like its neighbours. It is `probeRequests` in `config.json`, then an override once Settings are saved on the server (#135).

| Value | Label | Text |
|---|---|---|
| `open` (default) | Operators and admins ask | "Whoever accepts it on the server reads it. BBUI adds no step." |
| `approve` | An admin approves first | "Operators and admins ask. The command for the server shows once an admin other than the author has approved." |
| `admins` | Only admins ask | "Operators still copy the lines." |

The server enforces it. A request keeps the rule it was sent under (my call). BBUI alone checks the approval: the program shows it, and cannot prove it.

### A site without the program

The request and its follow-up stay. The drawer gives the line, the file and the role to apply, in place of the command. BBUI does not see the inventory, so the request is `Waiting`, with the time of the last check, until Supervision runs the new line. "If nobody will do it, withdraw the request."

It is the same for a site that keeps its inventory out of git: the program works on commits only.

### When the inventory cannot be read

After three minutes with no good reading, three periods as for the packs, a banner says "BBUI has not read the inventory since 08:12 UTC, 1 h 08 ago". The states stay as they were and may be late. No new request can be sent. What was typed stays, and `Copy the lines` still works.

## The program

`bbui-inventory` is one file of Python, installed by the role of #137 on each management server.

**Why Python** (my call). BlueBanquise's bootstrap installs `python3` and `git` on every management server, so nothing is added. It uses the standard library alone, from Python 3.9, the oldest one its supported systems have there. It does without PyYAML, which comes with Ansible in a separate environment.

| Command | Does |
|---|---|
| `bbui-inventory accept 42` | Shows a request, asks, and commits it |
| `bbui-inventory send` | What the timer runs: reads git, sends the probes to BBUI |
| `bbui-inventory show` | Prints exactly what `send` would send, and sends nothing |

It runs as `bluebanquise` and **refuses to start as root**. Its settings are in `/etc/bluebanquise/bbui-inventory.conf`, written by the role, with no secret: BBUI's address and its CA, the folder of the inventory, the branch, and the command that applies it. None of them can be given on the command line.

### Accepting

```
$ bbui-inventory accept 42
Request #42, from BBUI
  Asked by   mlefevre, 11 Dec 08:52 UTC
  Reason     The GPUs run at 84 °C under a full load, and three nodes were drained this
             week for one degree more. Their limit is 90.

Checked here: one probe of fn_gpu changes, and nothing else.

group_vars/all/bluebanquise_supervision.yml
       ssh_check_services: sshd,slurmd,nvidia-persistenced
       # In °C, the hottest GPU of the node
-      ssh_check_gpu_nvidia: "85"
+      ssh_check_gpu_nvidia: "88"
       ssh_check_ib_errors:

Save it in git? [yes/no] yes
Saved, commit 8c1e0b2. Nothing is applied yet. What is left to run:

  git push
  ansible-playbook playbooks/management.yml -b --tags bluebanquise_supervision
```

1. **It reads the request once.** The answer is data, never a line of YAML or a command: the number of its format, what to do, the group, the probe, the arguments, those it started from, the author, the date, the reason, and who approved. An unknown field, a wrong type or more than 64 KB stops it.
2. **It checks by itself** what "What can be typed" lists, then that the real file still has the arguments the request started from.
3. **It prepares the new file in memory**, and nothing is written in the folder yet: the daemon below reads the files, not the commits. It writes the line itself, always quoted, and compares the file before and after. Only the lines of that probe may differ, with the `probes:` and the group above them when they are new. A comment above a removed probe stays: the person takes it out by hand. A comment at the end of a changed line stays.
4. **It shows the difference and waits for `yes`.** There is no option to answer in advance, and it wants a terminal. What comes from BBUI is shown above "Checked here", with every character that is not printable replaced.
5. **It saves exactly what it showed.** After the `yes` it asks BBUI one thing, whether the request is still `Waiting`, and reads nothing else in the answer. If it is not, if BBUI does not answer, or if the file has changed since it was shown, it stops, says so and saves nothing. The new file takes the place of the old one in one step, from a temporary file whose name starts with a dot, which the daemon ignores.
6. **It commits that file alone**, under the git name of the account. The message is `supervision: change ssh_check_gpu_nvidia on fn_gpu (BBUI request 42)`, then who asked, who approved, the reason, and who ran `sudo` when it is known. That last name is a hint, not a proof: every commit is the account's. It never pushes and never runs Ansible.

It stops, says why and changes nothing when:

- the file has changes that are not committed;
- the folder is on another branch, or behind the one of the server ("Run git pull, then again");
- the line is not the one the request started from ("This request is to redo, in BBUI");
- the request is not `Waiting` in BBUI;
- git does not know who commits;
- the file is a symbolic link;
- another `accept` is running.

When the line asked is already there, it says so: "Already saved, commit 8c1e0b2. What is left to run:", with the same commands.

If git does not answer, it says so and goes on: the push will tell. If the commit fails, a hook that refuses it for example, it puts the file back. If the program is killed between the two, the line stays in the file, not committed, and the next `accept` stops on it. In both cases a daemon that applies by itself may already have taken the line: the program says so when it can.

**The daemon that applies by itself.** BlueBanquise has an optional daemon that runs Ansible when the inventory changes. When it is active on this server, the program says so before the question: "The playbooks daemon runs here. Saving may apply this by itself, within a minute." It cannot see a daemon on another server.

**The command to apply** is the site's, in the role's variable, and BBUI shows the same. It has no default: a tag that the site's playbook does not have would apply nothing and still succeed. Without it, both say "Then apply the `bluebanquise_supervision` role".

### Sending

A systemd timer runs `send` **every minute** (my call). A reading costs one `git fetch` and one small request, and a minute is short beside the time a person takes to run Ansible.

- It fetches the site's branch into a copy of its own, in the home of `bluebanquise`, with the git and the SSH keys of the server. It never touches the working folder, and it reads commits, never a file being edited. With no remote, it reads the commits of the local repository.
- It never turns off the check of a host key. Behind a VIP, the site lists the keys of both servers.
- Nothing waits for an answer on a terminal, and a run is stopped after 50 s. A copy that is left locked or damaged is made again.

**What leaves for BBUI, and nothing else:**

| Sent | Example |
|---|---|
| The commit read, and the last one that changed the file, with its date | `3f2a91c`, 11 Dec 08:34 UTC |
| The path of the file in the inventory | `group_vars/all/bluebanquise_supervision.yml` |
| The names of the groups in the variable, in order | `fn_gpu` |
| For each probe: its name, its arguments, and its line without the comment at its end | `ssh_check_fs_usage`, `/ 90` |
| Where a comment stands between two probes, not its text | Shown as `# …` |
| How many files it skipped, encrypted whole | `1` |
| Or one word in place of the probes | `git`, `two_files`, `not_set`, `not_found`, `template`, `encrypted`, `not_understood` |
| The number of its format | `1` |

Never the text of a comment, `on_fail`, `ssh`, `drift_check`, another variable, another file, the address of the repository, or a message of git.

- **A variable of the vault** leaves as it is written, `{{ vault_name }}`, never with its value. An encrypted value leaves as "encrypted". BBUI shows both and changes neither.
- **A password in clear** in the arguments, when the program recognises one, does not leave, nor does its line: BBUI gets the name of the probe and the word "hidden", and that probe can no longer be changed or removed from BBUI. It knows the common forms (`password=`, `token=`, `://user:password@`), not all of them. The `://` matters: the source of a Lustre mount has a `:` and an `@` too.

### What the program reads

It looks for `bluebanquise_supervision_checks` in every file of `group_vars/` and `host_vars/`. It has no YAML parser: it reads the simple form that BlueBanquise documents, and refuses the rest. A wrong guess would change another line than the one shown.

| Case | BBUI |
|---|---|
| One file, plain values | Sends requests |
| Two files, or twice in one | Names the files. Lines to copy only |
| A group or a probe written twice | "The program does not read this form". Lines to copy only |
| The variable is a template, or an encrypted text | Lines to copy only |
| One probe is a template or is encrypted | That probe alone cannot be changed |
| Anchors, `{ }` on one line, tabs, a value over several lines other than the `>-` that BBUI writes | "The program does not read this form". Lines to copy only |
| No file sets it, and every file was read | Lines to copy, with the whole block |
| No readable file sets it, and a file is encrypted whole | Lines to copy, never the whole block: the variable may be in that file, and a second one would lose its probes |

- PyYAML accepts the variable's name at the start of a line inside another value, in quotes or in braces (tried with 6.0.3). So the program reads the file from its first line, and refuses one where such a value comes before the variable.
- It cannot look into a file encrypted whole, and many sites have one for their passwords. When a readable file sets the variable, requests stay open: they change a line that exists, and add no second variable. The panel says "1 encrypted file was not read. If it sets the same variable, this change may have no effect." `show` names the files.
- It does not see a variable set in a playbook or on the command line. The request then stays "In the inventory", and the hosts never run it.

### Two management servers

Each server has the program, its timer and **its own token**. Both send, and BBUI keeps the last reading of each (my call).

- Behind a VIP both read the same git, so they send the same commit. One can stop: after three minutes of silence it no longer counts, and nothing changes on screen.
- After a push one reads the new commit before the other. While they differ, BBUI keeps the reading it was working on, until both send the same commit again. That reading is stored beside the last one of each server. So no state moves back and forth, and a server that comes back with an old commit moves nothing.
- A server that sends `git` has read no commit: it counts as silent, not as one that differs, so a fault of git on one server stops nothing. The other words are what it found in a commit: they count as a good reading, and are compared like any other.
- When they have differed for three minutes, or have never agreed, BBUI treats the inventory as unread: "mngt1 and mngt2 do not read the same inventory (3f2a91c and b71d0e4)." It does not choose: only git knows which one is late.
- `accept` works on either server. The second one to accept the same request finds the line already there once it has pulled.

## The server

### The token

- The role makes one token per management server, 32 random bytes, in `/etc/bluebanquise/bbui-inventory.token`, which only `bluebanquise` can read.
- BBUI gets the name of each server and the SHA-256 of its token, in a file it reads again when it changes (`BBUI_INVENTORY_TOKENS_FILE`). A plain hash is enough: the token is random, not a password that someone chose. The comparison takes the same time whatever the token.
- To change it, run the role again with `bluebanquise_ui_inventory_new_token: true`. The old one stops working at once.
- It goes in `Authorization: Bearer`, never in an address, and the program follows no redirect and uses no proxy. Over plain HTTP between two servers, the network can read it: a site with two servers gives an `https` address.
- **It opens two calls and nothing else.** On any other path it is no login. A person's login, admin or not, does not open these two: it is refused before its password is checked.

| Call, under `<base>/api/v1/` | Body | Answer |
|---|---|---|
| `GET /inventory/requests/<id>` | | The request, only while it is `Waiting`. Else 409 with its state: the program does not see the closed ones |
| `PUT /inventory/probes` | What "Sending" lists | 204. 400 when anything else is in it. 409 for a format BBUI does not know |

- A wrong token gets a 401 that no browser turns into a login window. It does not count as a failed login: a badly installed program would lock out the people of its server. BBUI logs it once, until it changes.
- A tokens file that BBUI cannot read is a fault, and the banner says so: it is not a site without the program. Nor is a program that has never sent anything: "The program is installed, and has not sent the inventory yet."
- If Apache logs people in one day (the store's spec, section 4), these two paths stay out of it.
- The sender is known by its token, not by a name in the body.
- Both sides refuse a field they do not know, so the number of the format is read first. When one side alone was updated, the program and the banner say "Update bbui-inventory" or "Update BBUI", not that the inventory is silent.
- A body is 1 MiB at most, and is checked whole: types, lengths, printable text. BBUI keeps one reading per server, so sending more fills nothing.

### For the pages

Operators and admins, with the packs' login. A viewer gets 403. These calls are for BBUI's pages, not promised to scripts.

| Call | Does |
|---|---|
| `GET /inventory` | The last reading, and what stops the requests |
| `GET /inventory/age` | When each server last sent, and when each last gave a good reading. The banner goes by the second. Never a 304 |
| `GET /requests` | The requests, open or all, by page |
| `POST /requests` | Sends one, or one for each group. 409 when the inventory cannot be read, when its line is not the one shown, or when a request is already open. 403 by the setting |
| `POST /requests/<id>/approve` | An admin other than the author |
| `POST /requests/<id>/withdraw`, `/refuse` | With a reason: the author, or an admin |

- **Two tables**, in a pair of migrations: the requests, and the readings: the last one of each server, and the one BBUI works on. Requests are kept with no limit, as the journal.
- **The journal** gets an entry for each step, and an `AUDIT` line for each write of a person, with the number of the request and the length of the reason, never its text. An entry is written once for a step, even when a line leaves and comes back. The entries "in the inventory" and "applied" name the hosts, so they show in each host's Journal. The others do not (my call).
- **A reading that changes nothing** writes no journal entry, no `AUDIT` line and no new revision, or every open page would load again each minute. The time of the last reading is therefore not behind the revision's ETag: a page asks for it apart, or its age would be wrong.

## If something is compromised

| What | What it gives | What it does not give |
|---|---|---|
| **The token** | Reading the requests that wait, with their authors and reasons. Sending false lines: wrong states and wrong starting values on screen | A login to BBUI, an action on a host, a write to the inventory. A request built on false lines is refused: the program compares with the real file |
| **BBUI** | False pages. A request nobody made, under any name, "approved" by anyone. Another command on the page, or other lines to copy. The packs' logins of the people who use it, as today | The inventory, git, the vault, or a change that is not a probe. Nothing is saved without a person who reads it in the terminal |
| **An operator's login** | Asking for a bad probe, or for the removal of a good one | Accepting it |
| **The account `bluebanquise`** | The whole cluster, with or without this program | |

What no check covers:

- **A bad probe is still a probe.** It can drain every node of a group, or stop watching them. Read the difference before `yes`.
- **A page can show another command.** So the command never changes: `bbui-inventory accept`, a number, nothing more, never as root. Do not run anything else that a page of BBUI presents as the way to accept.
- **The lines to copy are not checked by anyone but the reader.**

When BBUI or the program stops, nothing is lost and nothing is applied: requests wait, and the inventory is still changed by hand as today.

## Demo and lab

- **The demo** has an inventory in the simulated world, with the requests of the mockup. The Director plays the server: accept a request, run Ansible, stop the program. It goes through the same formats, as every source.
- **The lab** runs the real program against a real git repository, with BBUI in live mode, and a second server that sends too.

## What differs from the pictures

| Picture | Here |
|---|---|
| The comments of the file in BBUI's diff | `# …`: comments do not leave the server. The terminal shows them |
| "g041 and g052 do not answer" among the hosts left | Only hosts in maintenance hold the count |
| "Asked because nothing was tried on these 64 hosts." for a removal | "Asked because this takes a probe off 64 hosts." |
| `--tags bluebanquise_supervision` as if every site had it | The site's own command, or none |
| No icon on "Probe requests" | One, as on its neighbours |
| No search in the list, the tab cut on a phone | Both said above |
| The terminal says "64 hosts. A failed probe drains them." | Left out: the program does not know the hosts. BBUI says it before the request is sent |
| Several lines for the reason | One line, as for every reason |
| No "Replaced" among the states | A final state for a request that a later one overtook |

## What this changes in other specs

- The design of "Add a probe", removed when #122 closed, said "#138 will write them", and "an admin, with #138" as who adds a probe. BBUI writes nothing, and operators ask too.
- The host page and the menus of a host: "Edit inventory", greyed since the start, goes. "Add a probe" in the Probes card and the Groups tab do its work.

They are corrected with the pull request that builds each part.

## Tests

- **The rules of `src/store/`:** each state from each pair of facts, a line that comes back, a request replaced, a reading that failed, the three settings, one request at a time. They join the contract suite, on the simulator, SQLite and PostgreSQL.
- **The program, its reader:** random files compared with PyYAML, in a container of the build only. It reads the same probes, or refuses the file. After a change, PyYAML finds one probe different and nothing else.
- **The program, accepting:** each reason to stop leaves the file and git as they were; the file changed between the difference and the `yes`; the request closed meanwhile; nothing written in the folder before `yes`; a hook that refuses; a kill between the write and the commit; hostile answers of BBUI (escape sequences, a path as a probe, unknown fields, a huge body, a redirect); root refused. On Python 3.9 and on the newest.
- **What leaves:** a file full of other variables, comments and passwords, and the exact body sent.
- **The server:** the token on every other path, a login on the two calls, a wrong token that locks nobody out, two servers that differ for a minute, then for four; a format it does not know; the age that goes on while the page gets 304s.
- **The lines:** BBUI and the program write the same ones, from one list of examples that both test suites read.
- **Lab:** from the panel to "Applied", with a commit and a push in between; a hand edit in the middle; git stopped, then back.
- **End to end:** the three settings and the three roles, the typed number for a removal, the four tabs at 390 and 360 px, axe on the tab, the panel and the drawer.
- **Screenshots** against the mockup, at 2560 and 390 px, but for the table above.

## Left to the plan

The order of the pull requests, the names of the columns, and how the Director shows its three buttons. The plan is written once #264 and #137 are done, and after I have talked with the BlueBanquise developers.
