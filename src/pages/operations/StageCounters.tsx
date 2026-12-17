import { Button, PipelineStages } from '@sckyzo/cosmos-react';
import { NO_UPDATE_TONE } from './age';
import { STAGE_ORDER } from './rows';
import { STAGE_INTENT } from './stageIntent';
import type { Stages } from './stages';
import type { Stage } from './types';

const STAGES = Object.keys(STAGE_ORDER) as Stage[];

/**
 * The four counters above Now's table (spec §5). A pick filters the table on its stage. Once a
 * stage is picked `PipelineStages` keeps one picked, so "Show all stages" follows the strip.
 */
export function StageCounters({
  counters,
  stage,
  onStage,
}: {
  counters: Stages['counters'];
  stage: Stage | null;
  onStage(stage: Stage | null): void;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <PipelineStages
        aria-label="Stages"
        className="w-full"
        showConversion={false}
        stages={STAGES.map((id) => ({
          id,
          label: counters[id].label,
          count: counters[id].count,
          // A line that warns takes the table's No update color.
          amount: counters[id].overdue ? (
            <span className={NO_UPDATE_TONE}>{counters[id].line}</span>
          ) : (
            counters[id].line
          ),
          intent: STAGE_INTENT[id],
        }))}
        // An empty id, not undefined, keeps it controlled with no stage picked.
        selectedId={stage ?? ''}
        onSelectedChange={(id) => onStage(STAGES.find((s) => s === id) ?? null)}
      />
      {stage !== null && (
        <Button variant="link" size="sm" onClick={() => onStage(null)}>
          Show all stages
        </Button>
      )}
    </div>
  );
}
