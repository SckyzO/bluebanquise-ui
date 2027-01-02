---
icon: lucide/braces
---

# API reference

These are the calls a script can count on. [Write from a script](index.md) shows how to give the login, with examples.

| Call                         | Role     | What you send                            | Answer                                             |
| ---------------------------- | -------- | ---------------------------------------- | -------------------------------------------------- |
| `POST /notes`                | operator | `hosts`, `text`                          | 201, the note                                      |
| `PUT /claims`                | operator | `hosts`, `take_over` (`true` or `false`) | 200, the claim, or `null`                          |
| `POST /claims/release`       | operator | `hosts`                                  | 204, nothing                                       |
| `POST /hosts/<name>/logbook` | operator | `text`, and `part`, `serial`, `ticket`   | 201, the logbook entry                             |
| `GET /journal`               | operator | [Filters](#filters-of-the-journal)       | 200, a page of the journal                         |
| `GET /hosts/<name>`          | any      | nothing                                  | 200, what BBUI keeps about one node                |
| `GET /status`                | any      | nothing                                  | 200, the version of BBUI and how its own work goes |
| `POST /plans`                | operator | [The plan](#a-planned-maintenance)       | 201, the plan                                      |
| `POST /plans/<id>/cancel`    | operator | `reason`                                 | 200, the plan                                      |
| `POST /plans/<id>/end`       | operator | `reason`                                 | 200, the plan                                      |
| `POST /plans/<id>/start`     | operator | nothing                                  | 200, the plan                                      |
| `GET /board`                 | any      | `today`, a time with its zone            | 200, with the plans in `plans`                     |

- The addresses start with `/webui/bbui/api/v1`, such as `https://mgmt1.example.org/webui/bbui/api/v1/notes`.
- Each call needs a login of the packs. An `admin` can do what an `operator` can.
- A `POST` and a `PUT` need `Content-Type: application/json`, and a JSON object as their body. Only `part`, `serial` and `ticket` are optional. `POST /plans/<id>/start` takes no body, and still needs the header.
- `hosts` is a node set: `c001`, `c[001-004,010]` or `c001,mgmt1`.
- The times are in UTC.
- In the answer of `GET /status`, `engine` is the database that BBUI uses, and `schema` the version of its tables. [Watch it](../run/watch.md#version) explains `worker`.

BBUI's pages use other calls. They can change with any version, so leave them out of your scripts. In the answer of `GET /board`, only `plans` is for scripts: the rest can change too.

## What each call does

**A note** on several nodes is one note, with one `id`.

**A claim**, which the pages of BBUI call an assignment, takes the nodes that nobody holds, and with `"take_over": true` those of the others too. `hosts` in the answer is what you took. `null` means that nothing was left to take: others hold the nodes, you do already, or `hosts` was empty. `GET /hosts/<name>` says who.

Release what you take, though BBUI may do it first: on a site where it has [an account](../install/packs.md#let-bbui-end-the-claims), a claim ends once all its nodes have been in production for 2 minutes with no alert, and [Supervision has probed them again](../install/packs.md#when-a-claim-ends). Your release then gets a 409, which means that nothing is left to release. So a claim does not reserve healthy nodes. Drain them first, or put them in maintenance.

**A release** lets go of your own nodes among `hosts` and leaves the others. When none is yours, the answer is a 409.

**`GET /hosts/<name>`** gives the notes and the logbook of a node, the newest first, and its claim, which is `null` when nobody is on it:

```json
{
  "host": "c001",
  "notes": [
    {
      "id": "n-22",
      "hosts": "c[001-002]",
      "text": "Fan 3 noisy, to watch",
      "redacted": null,
      "author": "alice",
      "created_at": "2026-12-28T16:25:30.336Z"
    }
  ],
  "claim": { "user": "alice", "since": "2026-12-28T16:25:30.342Z" },
  "logbook": [
    {
      "id": "l-27",
      "text": "Fan 3 replaced",
      "redacted": null,
      "part": null,
      "serial": "SN-0042",
      "ticket": "RMA 4471",
      "author": "alice",
      "created_at": "2026-12-28T16:25:30.427Z"
    }
  ]
}
```

## A planned maintenance

[Plan a maintenance](index.md#plan-a-maintenance) has the examples, and says what each step does. You send:

| Field       | What it holds                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | `maintenance`: a drain, a maintenance, then the checks and the return. `update`: the same, under another name. `drain`: a drain, then a resume |
| `hosts`     | The nodes. For a `drain`, one of them at least must be in Slurm                                                                                |
| `reason`    | Why. The packs show it, followed by the id and the author of the plan                                                                          |
| `drain_at`  | When the drain starts, at `starts_at` or up to 24 hours before. A time that has passed means now                                               |
| `starts_at` | When the maintenance starts, at least 5 minutes from now                                                                                       |
| `ends_at`   | When the nodes come back, at most 7 days after `starts_at`                                                                                     |
| `assignee`  | The user name of the person who does the work. A viewer sees it                                                                                |

The answer has these fields, with `id`, `author`, `created_at` and `state`. A viewer gets `null` for `reason`. Four more say which nodes, each `null` when there are none:

| Field        | The nodes                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------- |
| `drained`    | Those the plan drained. It is `null` until the drain has run, and `""` when it drained none |
| `maintained` | Those it put in maintenance                                                                 |
| `failed`     | Those a step failed on. They may be back since: ask the packs                               |
| `held`       | Those to look at once the plan is over: they were not back, or a step failed on them        |

They say what the plan did, and not how the nodes are now.

A plan keeps its nodes from `drain_at` to `ends_at`: no other plan can take one of them in that time. One plan may drain at the very time another one ends. It then waits until the first has given the nodes back, and is late only from there.

`GET /board` gives every plan that is not over, and those of the last 7 days. Any `today` will do for them, such as `2026-12-28T00:00:00Z`.

### The states of a plan

| State       | Meaning                                                                                                                     | What you can do |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `scheduled` | Its maintenance has not started. The nodes may be drained already                                                           | Cancel          |
| `waiting`   | Its drain or its start was more than 15 minutes late. Nothing goes on without you                                           | Start or cancel |
| `running`   | Its maintenance has started. It stays `running` until the nodes are back                                                    | End             |
| `ended`     | Its nodes are back                                                                                                          |                 |
| `held`      | It is over, and `held` names the nodes to look at                                                                           |                 |
| `cancelled` | Somebody cancelled it, or BBUI did because its end passed before its start. If nodes could not come back, `held` names them |                 |

For a `drain`, `running` only means that `starts_at` has passed. Its nodes are out since the drain, so it is never `waiting` after that.

### What makes a step fail

When a pack refuses a node, the plan goes on with the others. The node that failed goes no further, and is in `held` at the end.

When a pack does not answer, BBUI asks again:

- **For the drain and the start,** until they are 15 minutes late. If some nodes took the step by then, the plan goes on with them and the others have failed. If none did, the plan is `waiting`.
- **For the end,** for as long as it takes. If Supervision answers for the other nodes and not for one, this one has failed after 15 minutes.

Without its account, BBUI refuses to make or to start a plan, but not to cancel or to end one. The nodes then come back once BBUI has its account again.

To come out of its maintenance, a node must pass a probe made after the end. The probe has 15 minutes to finish.

## Filters of the journal

`GET /journal` gives the newest entries first. All the filters are optional, and an entry must match each one you give:

| Filter   | What it keeps                                                                                                                                                                                        |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hosts`  | The entries on at least one of these nodes                                                                                                                                                           |
| `q`      | The entries with this text, in any case. It looks in every field that somebody typed, in the author and in the action. A node's name finds its entries                                               |
| `by`     | The entries of this user                                                                                                                                                                             |
| `chip`   | One kind: `notes`, `logbook`, `maintenances` (a maintenance started or ended, nodes taken out of production, and all that a plan does) or `actions` (the other actions, the claims and the removals) |
| `plan`   | The entries of this plan, such as `p-1`                                                                                                                                                              |
| `since`  | The entries from this time on, with its zone, such as `2026-12-24T09:30:00Z`. Send a zone with a `+` through `--data-urlencode`                                                                      |
| `limit`  | This many entries at most, 50 without it                                                                                                                                                             |
| `offset` | What follows, once this many entries are skipped                                                                                                                                                     |

BBUI ignores a filter whose name it does not know, and one with an empty value. `?host=c001`, without the `s`, gives the whole journal.

`authors` in the answer names everyone who wrote since `since`, whatever the other filters. `total` counts the entries found, on all the pages. To read them all, add `limit` to `offset` until you reach it. An entry written meanwhile moves the others down, so you may get one twice: compare the `id`.

The web server's log keeps the address, and `q` with it. Do not search for a secret.

An entry has these fields:

| Field                      | What it holds                                                                                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | Its name, such as `n-1`                                                                                                                                                                         |
| `kind`                     | `note`, `logbook`, `claim`, `plan` (what a planned maintenance did, or what somebody did to it), `action` (what somebody did through BBUI) or `removal` (a text that an admin removed)          |
| `hosts`                    | Its nodes. Empty for an action on no node                                                                                                                                                       |
| `action`                   | `take`, `take over`, `release` or `ended` for a claim, [one of these](#the-entries-of-a-plan) for a plan, the name of an action, a sentence for a removal, `null` for a note or a logbook entry |
| `text`                     | What was written, or the reason of an action or a removal. Empty for a claim that somebody took or released, and for an action with no reason. It can be [missing](#a-text-that-is-missing)     |
| `redacted`                 | Who removed the text, when and why, or `null`                                                                                                                                                   |
| `part`, `serial`, `ticket` | Those of a logbook entry, or `null`                                                                                                                                                             |
| `plan`                     | The id of the plan, for an entry of the kind `plan`. `null` for the others                                                                                                                      |
| `batches`                  | In how many batches a power action went. Absent from the other entries                                                                                                                          |
| `author`, `created_at`     | Who wrote it, and when                                                                                                                                                                          |

The `text` of a note may hold line breaks. If your script writes one line for each entry, replace them.

### The entries of a plan

| `action`            | By                  | What happened                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `created`           | a person            | The plan was made. `text` is its reason                                                                                                                                                                                                                                       |
| `drained`           | `bbui`              | The drain is done                                                                                                                                                                                                                                                             |
| `Start maintenance` | `bbui`              | The maintenance has started                                                                                                                                                                                                                                                   |
| `failed`            | `bbui`              | The drain or the start failed on every node it tried. `text` gives the reasons                                                                                                                                                                                                |
| `not started`       | `bbui`              | The plan is now `waiting`. `text` says when it was due, and why it did not start if BBUI knows: a reason that did not hold all the nodes has those it held in brackets. Or the plan runs with no maintenance: others had taken its nodes since the drain, and `text` says how |
| `start now`         | a person            | Somebody started a `waiting` plan                                                                                                                                                                                                                                             |
| `end now`           | a person            | Somebody ended it early. `text` is the reason                                                                                                                                                                                                                                 |
| `cancelled`         | a person, or `bbui` | `text` is the reason. That of BBUI is "Not started before its end"                                                                                                                                                                                                            |
| `End maintenance`   | `bbui`              | `hosts` passed their checks and are out of maintenance                                                                                                                                                                                                                        |
| `Resume`            | `bbui`              | `hosts` are back in Slurm                                                                                                                                                                                                                                                     |
| `ended`             | `bbui`              | All the nodes are back. `text` says how late the end ran, if it did                                                                                                                                                                                                           |
| `held`              | `bbui`              | The plan is over, and `hosts` are the nodes to look at. `text` says why, but for a node whose reason is in the entry of its drain or of its start                                                                                                                             |

After the reason, `text` gives the nodes that were `Already drained`, `Already in maintenance`, `Already down`, `Already back in service`, `Already resumed` or `Already rebooting`, and those that the step `Failed on`. When a text is too long, that of `not started` included, a long set of nodes is given as a count, `250 nodes`. The probes have no entry.

## A text that is missing

`text` can be `null`. A viewer never gets a text, and nobody gets one that an admin [removed](../run/remove-a-secret.md). `redacted` then says who removed it, when and why:

```json
{
  "id": "n-39",
  "hosts": "c002",
  "text": null,
  "redacted": { "by": "bob", "at": "2026-12-28T16:25:46.014Z", "reason": "A password" },
  "author": "alice",
  "created_at": "2026-12-28T16:25:45.938Z"
}
```

While the text is there, `redacted` is `null`. A viewer gets `null` for the `reason` too, and for the `part`, `serial` and `ticket` of a repair.

## What can change

In v1, these calls keep what they have. A later version of BBUI may add a field to an answer, a `kind` to the journal, or a status to those below. Your script must not fail on one that it does not know. A change that breaks one of these calls would come under `/api/v2`, with v1 kept for one more release.

## Limits

| What                               | At most                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A note                             | 1000 characters, on one line or several. A line ends with a line feed (`\n`) alone                                                                      |
| A repair                           | 1000 characters, on one line                                                                                                                            |
| `part`, `serial`, `ticket`         | 100 characters each, on one line                                                                                                                        |
| A node set                         | 30,000 nodes                                                                                                                                            |
| A node set in `/journal`           | 2048 characters                                                                                                                                         |
| `limit`                            | 200 entries                                                                                                                                             |
| The body of a request              | 1 MiB                                                                                                                                                   |
| The `reason` of a plan             | 200 characters on one line, with what BBUI adds: `[bbui]` before it, and the plan and its author after. That leaves about 170. It cannot start with `-` |
| The `reason` of a cancel or an end | 1000 characters, on one line                                                                                                                            |
| `assignee`                         | 64 characters: letters, digits, `.`, `_` and `-`. The first one is a letter or a digit                                                                  |

A text takes no tab and no other control character.

Very long names have limits too. In a node set, the names that one element such as `c[001-004]` stands for take 400,000 characters at most. When you write, BBUI first joins the elements that have the same prefix: `c[1-10],c[11-20]` counts as `c[1-20]`. In a body, an element has 16 brackets at most, and all the names together take 1,000,000 characters.

## Errors

BBUI gives the reason in `error`:

```json
{ "error": "c9999 is not in the inventory" }
```

| Status     | Meaning                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| 400        | The body, a node set, a text, a time or a filter is not valid                                                              |
| 401        | No login, or a wrong one                                                                                                   |
| 403        | The role of this account is too low                                                                                        |
| 404        | The cluster has no such node, BBUI no such plan, or the API no such address                                                |
| 405        | The address does not take this method. `Allow` in the answer says which it takes                                           |
| 409        | None of the nodes to release is yours, [or a plan cannot do that](#the-409-of-a-plan)                                      |
| 413        | The body is over 1 MiB                                                                                                     |
| 415        | `Content-Type: application/json` is missing                                                                                |
| 429        | Too many [failed logins](../run/logins.md#the-limit-of-failed-logins) from this address. Wait the seconds of `Retry-After` |
| 500        | `BBUI had an internal error`: its log says more                                                                            |
| 503        | BBUI cannot answer now, see below                                                                                          |
| 502 or 504 | The web server got no answer from BBUI, or not in time                                                                     |

A 401, `BBUI is starting` and the web server's own pages are not JSON, so look at the status before you read the body.

A node that was just added to the cluster can get a 404 at first. BBUI asks the packs for the list again, every 30 seconds at most.

### The 409 of a plan

| Message                                                                   | Meaning                                                       |
| ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `c004 is in "PDU swap" from 2026-12-29 07:00 to 12:00 UTC.`               | Another plan has this node at that time. The times are in UTC |
| `Plan p-1 is running: only a scheduled or waiting plan can be cancelled.` | End it instead                                                |
| `Plan p-1 is scheduled: only a running plan can be ended.`                | Cancel it instead                                             |
| `Plan p-1 is already ending.`                                             | Its nodes are on their way back                               |
| `Plan p-1 is scheduled: only a waiting plan can be started.`              | It starts by itself at its time                               |
| `The end of plan p-1 has passed: it cannot be started.`                   | Make another plan                                             |

### The messages of a 503

| Message                                                                 | What to do                                                                                                                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `The database did not confirm the write. Check before you try again.`   | The write may have been saved: [check first](#when-a-write-may-have-been-saved)                                                                                                             |
| `BBUI's database does not answer. Try again later.`                     | Nothing was saved. Send it again later                                                                                                                                                      |
| `BBUI cannot read the cluster's host list. Try again later.`            | Nothing was saved. Wait 30 seconds. If it goes on, check [the packs' address](../install/packs.md)                                                                                          |
| `BBUI cannot read the Slurm nodes. Try again later.`                    | Nothing was saved. For a plan of the kind `drain`, BBUI asks the Slurm pack which nodes it has. The pack does not answer, or cannot read Slurm: [the log](../run/watch.md#the-log) says why |
| `BBUI runs no plan here: its service account is not set.`               | Nothing was saved. An administrator has to give BBUI [an account on the packs](../install/packs.md#let-bbui-end-the-claims)                                                                 |
| `BBUI cannot check logins at the moment. Try again later.`              | Nothing was saved. An administrator has to [correct `users.yml`](../run/troubleshooting.md)                                                                                                 |
| `BBUI is checking too many logins at once. Try again in a few seconds.` | Nothing was saved. Wait the 5 seconds of `Retry-After`                                                                                                                                      |
| `BBUI is starting`                                                      | Nothing was saved. Wait a few seconds                                                                                                                                                       |

Only the first one has `"unconfirmed": true` beside `error`, for a script to test. A 503 with a page in HTML comes from the web server: BBUI is stopped, and nothing was saved.

### When a write may have been saved

After `"unconfirmed": true`, a 500, a 502, a 504 or no answer at all, BBUI may have saved your write. If you send a note or a repair again, it may be there twice. Read the journal first.

A plan sent again is refused with a 409 when the first one was saved, since that one has the nodes. `GET /journal?chip=maintenances` gives its id, in `plan`.

For a claim, `GET /hosts/<name>` gives who holds a node, and since when. Do not send a release just to find out: it would also drop a claim that another run of your script holds.

Each write that BBUI saves also leaves [an `AUDIT` line](../run/watch.md#the-log) in its log, without the text.
