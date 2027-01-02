---
icon: lucide/square-terminal
---

# Write from a script

A script can leave a note, take nodes, write down a repair, [plan a maintenance](#plan-a-maintenance) and read the journal. This page has an example of each with curl. The [API reference](api.md) has the limits and the errors.

## Give the script a login

1. Create [an account](../run/logins.md#add-an-account-or-change-a-password) for the script, with the `operator` role. What the script writes carries the name of this account, so use one per script. The examples use `alice`.

2. Make a file that only the user who runs the script can read, one for each account. This command empties a file that is already there:

    ```bash
    install -m 600 /dev/null ~/.bbui-netrc
    ```

3. Write the login in it, in your editor. `machine` takes the name of the server, without `https://` or a port:

    ```text
    machine mgmt1.example.org
    login alice
    password the-password
    ```

    A password with a space, or that starts with `"`, goes between double quotes, with `\` before each `"` and `\`. This needs curl 7.84 or later.

4. Check that BBUI accepts it:

    ```bash
    api=https://mgmt1.example.org/webui/bbui/api/v1
    curl --netrc-file ~/.bbui-netrc $api/status
    ```

    ```text
    {"version":"0.4.0","schema":5,"engine":"sqlite","worker":null}
    ```

Do not write `-u alice:password` in a script or a command: the list of processes can show it to everyone on the machine, and your shell keeps it in its history. Keep `https://` too, since the login goes with each request.

The examples below use `$api`, and this header, which every write needs:

```bash
json='Content-Type: application/json'
```

## Leave a note

On one node or several:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" \
  -d '{"hosts": "c[001-002]", "text": "Fan 3 noisy, to watch"}' $api/notes
```

```text
{"id":"n-22","hosts":"c[001-002]","text":"Fan 3 noisy, to watch","redacted":null,"author":"alice","created_at":"2026-12-28T16:25:30.336Z"}
```

To send a text that comes from a variable or a command, let jq write the JSON. It takes care of the quotes and the line breaks:

```bash
jq -n --arg text "$(uptime)" '{hosts: "c001", text: $text}' |
  curl --netrc-file ~/.bbui-netrc -H "$json" -d @- $api/notes
```

## Take nodes, then release them

A claim tells the others that you are on the nodes. The pages of BBUI call it an assignment, and "Assign to me" makes one:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -X PUT \
  -d '{"hosts": "c[001-002]", "take_over": false}' $api/claims
```

```text
{"id":"c-6","hosts":"c[001-002]","user":"alice","since":"2026-12-28T16:25:30.342Z"}
```

Read `hosts` in the answer: it is what you took. BBUI leaves out the nodes that somebody holds already, you included, with no error. When none is left to take, the answer is `null`. With `"take_over": true`, you also take the nodes of the others.

Release the `hosts` of the answer, not those you asked for. Otherwise you also let go of the nodes that your account held before.

A claim stays until you release it, somebody takes it over, or BBUI ends it because [the nodes are back in production](../install/packs.md#when-a-claim-ends). Nodes with nothing wrong count as back at the first Supervision pass that comes 2 minutes or more after the claim. The release answers nothing, with the status 204:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -d '{"hosts": "c[001-002]"}' $api/claims/release
```

## Write down a repair

It goes in the logbook of one node. `part`, `serial` and `ticket` are optional:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" \
  -d '{"text": "Fan 3 replaced", "serial": "SN-0042", "ticket": "RMA 4471"}' \
  $api/hosts/c001/logbook
```

```text
{"id":"l-27","text":"Fan 3 replaced","redacted":null,"part":null,"serial":"SN-0042","ticket":"RMA 4471","author":"alice","created_at":"2026-12-28T16:25:30.427Z"}
```

## Read the journal

It has all of these, the newest first:

```bash
curl --netrc-file ~/.bbui-netrc -G --data-urlencode 'hosts=c[001-002]' -d limit=1 $api/journal
```

```text
{"entries":[{"id":"l-27","kind":"logbook","hosts":"c001","action":null,"text":"Fan 3 replaced","redacted":null,"part":null,"serial":"SN-0042","ticket":"RMA 4471","plan":null,"author":"alice","created_at":"2026-12-28T16:25:30.427Z"}],"total":4,"authors":["alice"]}
```

Pass a node set with `--data-urlencode`, as here: curl gives brackets in an address a meaning of its own. The [other filters](api.md#filters-of-the-journal) are in the reference.

## Plan a maintenance

At the times you give, BBUI drains nodes, puts them in maintenance, then checks them and brings them back. You can also plan it [in Operations](../use/index.md#planned-maintenances).

BBUI does this with [its own account on the packs](../install/packs.md#let-bbui-end-the-claims). Check first that `worker` is not `null` in the answer of `$api/status`, and that its `fault` is `null`.

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -d '{
  "kind": "maintenance",
  "hosts": "c[001-004]",
  "reason": "PDU swap",
  "drain_at": "2026-12-29T07:00:00Z",
  "starts_at": "2026-12-29T08:00:00Z",
  "ends_at": "2026-12-29T12:00:00Z",
  "assignee": "bob"
}' $api/plans
```

```text
{"id":"p-1","kind":"maintenance","hosts":"c[001-004]","reason":"PDU swap","drain_at":"2026-12-29T07:00:00.000Z","starts_at":"2026-12-29T08:00:00.000Z","ends_at":"2026-12-29T12:00:00.000Z","assignee":"bob","author":"alice","created_at":"2026-12-28T16:25:30.512Z","state":"scheduled","held":null,"drained":null,"maintained":null,"failed":null}
```

Keep the `id`: the other calls need it. `assignee` is the user name of the person who does the work. Give each time with its zone: `Z` for UTC, or `2026-12-29T09:00:00+01:00`.

### What the plan does

1. **At `drain_at`,** it drains the nodes in Slurm, with the reason `PDU swap (plan p-1, alice)`. The jobs that run go on, and no new one starts.
2. **At `starts_at`,** it puts the nodes in maintenance in Supervision, with the same reason. It does not wait for the last jobs, so leave them enough time after the drain. The nodes are now yours to work on: BBUI does nothing on them until the end.
3. **At `ends_at`,** it probes each node. When the checks pass and no error is left to acknowledge, it ends the maintenance of the node, then resumes it in Slurm. The other nodes [stay out](#when-nodes-stay-out).

A node that is not in Slurm is put in maintenance, without a drain. A node that was already drained or in maintenance is left as it is, and the plan does not bring it back.

What the plan does with a node that is `down` in Slurm depends on the reason that Slurm shows:

- **`Not responding`, or no reason:** the node only stopped answering. The plan drains it like the others.
- **Any other reason:** the plan leaves the node and its reason alone: no drain, no maintenance, no resume at the end. The journal says `Already down`. BBUI cannot see who wrote the reason, so this includes those of Slurm itself, such as `Node unexpectedly rebooted`.

With `"kind": "drain"`, the plan drains the nodes, then resumes them at the end. It puts nothing in maintenance, and probes nothing.

### Follow it

Each step leaves an entry in the journal, by `bbui`:

```bash
curl --netrc-file ~/.bbui-netrc "$api/journal?plan=p-1" |
  jq -r '.entries[] | "\(.created_at) \(.action), \(.hosts): \(.text)"'
```

```text
2026-12-29T12:00:20.000Z ended, c[001-004]: PDU swap (plan p-1, alice)
2026-12-29T12:00:20.000Z Resume, c[001-004]: PDU swap (plan p-1, alice)
2026-12-29T12:00:10.000Z End maintenance, c[001-004]: PDU swap (plan p-1, alice)
2026-12-29T08:00:00.000Z Start maintenance, c[001-004]: PDU swap (plan p-1, alice)
2026-12-29T07:00:10.000Z drained, c[001-004]: PDU swap (plan p-1, alice)
2026-12-28T16:25:30.512Z created, c[001-004]: PDU swap
```

The text also names the nodes that the step left as they were, and those it failed on, with the reason. A drain or a start that failed on every node it tried reads `failed`. The Journal tab of Operations has the same entries.

For the [state](api.md#the-states-of-a-plan) of every plan, ask for the board. It has the plans to come, those that run, and those of the last 7 days:

```bash
curl --netrc-file ~/.bbui-netrc "$api/board?today=$(date -u +%FT00:00:00Z)" | jq '.plans[]'
```

### Cancel it, or end it early

Before the maintenance starts, cancel the plan:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -d '{"reason": "Vendor late"}' $api/plans/p-1/cancel
```

If the nodes are drained already, BBUI resumes them.

Once it runs, end it instead. BBUI then does at once what it does at `ends_at`, the checks included:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -d '{"reason": "Done early"}' $api/plans/p-1/end
```

Both answer with the plan, before its nodes are back. The journal says when they are.

### When it did not start

When BBUI was down, or a pack did not answer, the drain and the start can still run up to 15 minutes late. After that, BBUI starts nothing by itself. The plan becomes `waiting`, and the journal says why:

```text
2026-12-29T07:50:10.000Z not started, c[001-004]: Not started: due at 2026-12-29 07:00 UTC, BBUI was down from 2026-12-29 06:35 to 2026-12-29 07:50 UTC
```

You choose. Cancel it, or start it now:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -X POST $api/plans/p-1/start
```

BBUI does the steps that are late, and `ends_at` does not move. If the drain is one of them, the maintenance starts right after it, though jobs may still run on the nodes.

If you do nothing, BBUI cancels the plan at `ends_at`, and resumes the nodes it had drained. [Troubleshooting](../run/troubleshooting.md#a-planned-maintenance-did-not-start) goes through the reasons.

The end has no such limit: it runs as soon as BBUI and the packs are there, and its entry says how late it began.

### When nodes stay out

A plan that could not bring back all its nodes ends as `held`, and `held` names them:

```text
{"id":"p-1","kind":"maintenance","hosts":"c[001-004]",…,"state":"held","held":"c003",…}
```

The plan is over, and does nothing more on these nodes. A node that Slurm refused after the work is one of them: for example, it had less memory or fewer CPUs than `slurm.conf` says. Slurm shows it as `inval`, then keeps it drained once this is corrected. Bring each one back by hand:

1. Open its page in BBUI: it says what is wrong, and which steps are left.
2. Correct the fault.
3. On the page of Supervision, acknowledge the error if there is one, probe the node again, then end its maintenance.
4. On the page of the Slurm pack, resume the node.

A node on which a step failed is in `held` too, even if it is back since. The journal gives the reason, in the entry of that step or in the last one.

### If you change a node during the plan

The plan brings back only what is still as it left it:

- **You resume a node between the drain and the start.** It is yours: the plan does not put it in maintenance, and does nothing on it at the end. The journal says that it was already back in service, or already resumed while it does not answer yet. If you want it in after all, cancel the plan and make another one.
- **You drain a node again, set it `down`, or put it in a maintenance of your own.** It is yours: the plan does not resume it.
- **You restart it with `scontrol reboot` and a `reason=` of your own.** This replaces the reason of the drain, so the node is yours too. Before the start, the plan then puts it in no maintenance. After it, the plan ends its maintenance if the checks pass, and leaves it drained. Without a `reason=`, the node stays in the plan. With `ASAP` or `nextstate=RESUME`, Slurm ends the drain itself after the restart: the node is then back in service.
- **You end its maintenance by hand, and nothing else.** At the end, the plan resumes it in Slurm with no new check. To keep it out, drain it with a reason of your own.

## A whole script

curl exits with 0 even when BBUI refuses. `--fail-with-body` (curl 7.76 or later) makes it exit with 22 and still print the reason. This script is for one node under repair. It takes the node, and releases it even when the work fails:

```bash
#!/usr/bin/env bash
set -euo pipefail

api=https://mgmt1.example.org/webui/bbui/api/v1
node=c001

bbui() {
  curl -sS --fail-with-body --max-time 60 --netrc-file ~/.bbui-netrc \
    -H 'Content-Type: application/json' "$@"
}

release() {
  bbui -d "{\"hosts\": \"$node\"}" $api/claims/release >&2 ||
    printf '\n%s\n' "The release of $node failed: see $api/hosts/$node" >&2
}

claim=$(bbui -X PUT -d "{\"hosts\": \"$node\", \"take_over\": false}" $api/claims) || {
  echo "$claim" >&2
  echo "Unless BBUI refused, $node may be taken: see $api/hosts/$node" >&2
  exit 1
}
if [ "$claim" = null ]; then
  echo "$node is already taken" >&2
  exit 1
fi
trap release EXIT

# Your work on the node goes here.

bbui -d '{"text": "Fan 3 replaced"}' $api/hosts/$node/logbook
```

The exit status is that of the work, even when the release fails. If BBUI refuses the release with a 409, you have nothing left to release: somebody took the node over, or BBUI ended the claim because the node was back in production. On a node with nothing wrong, that can happen before your work is over. Drain it first, or put it in maintenance.

The claim can stay behind when:

- BBUI does not answer the claim or the release, or refuses the release for another reason than a 409;
- the script is stopped while it takes the node;
- a `kill -9` or a power cut leaves no time for the release.

The next run then says that the node is already taken. `GET /hosts/c001` gives who holds it and since when: if it is your script and no run of it is at work, release the node.

`kill` on the script releases the node, but the command that was running goes on. Stop that command too.

The logbook entry can also be saved with its answer lost, and the script then fails. Before you run it again, see [when a write may have been saved](api.md#when-a-write-may-have-been-saved).
