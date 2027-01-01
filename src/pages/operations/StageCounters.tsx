import { Button, PipelineStages } from '@sckyzo/cosmos-react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { DOT_COLORS } from '../../components/styleColors';
import { NO_UPDATE_TONE } from './age';
import { missingLine } from './missing';
import { STAGE_ORDER } from './rows';
import { stageIntent } from './stageIntent';
import type { Stages } from './stages';
import type { Stage } from './types';
import type { Waiting } from './useOperations';

const STAGES = Object.keys(STAGE_ORDER) as Stage[];
const NO_WAIT: Waiting = {};

/** A count is a number: one that nothing can say yet is not a number, and reads as a dash. */
const countText = (count: number) => (Number.isNaN(count) ? '—' : String(count));

/**
 * The four counters above Now's table, or those of `stages`. A pick filters the table on
 * its stage, and a second pick of the same stage clears it. "Show all stages" follows the strip while
 * one is picked, as nothing on a stage says that. A stage that counts none while a source has no
 * fresh data (`waiting`) says which.
 */
export function StageCounters({
  counters,
  stages = STAGES,
  waiting = NO_WAIT,
  stage,
  onStage,
}: {
  counters: Stages['counters'];
  stages?: readonly Stage[];
  waiting?: Waiting;
  stage: Stage | null;
  onStage(stage: Stage | null): void;
}) {
  const { preset } = useNodeMapStyle().style;
  const unanswered = (id: Stage) => (counters[id].count === 0 ? (waiting[id] ?? null) : null);
  const lineOf = (id: Stage) => {
    const wait = unanswered(id);
    if (wait !== null) return missingLine(wait);
    const { line, overdue } = counters[id];
    // A line that warns takes the table's No update color. A long host name has no space to break at:
    // it breaks anywhere rather than leave the card.
    return <span className={`wrap-anywhere ${overdue ? NO_UPDATE_TONE : ''}`}>{line}</span>;
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <PipelineStages
        aria-label="Stages"
        className={`w-full ${DOT_COLORS[preset]}`}
        showConversion={false}
        // Cosmos's own format, but where a count is not one.
        formatCount={stages.some((id) => unanswered(id) !== null) ? countText : undefined}
        stages={stages.map((id) => ({
          id,
          label: counters[id].label,
          count: unanswered(id) === null ? counters[id].count : NaN,
          amount: lineOf(id),
          intent: stageIntent(preset, id),
        }))}
        clearable
        selectedId={stage}
        onSelectedChange={(id) => onStage(stages.find((s) => s === id) ?? null)}
      />
      {stage !== null && (
        <Button variant="link" size="sm" onClick={() => onStage(null)}>
          Show all stages
        </Button>
      )}
    </div>
  );
}
