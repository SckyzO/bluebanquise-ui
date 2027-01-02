---
icon: lucide/palette
---

# Look and links

The preset of the node map, the partitions and the color of a host out of production each have [a variable](variables.md). The rest goes in [your template](index.md#use-a-template), as here:

```json
{
  "nodeMapStyle": {
    "preset": "${BBUI_NODE_MAP_PRESET}",
    "states": {
      "slurm": { "drain": { "intent": "orange", "shape": "circle" } }
    }
  },
  "customLinks": [
    { "name": "Wiki", "url": "https://wiki.example.org/cluster", "icon": "book-open" },
    { "name": "Tickets", "url": "https://tickets.example.org", "operatorsOnly": true }
  ]
}
```

## Node map style

The style gives each state its color, fill and shape on the maps, in their legends, on the partition bars and on the host badges. Choose a preset with `BBUI_NODE_MAP_PRESET`, which the example above keeps:

- `bluebanquise`: the default.
- `colorblind`: blue and orange in place of green and red. Occupancy has one color, and the fill tells it.
- `contrast`: gray for what is fine, color for what needs a look.
- `shapes`: everything in gray. The fill and the shape carry the state.

The tiles of the Overview follow the preset too, in the colors of their charts. The four that have a state also take its fill and a shape: see [the tiles in the other styles](../use/index.md#the-tiles-in-the-other-styles). They do not follow the single states below: a tile sums up several of them.

The stages of Operations, the dot before the age of an issue and the mark of an error under maintenance follow the preset in the same way.

To change single states, write them under `nodeMapStyle.states`, by layer and then by state:

| Layer                      | States                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| `federated`, `supervision` | `ok`, `error`, `maintenance`, `unknown`                                |
| `power`                    | `on`, `off`, `bmc`, `unknown`                                          |
| `slurm`                    | `idle`, `mix`, `alloc`, `resuming`, `drain`, `down`, `unknown`, `none` |
| `alerts`                   | `critical`, `warning`, `none`                                          |

A state takes one or more of these keys. The preset gives those you leave out.

- `intent`: `success`, `warning`, `danger`, `info`, `neutral`, `teal`, `violet`, `orange`, `pink` or `indigo`.
- `fill`: `solid`, `hatched`, `half`, `hollow` or `dashed`.
- `shape`: `square`, `diamond` or `circle`.

Give two states of a layer different looks. If they are the same, the map draws them as written, and a banner names them: "nodeMapStyle draws Mixed and Allocated the same."

Everyone can also pick a style of their own in Profile, Node map, and keep it with "Save changes". It stays in their browser, and your changes to the site's style no longer reach them until they go back to "Site style".

## The map of the cluster

`maps` says how the map of the cluster starts, by the number of hosts of the inventory. There is no variable for it: write it in your template.

```json
{
  "maps": { "layout": "auto", "hostsMax": 60, "marksMax": 1000 }
}
```

| Key        | Default | Values                                              | What it sets                                                               |
| ---------- | ------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `layout`   | `auto`  | `auto`, `hosts`, `marks`, `racks`, `bars` or `dots` | How the map starts. With `auto`, the size decides                          |
| `hostsMax` | 60      | 0 to 200                                            | The most hosts shown as a tile each. With 0, `auto` never starts with them |
| `marksMax` | 1000    | 100 to 20000                                        | The most hosts shown as a mark each. Above it, by rack                     |

With `auto`, the map has a tile per host up to `hostsMax`, a mark per host up to `marksMax`, and a tile per rack above. Above `marksMax`, the watch list in the menu counts the hosts by state instead of naming them, and the Overview also reads the cluster by rack: "What needs someone" puts the whole racks first in each stage, and the figures at the top are three to a row on a window that is wider than a phone and too narrow for one row.

In the demo, an admin can try other values in Settings, Pages.

### The view you choose

Everyone can switch the view with the buttons beside the title of the map. The browser remembers the choice, one for the Overview and one for Slurm:

- It holds while the setting of the site stays the same. When the site changes `maps`, the map starts from the setting again.
- If you choose the view that BBUI would take anyway, nothing is kept: the map follows the size again.
- A view that the size of the cluster does not offer is ignored. It comes back when the size offers it.
- A view that BBUI does not know, such as one that a new version removed, counts as no choice.
- "Clear browser data" in Profile, Browser data, removes these choices with the others.

## Partitions

`BBUI_SLURM_PARTITIONS_LAYOUT` says how the Slurm page shows the partitions: `cards`, `table`, or `auto`. With `auto`, they are cards up to `BBUI_SLURM_PARTITIONS_CARDS_MAX` partitions, 4 by default, and a table past that.

A switch on the page lets each person choose the other one. The browser remembers it until you change one of these two settings.

Above `maps.marksMax` hosts, the partitions are always a table, those with the largest share of nodes out first. Past 20 partitions, the table has a search.

## The nodes of a small cluster

`slurm.nodesLayout` says how the Slurm page starts on a cluster of up to 200 hosts. Above, it always has the map. It has no variable: write it in `config.json`.

```json
{
  "slurm": { "nodesLayout": "tiles" }
}
```

- `auto`, the default: a table up to `maps.hostsMax` hosts, 60 by default, and the map above.
- `table`: a row per node, with its jobs or why it is out.
- `tiles`: a tile per node, beside the form that drains and resumes.
- `map`: the partitions, the map, the form and the nodes out of production.

A switch on the page lets each person choose another one. The browser remembers it as it does [the view of the map](#the-view-you-choose), until the site changes `slurm.nodesLayout` or `maps.hostsMax`.

## The nodes out of production

`slurm.outOfProduction` says how the Slurm page lists the nodes that are drained or down. It has no variable: write it in `config.json`.

```json
{
  "slurm": { "outOfProduction": "reason" }
}
```

- `auto`, the default: by node while the map has a mark per host, up to `maps.marksMax`, and by reason above.
- `node`: a row per node.
- `reason`: a row per state and reason. A rack has a row of its own when more than [`operations.stormRackPercent`](tiles.md#operations-thresholds) of its nodes are down.

A switch on the page lets each person choose the other one. The browser remembers it as it does [the view of the map](#the-view-you-choose), until the site changes `slurm.outOfProduction` or `maps.marksMax`.

## The groups of alerts

`alerts.groupBy` says how the Alerts page starts. It has no variable: write it in `config.json`.

```json
{
  "alerts": { "groupBy": "cause" }
}
```

- `name`, the default: a group per alert name.
- `cause`: a group per issue, as Operations names them. A rack that is down is one line.

A switch on the page lets each person choose the other one. The browser remembers it as it does [the view of the map](#the-view-you-choose), until the site changes `alerts.groupBy`.

## A host out of production

`BBUI_HOST_VERDICT_COLOR` sets the color of the verdict beside the name of a host that is out of production:

- `risk`, the default: red when Slurm still gives the host jobs, or when a critical alert fires and the node is unassigned. Amber otherwise.
- `amber`: always amber.
- `worst`: red when one of the four system tiles of the page is red. Amber otherwise.

## Custom links

`customLinks` adds links to the Tools of the sidebar, after those of [the variables](variables.md). There can be 20 at most.

| Key             | Needed | Value                                                                                                                   |
| --------------- | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| `name`          | yes    | 1 to 40 characters                                                                                                      |
| `url`           | yes    | An `http` or `https` address                                                                                            |
| `icon`          | no     | The name of a [lucide](https://lucide.dev/icons/) icon, such as `book-open`. With none, or an unknown one, a chain link |
| `operatorsOnly` | no     | `true` hides the link from viewers                                                                                      |

`operatorsOnly` only hides the link on screen. A viewer can still read the address of every link in `config.json`, so put no secret there.

A link with a wrong value or an unknown key is left out, and a banner says why.
