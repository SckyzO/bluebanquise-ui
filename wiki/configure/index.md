# How the configuration works

BBUI takes its settings from environment variables and, for what a variable cannot hold, from a JSON template that you mount. It reads both when it starts.

## Set a variable

```bash
docker run --rm -p 127.0.0.1:8080:8080 -e BBUI_CLUSTER_NAME=zephyr ghcr.io/sckyzo/bluebanquise-ui
```

Open <http://localhost:8080>: the sidebar says "zephyr" under "BlueBanquise". [All the variables](variables.md) lists the others. To change one, stop the container and run it again with the new value.

## Use a template

The browser reads its settings from `/config.json`, which BBUI writes from a template. Use your own to set what has no variable, such as [the names of your site](names.md) or [the custom links](look.md#custom-links).

### 1. Copy the template of the image

```bash
docker run --rm --entrypoint cat ghcr.io/sckyzo/bluebanquise-ui \
  /app/docker/config.json.template > config.json.template
```

### 2. Add your keys

This is the template of the image, laid out on several lines, with one key more, `customLinks`:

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
  "slurm": {
    "partitionsLayout": "${BBUI_SLURM_PARTITIONS_LAYOUT}",
    "partitionsCardsMax": "${BBUI_SLURM_PARTITIONS_CARDS_MAX}"
  },
  "hosts": { "verdictColor": "${BBUI_HOST_VERDICT_COLOR}" },
  "nodeMapStyle": { "preset": "${BBUI_NODE_MAP_PRESET}" },
  "customLinks": [{ "name": "Wiki", "url": "https://wiki.example.org" }]
}
```

### 3. Mount it

The path is `/etc/bluebanquise-ui/config.json.template`, where uid 1000 must be able to read it:

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/config.json.template:/etc/bluebanquise-ui/config.json.template:ro" \
  ghcr.io/sckyzo/bluebanquise-ui
```

### 4. Look at the result

Open <http://localhost:8080>. "Wiki" is in the Tools of the sidebar, and no yellow banner stands at the top of the page. <http://localhost:8080/config.json> shows the result.

On a live site that mounts the whole `/etc/bluebanquise-ui` directory, put the file there under the same name. After each change, restart the container.

Your template replaces the one of the image. A key that you leave out takes its default, and a variable works only where the template has its `${BBUI_...}`.

The examples of the next pages are whole JSON files with the keys of the page alone. Merge them into your template, and write each object once: a second `"alerts"` would replace the first.

## Quoting traps

- **In a variable, no `"`, no `\` and no line break.** The value goes into the JSON as it is, and one of these makes the whole file invalid.
- **In the template, put every `${BBUI_...}` in double quotes**, numbers too. On a live site, a variable that is not set can leave nothing in its place, and `"partitionsCardsMax": ,` is not JSON.
- **In a JSON string, write `"` as `\"` and `\` as `\\`.** The PromQL `up{job=~"node\\.exporter"}` becomes `"up{job=~\"node\\\\.exporter\"}"`.
- **BBUI replaces `${BBUI_NAME}` and `$BBUI_NAME` anywhere in the template**, inside an expression too. It leaves any other `$` alone.
- **No comment in the file.** JSON has none.

## When a value is wrong

BBUI starts all the same, and a yellow banner on every page says what is wrong:

- **The file is not JSON**: "config.json is not valid JSON: using the defaults." Nothing in your template applies.
- **A value is wrong**: it takes its default, and the rest applies. For example, "config.json has invalid values (links.grafana must be an http(s) URL): the defaults are used for them."
- **A key is unknown inside an object**: "config.json has unknown keys (kpis.cpu): they are ignored."

A misspelled key at the top level, such as `kpi` for `kpis`, gives no banner. Check in Settings that your value is there.

A template that BBUI cannot read stops it at the start, with a line such as `bbui: cannot read /etc/bluebanquise-ui/config.json.template: EACCES`.

## See the values in use

On a live site, an admin sees them in Settings, read only. In the demo, an admin can change many of them there: they are saved in that browser alone, over the deployed ones, until "Back to the deployed config".

In both, **Download config.json** gives a file that you can mount as the template. It holds plain values, so the `BBUI_*` variables no longer apply to them. Put back the `${BBUI_...}` of those you want to keep as variables.

## A template at the old path

BBUI still reads `/etc/nginx/templates/config.json.template` when there is no file at the path above, and says so in its log. It will stop reading it, so move the file.
