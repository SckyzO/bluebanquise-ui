# HealthCheckList: a wider name column that does not break inside a name

Target repository: sckyzo/cosmos (`@sckyzo/cosmos-react` 0.10.1). Component: `HealthCheckList`
(`packages/react/src/status/HealthCheckList.tsx`).

## Context

The host page of the BlueBanquise UI lists the checks the Supervision pack runs on one host with
`HealthCheckList`. The check names come from the Supervision pack and are long
`snake_case` identifiers, for example `ssh_check_ram_ecc_errors` (24 characters).

## Problem

From 48 rem, a row is a grid (line 144):

```
@min-[48rem]:grid-cols-[6.5rem_minmax(6rem,10rem)_minmax(0,12rem)_minmax(12rem,1fr)_5rem_7rem]
```

The name is the second column, `minmax(6rem,10rem)`: 10 rem at most. The name span has
`break-words` (line 86), so a name wider than the column breaks inside a word:
`ssh_check_ram_ecc_erro` on one line, `rs` on the next. An identifier cut like that is hard to
read and cannot be searched for by eye.

I do not want to override the grid from the app: the class string is internal and would drift
from Cosmos.

## Proposal

- Let the name column grow to 14 rem: `minmax(6rem,14rem)` instead of `minmax(6rem,10rem)`.
- Do not break inside a name. A name that still does not fit wraps at `_`, `-` and `.` (for
  example with a `<wbr>` after those characters) and breaks inside a word only as a last
  resort (`overflow-wrap: anywhere` stays as the fallback, not the first choice).

The 14 rem comes from the longest probe name I have today, with room to spare. The message
column (`minmax(12rem,1fr)`) takes what the name column does not use, so a short name costs
nothing.

## Acceptance criteria

- A story with a check named `ssh_check_ram_ecc_errors` shows the name on one line in a list
  48 rem wide.
- A name too long for 14 rem wraps at a separator, not in the middle of a word.
- A list whose names fit in 10 rem renders as in 0.10.1 (no visual diff).
- Below 48 rem the stacked layout does not change.
