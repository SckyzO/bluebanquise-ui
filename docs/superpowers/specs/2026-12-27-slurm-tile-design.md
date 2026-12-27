# The Slurm tile of a node out of production

#220. Two cases where the Slurm tile of a host's page read wrong. I approved both wordings on 2026-12-27, from mockups at 2560 px and 390 px.

## Out of production, and not drained (c330)

The tile said "Allocated", then "Ready for jobs: it still takes jobs", a sentence written for an idle node.

- The reason is now **"Not drained: new jobs can still start"**, for Idle, Mixed and Allocated alike. The word above it already says whether jobs run; the sentence says the risk and what is missing.
- The tile stays amber, and the line beside the host's name keeps "still takes jobs".

## Drained while jobs still run (g042, step 4 of the GPU scenario)

The tile said "Drained", and nothing told that job 48107 went on until the power reset.

- The tile says **"Draining"** while a job runs, then "Drained" once the last one ends, with the same mark and the same amber.
- The reason does not change: "By supervision 0 min ago: …". With no author it starts with the tile's word: "Draining 5 min ago: …".
- A second line counts the jobs left: "1 job still runs", "3 jobs still run". With no count it says "Jobs still run on it": a live site has no list of jobs before #263, and a list read just after the last job ended can be empty while Slurm still says "draining".
- The line beside the name says "draining, by supervision", so that the two agree.

**Where it comes from.** Slurm's own word in the pack's summary, `draining` or `drained`, never the number of jobs: the two are read at different times, and the pack's word is there on every site. `Host` has a field for it, `draining`, and `SlurmState` keeps its five values.

**What stays "Drained".** The counts, the filters, the map with its legend, and the badges of the lists have one state for both. So do the steps of "Back to production": the drain is done as soon as Slurm takes no new job. The reason an action's dialog proposes ("Slurm: drained by jdoe, ") keeps its words too: it is written in the record, and read after the last job has ended.

**A node that is draining and does not answer** (`draining*`) still reads as Down. #315 decides what it says.

## Tests

- `src/data/normalize/summaries.test.ts`: the pack's texts, draining, drained and not responding.
- `src/data/systemStates.test.ts`, `src/data/verdict.test.ts`, `src/pages/host/SystemTiles.test.tsx`: the words, for each state and each number of jobs.
- `src/pages/Host.live.test.tsx`: a live site, with no list of jobs.
- `src/sim/scenarios.test.ts`, `tests/e2e/scenario.spec.ts`: steps 4 and 6 of the GPU scenario, the second one also at 390 px.
