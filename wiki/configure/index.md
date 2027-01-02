---
icon: lucide/settings
---

# How the configuration works

BBUI takes its settings from environment variables and, for what a variable cannot hold, from a JSON template that you mount. It reads both when it starts.

## Set a variable

```bash
docker run --rm -p 127.0.0.1:8080:8080 -e BBUI_CLUSTER_NAME=zephyr ghcr.io/sckyzo/bluebanquise-ui
```

Open <http://localhost:8080>: the sidebar says "zephyr" under "BlueBanquise UI". [All the variables](variables.md) lists the others. To change one, stop the container and run it again with the new value. On a live site, change it in your `docker run` command, remove the container with `docker stop bbui && docker rm bbui`, and give the command again.

## Use a template

The browser reads its settings from `/config.json`, which BBUI writes from a template. Use your own to set what has no variable, such as [the names of your site](names.md) or [the custom links](look.md#custom-links).

1.  Copy the template of the image. On a live site, take it from the version you run, with its tag at the end of the name, such as `bluebanquise-ui:v0.4.0`:

    ```bash
    docker run --rm --entrypoint cat ghcr.io/sckyzo/bluebanquise-ui \
      /app/docker/config.json.template > config.json.template
    ```

2.  Add your keys. This is the template of the image, laid out on several lines, with one key more, `customLinks`:

    ```json
    {
      "clusterName": "${BBUI_CLUSTER_NAME}",
      "links": {
        "grafana": "${BBUI_GRAFANA_URL}",
        "explore": "${BBUI_EXPLORE_URL}",
        "alertmanager": "${BBUI_ALERTMANAGER_URL}",
        "prometheus": "${BBUI_PROMETHEUS_URL}",
        "thanos": "${BBUI_THANOS_URL}"
      },
      "wikiUrl": "${BBUI_WIKI_URL}",
      "slurm": {
        "partitionsLayout": "${BBUI_SLURM_PARTITIONS_LAYOUT}",
        "partitionsCardsMax": "${BBUI_SLURM_PARTITIONS_CARDS_MAX}"
      },
      "hosts": { "verdictColor": "${BBUI_HOST_VERDICT_COLOR}" },
      "nodeMapStyle": { "preset": "${BBUI_NODE_MAP_PRESET}" },
      "customLinks": [{ "name": "Wiki", "url": "https://wiki.example.org" }]
    }
    ```

3.  Mount it at `/etc/bluebanquise-ui/config.json.template`, where uid 1000 must be able to read it:

    ```bash
    docker run --rm -p 127.0.0.1:8080:8080 \
      -v "$PWD/config.json.template:/etc/bluebanquise-ui/config.json.template:ro" \
      ghcr.io/sckyzo/bluebanquise-ui
    ```

4.  Open <http://localhost:8080>. "Wiki" is in the Tools of the sidebar, and no yellow banner stands at the top of the page. <http://localhost:8080/config.json> shows the result.

On a live site that mounts the whole `/etc/bluebanquise-ui` directory, put the file there under the same name. After each change, restart the container.

Your template replaces the one of the image. A key that you leave out takes its default, and [the variables of the template](variables.md) have an effect only where it has their `${BBUI_...}`.

The examples of the next pages are whole JSON files with the keys of the page alone. Merge them into your template, and write each object once: a second `"alerts"` would replace the first.

## Quoting traps

- **In a variable, no `"`, no `\` and no line break.** The value goes into the JSON as it is, and one of these makes the whole file invalid.
- **In the template, put every `${BBUI_...}` in double quotes**, numbers too. On a live site, a variable that is not set can leave nothing in its place, and `"partitionsCardsMax": ,` is not JSON.
- **In a JSON string, write `"` as `\"` and `\` as `\\`.** The PromQL `up{job=~"node\\.exporter"}` becomes `"up{job=~\"node\\\\.exporter\"}"`.
- **BBUI replaces `${BBUI_NAME}` and `$BBUI_NAME` anywhere in the template**, inside an expression too. It leaves any other `$` alone, and a `BBUI_` name that it does not know, so a typo shows as you wrote it in `/config.json`.
- **No comment in the file.** JSON has none.

## When a value is wrong

BBUI starts all the same, and a yellow banner on every page says what is wrong:

- **The file is not JSON**: "config.json is not valid JSON: using the defaults." Nothing in your template applies.
- **A value is wrong**: it takes its default, and the rest applies. For example, "config.json has invalid values (links.grafana must be an http(s) URL): the defaults are used for them."
- **A key is unknown inside an object**: "config.json has unknown keys (kpis.cpu): they are ignored."

If BBUI has [an account on the packs](../install/packs.md#let-bbui-end-the-claims), its log also names the wrong values of `hosts` and `alerts` when it starts, since they decide [what ends an assignment](names.md#what-ends-a-claim). It does not name an unknown key, nor `hosts.verdictColor`, which ends no assignment:

```text
config.json: alerts.ignore must be Prometheus matchers, such as alertname="Watchdog"
```

Two mistakes give no banner: a misspelled key at the top level, such as `kpi` for `kpis`, and one inside [the look of a state](look.md#node-map-style), such as `colour` for `intent`. After a change, check in Settings that your value is there.

A template that BBUI cannot read stops it at the start, with a line such as `bbui: cannot read /etc/bluebanquise-ui/config.json.template: EACCES`.

## See the values in use

[Settings](settings.md) shows them, for an admin only. In both modes, **Download config.json** there gives every value in use, in the shape of a template.

- **On a live site**, Settings is read only. In gray, the values that your site leaves as BBUI came.
- **In the demo**, you start as an operator: choose "Admin" in the user menu, at the top right. With [its login page](../use/demo.md#open-it-on-a-login-page), log in as `mlefevre`. You can then change most values, in your browser alone, until "Back to the deployed config". [The names of your site](names.md) have no field there: read them in the downloaded file.

The file is named `config.json`. To use it, mount it at the path of the template, `/etc/bluebanquise-ui/config.json.template`. Two things to do first:

- It holds plain values, so the variables no longer apply to them. Put back the `${BBUI_...}` of those you want to keep as variables.
- A file that comes from the demo holds the demo's cluster name, its links to `http://mg1:...` and its `logs.datasource`, `loki`. Replace them before you mount it on a live site.

## A template at the old path

BBUI still reads `/etc/nginx/templates/config.json.template` when there is no file at the path above, and says so in its log. It will stop reading it, so move the file.
