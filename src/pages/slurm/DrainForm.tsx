import { Button, Input, Textarea } from '@sckyzo/cosmos-react';
import { CirclePause, CirclePlay } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { useRole } from '../../app/role';
import { DIRECT_ASKS, REASON_ASKS, requestOf } from '../../components/actionAsks';
import { noticeTitle } from '../../components/actions/actionText';
import { Panel } from '../../components/Panel';
import { useRunAction } from '../../components/useRunAction';
import { countText } from '../../data/clusterSize';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { drainReasonMax, parseNodeset, validateReason } from '../../data/validate';
import { useSnapshot } from '../../data/source';
import { acceptSlurmNode } from './nodeForm';

const selectHosts = (s: Snapshot) => s.hosts;

/**
 * Drain or resume a node set. Each field says what is wrong with it once it holds something, and
 * a button stays disabled until what it needs is valid: a set that is refused in part is refused
 * whole, and nothing is sent.
 */
export function DrainForm({
  nodes,
  onNodes,
  reason,
  onReason,
  clickOn,
  clickAdds,
}: {
  nodes: string;
  onNodes: (nodes: string) => void;
  reason: string;
  onReason: (reason: string) => void;
  /** Where a click adds to the form: "the map", or "a tile". */
  clickOn: string;
  /** What it adds: "a node". */
  clickAdds: string;
}) {
  const hosts = useSnapshot(selectHosts);
  const run = useRunAction();
  const { user } = useRole();
  const max = drainReasonMax(user);
  const nodesField = useRef<HTMLInputElement>(null);
  const accept = useMemo(() => acceptSlurmNode(new Map(hosts.map((h) => [h.name, h]))), [hosts]);
  const parsed = useMemo(() => parseNodeset(nodes, accept), [nodes, accept]);
  const set = 'hosts' in parsed ? parsed.hosts : null;
  const reasonError = validateReason(reason, max, { noLeadingDash: true });

  const nodesError = nodes.trim() === '' || 'hosts' in parsed ? undefined : parsed.error;
  const shownReasonError = reason.trim() === '' ? undefined : (reasonError ?? undefined);

  return (
    <Panel
      title="Drain or resume"
      sub={`A node or a node set, such as c[001-004]. A click on ${clickOn} adds or removes ${clickAdds}.`}
      fill
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()} noValidate>
        {/* The set it counts breaks anywhere, as it has no space to break at. */}
        <div className="wrap-anywhere">
          <Input
            label="Nodes"
            className="font-mono"
            placeholder="c[001-004]"
            autoComplete="off"
            spellCheck={false}
            description={
              set === null
                ? 'Slurm nodes only'
                : `${countText(set.length)} node${set.length > 1 ? 's' : ''}: ${fold(set)}`
            }
            ref={nodesField}
            error={nodesError}
            errorIcon
            value={nodes}
            onChange={(e) => onNodes(e.target.value)}
          />
        </div>
        <Textarea
          label="Reason"
          labelTrailing={
            <span className="font-mono text-xs text-(--color-text-secondary)">
              {[...reason.trim()].length}/{max}
            </span>
          }
          description={`Drain only. One line, not starting with "-". Slurm stores it as "[${user}] <reason>".`}
          placeholder="disk swap"
          rows={2}
          value={reason}
          error={shownReasonError}
          onChange={(e) => onReason(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            intent="danger"
            icon={CirclePause}
            disabled={set === null || reasonError !== null}
            onClick={() => {
              if (set === null || reasonError !== null) return;
              if (
                run(
                  noticeTitle('drain', set),
                  requestOf(REASON_ASKS.drain, set, user, reason.trim())
                )
              ) {
                onReason('');
                // The Drain button disables itself with the reason, and the focus would fall to
                // the page: it goes to the field of the next drain.
                nodesField.current?.focus();
              }
            }}
          >
            Drain
          </Button>
          <Button
            variant="secondary"
            icon={CirclePlay}
            disabled={set === null}
            onClick={() => {
              if (set === null) return;
              run(noticeTitle('resume', set), requestOf(DIRECT_ASKS.resume, set, user));
            }}
          >
            Resume
          </Button>
        </div>
      </form>
    </Panel>
  );
}
