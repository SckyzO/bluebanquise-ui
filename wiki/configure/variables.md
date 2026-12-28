# All the variables

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -e BBUI_CLUSTER_NAME=zephyr \
  -e BBUI_GRAFANA_URL=https://grafana.example.org/d/node/node \
  ghcr.io/sckyzo/bluebanquise-ui
```

The same image runs the demo and a live site, and `BBUI_MODE` chooses. A live site gets none of the demo's names and addresses. "Not read" means that the demo ignores the variable.

The `..._URL` variables of the tools are the links that people click. The `..._API` ones, and `BBUI_PACKS_URL`, are the addresses that the server calls.

| Variable                          | What it sets                                                                                                   | Demo default                     | Live default                                                                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `BBUI_MODE`                       | `demo` or `live`                                                                                               | `demo`                           | set it to `live`                                                                                         |
| `BBUI_LISTEN`                     | The address and port BBUI listens on, `<host>:<port>`                                                          | `0.0.0.0:8080`                   | `0.0.0.0:8080`                                                                                           |
| `BBUI_BASE_PATH`                  | The path BBUI is served under, such as `/webui/bbui/`, for a proxy that keeps the prefix                       | `/`                              | `/`                                                                                                      |
| `BBUI_CLUSTER_NAME`               | The cluster's name, in the sidebar and on the Overview                                                         | `atlas`                          | `Cluster`                                                                                                |
| `BBUI_GRAFANA_URL`                | The link to a Grafana dashboard. From a host's page, BBUI adds `var-host=<host>`                               | `http://mg1:3000/d/bb-node/node` | none, no link                                                                                            |
| `BBUI_EXPLORE_URL`                | The link to Grafana Explore, for the logs. Viewers do not see it                                               | `http://mg1:3000/explore`        | none, no link                                                                                            |
| `BBUI_ALERTMANAGER_URL`           | The link to Alertmanager                                                                                       | `http://mg1:9093`                | none, no link                                                                                            |
| `BBUI_PROMETHEUS_URL`             | The link to Prometheus                                                                                         | `http://mg1:9090`                | none, no link                                                                                            |
| `BBUI_THANOS_URL`                 | The link to Thanos Query                                                                                       | `http://mg1:10902`               | none, no link                                                                                            |
| `BBUI_SLURM_PARTITIONS_LAYOUT`    | [How the Slurm page shows the partitions](look.md#partitions): `auto`, `cards` or `table`                      | `auto`                           | `auto`                                                                                                   |
| `BBUI_SLURM_PARTITIONS_CARDS_MAX` | With `auto`, the most partitions shown as cards                                                                | `4`                              | `4`                                                                                                      |
| `BBUI_HOST_VERDICT_COLOR`         | [The color of a host out of production](look.md#a-host-out-of-production): `risk`, `amber` or `worst`          | `risk`                           | `risk`                                                                                                   |
| `BBUI_NODE_MAP_PRESET`            | [The node map style](look.md#node-map-style): `bluebanquise`, `colorblind`, `contrast` or `shapes`             | `bluebanquise`                   | `bluebanquise`                                                                                           |
| `BBUI_USERS_DIR`                  | The directory of `users.yml` and `users.d/`                                                                    | not read                         | `/etc/bluebanquise/webui`                                                                                |
| `BBUI_TRUSTED_PROXY`              | The addresses or ranges of your proxy, separated by commas, for [the limit of failed logins](../run/logins.md) | not read                         | the machine itself when BBUI listens on a loopback address, else none, and failed logins are not limited |
| `BBUI_ALERTMANAGER_API`           | Alertmanager, as the server reaches it                                                                         | not read                         | `http://127.0.0.1:9093`                                                                                  |
| `BBUI_PROMETHEUS_API`             | Prometheus, as the server reaches it                                                                           | not read                         | `http://127.0.0.1:9090`                                                                                  |
| `BBUI_PACKS_URL`                  | [The packs](../install/packs.md), as the server reaches them                                                   | not read                         | `http://127.0.0.1/webui`                                                                                 |
| `BBUI_LOKI_API`                   | Loki, as the server reaches it                                                                                 | not read                         | none: no Logs page, and none of the packs' actions                                                       |
| `BBUI_SLURMRESTD_API`             | [slurmrestd](../install/slurmrestd.md), as the server reaches it                                               | not read                         | none: no Slurm jobs                                                                                      |
| `BBUI_SLURMRESTD_VERSION`         | The API version in slurmrestd's paths                                                                          | not read                         | `v0.0.46`                                                                                                |
| `BBUI_SLURMRESTD_USER`            | The Slurm account BBUI reads the jobs with. Needed with `BBUI_SLURMRESTD_API`                                  | not read                         | none                                                                                                     |
| `BBUI_SLURMRESTD_TOKEN_FILE`      | The file that holds that account's token. Needed with `BBUI_SLURMRESTD_API`                                    | not read                         | none                                                                                                     |
| `BBUI_DATABASE_URL`               | [The database](../install/database.md): `sqlite:/<path>` or `postgresql://<user>@<host>/<database>`            | not read                         | `sqlite:/var/lib/bluebanquise-ui/bbui.db`                                                                |
| `BBUI_DATABASE_URL_FILE`          | A file that holds that address, for one with a password. Not with `BBUI_DATABASE_URL`                          | not read                         | none                                                                                                     |

An empty variable counts as one that is not set, but for `BBUI_LISTEN`, which BBUI refuses.

The variables from `BBUI_CLUSTER_NAME` to `BBUI_NODE_MAP_PRESET` go through the template of `config.json`. Read [the quoting traps](index.md#quoting-traps) before you give them an unusual value, and keep their `${BBUI_...}` if you mount your own template.

## Values that stop BBUI

A wrong value among those that go through the template shows [a banner in the page](index.md#when-a-value-is-wrong). A wrong value of the others stops BBUI at the start, with exit status 1 and a line that names the variable:

- `BBUI_MODE` is neither `demo` nor `live`.
- `BBUI_LISTEN` is not `<host>:<port>`, with a port from 1 to 65535. Write an IPv6 address in brackets: `[::1]:8080`.
- `BBUI_BASE_PATH` is not a plain path. Each part takes letters, digits, `.`, `_`, `~` and `-`.
- `BBUI_TRUSTED_PROXY` is not a list of IP addresses or ranges, or lacks the loopback address when BBUI listens on it.
- `BBUI_PACKS_URL` or an `..._API` address is not an http or https URL, or it has a query, a fragment or an `@`.
- `BBUI_SLURMRESTD_API` is set without its user or its token file, or the version does not look like `v0.0.46`.
- `BBUI_DATABASE_URL` and `BBUI_DATABASE_URL_FILE` are both set, the file cannot be read, or the address has neither of the two forms of the table. In a password, write `@` as `%40`, `/` as `%2F`, `?` as `%3F` and `#` as `%23`.

In the demo, BBUI checks the first three alone. For what else can stop a start, see [Troubleshooting](../run/troubleshooting.md).
