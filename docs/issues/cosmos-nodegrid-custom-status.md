# NodeGrid: custom statuses, a pattern or ring as second encoding, and a corner marker

Target repository: sckyzo/cosmos (`@sckyzo/cosmos-react` 0.10.0). Component: `NodeGrid`
(`HealthMatrix` has the same limit).

## Context

I am building a cluster dashboard for BlueBanquise (an HPC cluster stack) with Cosmos. Its main
screen is a map of 488 hosts, one cell per host, grouped by function (`fn_compute`, `fn_gpu`,
`fn_management`...). `NodeGrid` is the right component for it: one tab stop, arrow keys, tooltip,
counts, a name for every node.

The map has five layers. A layer changes what a cell says about the same host:

| Layer       | States drawn                                                                 |
| ----------- | ---------------------------------------------------------------------------- |
| Federated   | OK, error, maintenance (hatched), unknown (faded), plus a dot: error under maintenance |
| Supervision | OK, error, maintenance (hatched), never probed                                |
| Power       | on, off (ring, not an error), BMC error, unknown                              |
| Slurm       | idle, mixed, allocated, drained (hatched), down, not a Slurm node              |
| Alerts      | critical, warning, none                                                       |

Two rules shape the palette. A powered-off host is not a fault, so it cannot take the CRIT or
WARN color. And maintenance wins the federated state, so an error that happens under maintenance
would disappear: the cell needs a marker on top of the state to keep it visible.

## Problem

Today `NodeGridNode.status` is a `HealthStatus`, which is `'OK' | 'WARN' | 'CRIT' | 'UNKNOWN' |
'INFO'` and nothing else. The color of a mark comes from that status, and `NodeGridProps.marks`
(`Partial<Record<HealthStatus, 'square' | 'diamond' | 'circle'>>`) only changes its shape, per
status. That leaves four gaps:

1. **No per-node color.** Slurm needs three "healthy" states (idle, mixed, allocated) that must be
   told apart. They would all be OK, or I would have to lie about their status (INFO for one,
   OK for another), and the counts in the header and the screen reader name ("node-07, Info")
   would be wrong.
2. **Only five statuses.** Maintenance, drained, off and "not a Slurm node" have no honest
   mapping. Using INFO for maintenance and UNKNOWN for "off" makes the grid read wrong.
3. **No second encoding other than shape.** Shape per status is a good start, but with a dozen
   states over five layers I need a fill pattern (hatch) and a ring as well, so that no state
   rests on color alone. A hatch and a ring are the cheapest marks to read at 14 px.
4. **No marker on top of a status.** The error-under-maintenance case needs a small dot in the
   corner of a hatched cell. A node has a single `status`; there is no way to say "maintenance,
   and an error is hidden".

I could not get there with `groups`, `marks`, `detail` and `onNodeSelect`, so the BlueBanquise UI
ships a local `ClusterMap` for now. It reproduces what `NodeGrid` does (one tab stop, arrows, one
shared tooltip, named cells), which is code I would rather not maintain.

## Proposed API

Keep `status` as it is: it drives the counts, `show="alerting"` and the screen reader name. Add
an optional, purely visual description per node, and a way to name it.

```ts
type NodeGridNode = {
  id: string;
  status: HealthStatus;
  label?: string;
  detail?: ReactNode;

  /** Visual override of the mark. The status stays the source of the counts and the name. */
  appearance?: {
    /** A Cosmos color token name (`success-500`, `brand-500`...) or a CSS class. */
    color?: string;
    /** A second encoding that does not rest on color. */
    pattern?: 'solid' | 'hatch' | 'ring';
    /** A small marker in the corner of the mark. */
    marker?: { color: string; label: string };
  };
  /** Said after the status in the accessible name: "c017, OK, idle". */
  statusText?: string;
};
```

And on the grid, a legend that can name the extra states:

```ts
type NodeGridProps = {
  // ...existing props
  /** Extra legend entries, each with its mark, shown with `legend`. */
  legendItems?: { label: string; count?: number; appearance: NodeGridNode['appearance'] }[];
};
```

Notes on the design:

- The default look does not change. A grid that sets none of the new fields renders as today.
- `status` stays required, so the counts and `show="alerting"` keep their meaning. For BlueBanquise
  I would map maintenance to INFO, error to CRIT, and so on, and use `appearance` for the rest.
- `marker.label` goes in the accessible name ("c017, OK, error under maintenance"), so the marker
  is never visual only.
- `color` takes a token name rather than a raw value so that the four themes (light, sand, dark,
  deep-blue) stay readable without the host doing its own work.

## Acceptance criteria

- A node can set a color from the Cosmos tokens without changing its `status`; the header counts
  and `show="alerting"` still follow `status`.
- A node can ask for a hatch or a ring in addition to its color; both stay readable at 14 px in
  the four themes and in forced-colors mode.
- A node can carry a corner marker; its `label` is in the accessible name and the tooltip.
- `statusText` is in the accessible name and the tooltip.
- The legend can list the extra states, each with its mark and, optionally, a count.
- A grid that uses none of the new fields renders and behaves as in 0.10.0 (no visual diff,
  same accessible names, same keyboard).
- Docs: a "custom statuses" section in `components/monitoring.md`, a story with the five layers
  above, and a note on why `status` still drives the counts.

## Alternatives considered

- **Wider `HealthStatus`.** Adding statuses (maintenance, off, drained...) to the union would
  change `HealthMatrix`, `StatusBadge` and every consumer of the type, for states that only
  matter to a few apps. It would also put BlueBanquise vocabulary in a shared type.
- **`marks` only, extended.** `marks` is per status, so it cannot tell two nodes of the same
  status apart, which is exactly the Slurm case. It could still grow `hatch` and `ring` shapes,
  and that would cover gap 3 on its own, but not 1, 2 or 4.
- **A render prop for the mark.** It is the most flexible, and it would work for me, but it leaves
  every consumer to rebuild focus, size and the 14 to 16 px grid rhythm, and it makes the contrast
  checks of the theme package impossible. A small, closed set of options is easier to keep
  accessible.
- **Keep a local component.** That is where the BlueBanquise UI is now. It works, but it
  duplicates the keyboard and tooltip behavior of `NodeGrid` and will drift from it.

When this ships, the BlueBanquise UI will switch its `ClusterMap` to `NodeGrid` and drop the local
component.
