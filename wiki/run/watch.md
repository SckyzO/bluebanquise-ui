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
        expr: sum by (route) (increase(bbui_http_requests_total{code="503"}[10m])) > 5
        annotations:
          summary: BBUI cannot check logins or reach its database
      - alert: BbuiInternalErrors
        expr: sum(increase(bbui_http_requests_total{route!="relay",code="500"}[10m])) > 0
        annotations:
          summary: BBUI has a fault, its log says which
      - alert: BbuiToolSilent
        expr: sum by (tool) (increase(bbui_relay_requests_total{code=~"502|504"}[10m])) > 5
        annotations:
          summary: 'BBUI gets no good answer from {{ $labels.tool }}'
```

The counters start again at zero with BBUI, and a counter is absent until its first request. They only move when somebody asks: with no page open, `BbuiToolSilent` stays quiet. A check that calls `/readyz` every minute also feeds `BbuiCannotServe`.

`bbui_store_revision` goes up by one each time somebody changes something: a note, a claim, a repair.

## The log

`docker logs bbui` has a line for each of these:

| Line                               | Meaning                                                       |
| ---------------------------------- | ------------------------------------------------------------- |
| `the database does not answer: …`  | The pages work, but not the notes, the claims and the journal |
| `the database answers again`       | It is over                                                    |
| `Can not read WebUI users file …`  | The accounts of this file no longer work                      |
| `Too many failed logins from …`    | This address is [refused for now](logins.md)                  |
| `a removed text may still be in …` | A [removal](remove-a-secret.md) is not finished               |
| `AUDIT …`                          | Someone changed something, or tried to                        |

An `AUDIT` line says who did what, and never holds the text of a note:

```text
AUDIT user="alice" pack="bbui" action="note.add" hosts="c001" result="ok" job="" message="n-1, 17 characters"
```

`result` is `ok`, `refused` when the role is too low or the request is not JSON, or `failed` when the database did not save it. The report of when a problem was first seen, which open pages send, has no line.

## Version

`/webui/bbui/api/v1/status` gives the version, the database's schema and its engine. It needs a login of any role:

```bash
curl -u alice https://mgmt1.example.org/webui/bbui/api/v1/status
```

```text
{"version":"0.2.0","schema":3,"engine":"sqlite"}
```
