---
icon: lucide/activity
---

# Watch it

Ask BBUI whether it is ready, on the machine it runs on:

```bash
curl http://127.0.0.1:8099/readyz
```

```text
ok
```

Three paths need no login. They are on BBUI's own port (`8099` here, from `BBUI_LISTEN`), and not under `/webui/bbui/`: through the proxy, you do not get them.

| Path       | What it says                                                                        |
| ---------- | ----------------------------------------------------------------------------------- |
| `/readyz`  | 200 while people can log in and the database answers, 503 with the reason otherwise |
| `/healthz` | 200 as long as the process answers. The container's own health check uses it        |
| `/metrics` | Counters for Prometheus                                                             |

Watch `/readyz`. A container stays `healthy` when its database is down, since `/healthz` does not look at it. The reason is one of:

- `users.yml cannot be read`
- `the database does not answer`
- `BBUI is starting`, for the time it takes to open the database

In a script, `curl --fail` exits with an error on a 503.

## Alerts in Prometheus

Add BBUI to `prometheus.yml`. This works for a Prometheus that runs on the same machine:

```yaml
scrape_configs:
  - job_name: bbui
    static_configs:
      - targets: ['127.0.0.1:8099']
```

Then these rules, in a file that `rule_files` names:

```yaml
groups:
  - name: bbui
    rules:
      - alert: BbuiDown
        expr: up{job="bbui"} == 0
        for: 2m
        annotations:
          summary: BBUI does not answer
      - alert: BbuiCannotServe
        expr: sum by (route) (increase(bbui_http_requests_total{route!="relay",code="503"}[10m])) > 5
        annotations:
          summary: BBUI cannot check logins, reach its database or read the host list
      - alert: BbuiInternalErrors
        expr: |
          sum(
            increase(bbui_http_requests_total{route!="relay",code="500"}[10m]) > 0
            or
            bbui_http_requests_total{route!="relay",code="500"}
              unless bbui_http_requests_total{route!="relay",code="500"} offset 10m
          )
        annotations:
          summary: BBUI has a fault, its log says which
      - alert: BbuiToolSilent
        expr: sum by (tool) (increase(bbui_relay_requests_total{code=~"5.."}[10m])) > 5
        annotations:
          summary: 'BBUI gets no good answer from {{ $labels.tool }}'
      - alert: BbuiWorkerStopped
        expr: |
          time() - max(bbui_worker_last_tick_timestamp_seconds) > 180
          or
          max(bbui_worker_leader) == 0
        for: 2m
        annotations:
          summary: BBUI no longer ends the assignments nor runs the planned maintenances
      - alert: BbuiWorkerReadsFail
        expr: sum by (pack) (increase(bbui_pack_read_errors_total[10m])) > 5
        annotations:
          summary: 'BBUI cannot read {{ $labels.pack }} with its own account'
```

A counter is absent until its first request, so `BbuiInternalErrors` also looks for one that was not there 10 minutes ago. After a gap in Prometheus's own data, it can fire for an old fault.

The counters start again at zero with BBUI. They only move when somebody asks: with no page open, `BbuiToolSilent` stays quiet. A check that calls `/readyz` every minute also feeds `BbuiCannotServe`.

| Metric                      | What it says                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bbui_http_requests_total`  | The answers of BBUI, by `route` and by `code`, the HTTP status                                                                                                                 |
| `bbui_relay_requests_total` | The answers to what the pages ask Alertmanager, Prometheus, Loki and slurmrestd through BBUI, by `tool` and by `code`. Absent until a page asks                                |
| `bbui_store_revision`       | A number that goes up with each change in the database: a note, an assignment, a logbook entry, and also what open pages record by themselves. It can move with nobody writing |

`route` is one of these:

- `page` and `asset`: the pages, and the files they load.
- `config`: `config.json`.
- `api`: BBUI's own API, which the pages and [your scripts](../scripts/index.md) use.
- `relay`: the questions to the four tools.
- `healthz`, `readyz` and `metrics`: the three paths above.
- `other`: the rest. Most are pages asked for without a good login (401), or while BBUI cannot check logins (503).

The last two rules are for a site where BBUI has [an account on the packs](../install/packs.md#let-bbui-end-the-claims). These metrics are absent without it:

| Metric                                    | What it says                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `bbui_worker_leader`                      | 1 on the server that ends the assignments and runs the planned maintenances. With several BBUI on one database, the others have 0 |
| `bbui_worker_last_tick_timestamp_seconds` | When it last went over them. It does so every 10 seconds, later when a pack is slow or a plan has many nodes                      |
| `bbui_pack_read_errors_total`             | The reads that gave nothing, by `pack`: `cluster`, `supervision`, `slurm`, `alertmanager` or `prometheus`                         |

No metric says that a plan did not start. Ask the journal, with [the login of a script](../scripts/index.md#give-the-script-a-login):

```bash
curl --netrc-file ~/.bbui-netrc -G --data-urlencode 'q=not started' $api/journal
```

## The log

`docker logs bbui` has a line for each of these:

| Line                                                 | Meaning                                                                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `the database does not answer: …`                    | The pages work, but not the notes, the assignments and the journal                                                                                                                                                                               |
| `lost a connection to the PostgreSQL database on …`  | PostgreSQL, or the network, closed a connection that BBUI did not use. BBUI opens another: alone, this line asks for nothing                                                                                                                     |
| `the database answers again`                         | It is over                                                                                                                                                                                                                                       |
| `Can not read WebUI users file …`                    | The accounts of this file no longer work                                                                                                                                                                                                         |
| `Too many failed logins from …`                      | This address is [refused for now](logins.md)                                                                                                                                                                                                     |
| `a removed text may still be in …`                   | A [removal](remove-a-secret.md) is not finished                                                                                                                                                                                                  |
| `the worker cannot use the account of the packs: …`  | [Assignments do not end](troubleshooting.md#claims-do-not-end-by-themselves), or [plans do not start](troubleshooting.md#a-planned-maintenance-did-not-start)                                                                                    |
| `the worker can use the account of the packs again`  | It is over                                                                                                                                                                                                                                       |
| `the worker cannot read …`                           | A pack, its Slurm, the host list, Alertmanager or Prometheus does not answer. No assignment ends until it does, and new failures get [no age of their own](../install/packs.md#when-failures-began). A plan waits for Slurm and Supervision only |
| `the worker takes … as not installed: …`             | This pack has never answered, and gives 404s. BBUI judges the nodes [without it](../install/packs.md#when-a-claim-ends)                                                                                                                          |
| `the worker cannot keep when failures began: …`      | A list of Supervision or Slurm does not answer. New failures get [no age of their own](../install/packs.md#when-failures-began) until it does                                                                                                    |
| `the worker keeps when failures began again`         | It is over                                                                                                                                                                                                                                       |
| `the worker reads … again`                           | It is over                                                                                                                                                                                                                                       |
| `the … of plan … has waited for … for 15 minutes: …` | A pack does not answer for a [planned maintenance](troubleshooting.md#a-planned-maintenance-does-not-end). `drain`, `start` or `return` says for which step                                                                                      |
| `the worker failed: …`                               | A fault in BBUI, in the work that it does by itself, such as ending the assignments. It tries again, and logs the same fault once                                                                                                                |
| `the worker failed on plan …: …`                     | A fault in BBUI on this plan. BBUI tries again, and the other plans go on                                                                                                                                                                        |
| `GET … failed: …`, or another method                 | A fault in BBUI on this request: the page got an error 500. `BbuiInternalErrors` above is for these                                                                                                                                              |
| `cannot read the Slurm nodes: …`                     | Somebody could not make a plan of the kind `drain`. The end of the line says why                                                                                                                                                                 |
| `AUDIT …`                                            | Someone changed something, or was refused                                                                                                                                                                                                        |

An `AUDIT` line says who did what, and never holds the text of a note:

```text
AUDIT user="alice" pack="bbui" action="note.add" hosts="c001" result="ok" job="" message="n-1, 17 characters"
```

What BBUI does by itself has `user="bbui"`, and these actions:

| `action`                                             | What BBUI did                                                                                                        |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `claim.end`                                          | It ended an assignment                                                                                               |
| `plan.drain`, `plan.maintenance`                     | The drain or the start of a plan is over. A plan of the kind `drain` has both, though it puts nothing in maintenance |
| `plan.probe`, `plan.maintenance.stop`, `plan.resume` | A step of the return is over: the checks, the end of the maintenance, the resume                                     |
| `plan.finish`                                        | The plan is over, with no step left to close                                                                         |
| `plan.wait`                                          | The plan did not start in time, and [waits for someone](troubleshooting.md#a-planned-maintenance-did-not-start)      |
| `plan.expire`                                        | The end of the plan passed before its start, so BBUI cancelled it                                                    |

What a person does to a plan is `plan.add`, `plan.cancel`, `plan.end` or `plan.start`.

```text
AUDIT user="bbui" pack="bbui" action="plan.resume" hosts="c[001-004]" result="ok" job="" message="p-1, held, 1 held"
```

`hosts` has all the nodes of the plan. The message gives its id, then how many nodes the step failed on. For the last step, it says instead how the plan ended, and how many nodes it left out. The journal names them. `result="ok"` says that BBUI saved the step, not that each node took it.

`result` is `ok`, `refused` when the role is too low or the request is not JSON, or `failed` when the database did not save it, or did not confirm that it had. A write refused for its content, such as an unknown node, has no line. Nor has what open pages record by themselves.

## Version

`/webui/bbui/api/v1/status` gives the version, the database's schema, its engine, and how the work that BBUI does by itself goes. It needs a login of any role:

```bash
curl -u alice https://mgmt1.example.org/webui/bbui/api/v1/status
```

```text
{"version":"0.4.0","schema":5,"engine":"sqlite","worker":{"running":true,"leader":true,"last_tick":"2026-12-29T20:15:30.412Z","gaps_7d":0,"fault":null,"fault_since":null}}
```

`worker` is `null` when BBUI has [no account on the packs](../install/packs.md#let-bbui-end-the-claims). Else it has:

- `running`: whether a BBUI ends the assignments and runs the plans now, this server or another. It is `null` when the database does not answer.
- `leader`: whether it is this server. When several BBUI share a database, one of them does. If it stops without a word, another takes over after a minute. Their machines must have the same time.
- `last_tick`: when it last went over them, `null` before the first time.
- `gaps_7d`: how many times in the last 7 days no server did it for more than 30 seconds, such as during an upgrade. It is `null` when the database does not answer.
- `fault`: why the account cannot be used, else `null`. Only the server that does the work knows it: the others say `null`.
- `fault_since`: since when, else `null`. It starts again when BBUI restarts.

While `running` is `false` or there is a `fault`, the Planned tab of Operations says that BBUI does not run the plans, and why.
