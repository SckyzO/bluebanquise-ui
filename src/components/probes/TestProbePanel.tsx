// "Test a probe": an operator runs one probe of the site once on a host, with the arguments they
// want, and reads what it answers. Supervision keeps nothing of it.
import { AlertBanner, Button, Drawer, RelativeTime } from '@sckyzo/cosmos-react';
import { Play } from 'lucide-react';
import { useState, type RefObject } from 'react';
import type { ProbeScript } from '../../data/checks';
import type { HostDetail, Snapshot } from '../../data/model';
import { hostArgsError } from '../../data/probeLines';
import { runsOverSsh } from '../../data/rules';
import { useSnapshot } from '../../data/source';
import { CopyBlock } from './CopyBlock';
import { MonoNames } from './InventoryLines';
import { PackProbeFields } from './PackProbeFields';
import { ResultBadge } from './ResultBadge';
import { StepTitle } from './StepTitle';
import { exitText } from './testWords';
import { scriptOf, useProbeTests, type ProbeRun } from './useProbeTests';

type Supervision = HostDetail['supervision'];

/** A probe of the host today; `group` is the one that sets it, null when the site does not say. */
type Own = { id: string; args: string; group: string | null };

const isScript = (id: string) => id !== 'ssh' && id !== 'drift';

/** The probes of the host: those its groups set, or those of its last pass. */
function ownProbes(supervision: Supervision): Own[] {
  if (supervision === null) return [];
  const { config, probes } = supervision;
  return config === null
    ? probes.filter(({ id }) => isScript(id)).map(({ id, args }) => ({ id, args, group: null }))
    : config.probes.map(({ id, args }) => ({ id, args: args.value, group: args.group }));
}

/** The scripts, and the probes of the host with a name of their own after their script's. */
function listOf(scripts: readonly ProbeScript[], own: Own[]): ProbeScript[] {
  const named = own.flatMap(({ id }) => {
    const script = id.includes('@') ? scripts.find((s) => s.name === scriptOf(id)) : undefined;
    return script === undefined ? [] : [{ ...script, name: id }];
  });
  return [...scripts, ...named].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The probe to look at first: one that failed, else one that could not check. */
function firstOf(supervision: Supervision, list: ProbeScript[]): string {
  const probes = (supervision?.probes ?? []).filter(({ id }) => list.some((s) => s.name === id));
  return (probes.find((p) => p.ok === false) ?? probes.find((p) => p.notChecked))?.id ?? '';
}

/** What the host has today, under the arguments: they may be edited, and this stays. */
function noteOf(probe: string, own: Own | undefined, isKnown: boolean): string | null {
  if (probe === '') return null;
  if (own === undefined) return isKnown ? 'No group sets it on this host.' : null;
  const { args, group } = own;
  if (group === null)
    return `This host has it ${args === '' ? 'without arguments' : `with ${args}`}.`;
  return args === ''
    ? `${group} sets it on this host without arguments.`
    : `${group} sets ${args} on this host.`;
}

const selectNow = (s: Snapshot) => s.now;
const MINUTE_MS = 60_000;

/** Step 2: what the last run gave, and with which arguments once the form says others. */
function Result({
  host,
  run,
  isOther,
  onCopy,
}: {
  host: string;
  run: ProbeRun | null;
  isOther: boolean;
  onCopy(done: boolean): void;
}) {
  const now = useSnapshot(selectNow);
  const row = run?.rows[0];
  const test = row?.test ?? null;
  const at = run?.endedAt ?? null;
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={2} title="Result" />
      {/* There before the first result, for a screen reader to hear each one. */}
      <div role="status" className="flex flex-col gap-2 text-sm text-(--color-text-secondary)">
        {run === null && <p>Run it to read what it answers.</p>}
        {run !== null && at === null && <p>Running on {host}…</p>}
        {run !== null && isOther && (
          <p>
            With{' '}
            <span className="font-mono wrap-anywhere">{`${run.probe} ${run.args}`.trim()}</span>, as
            it was run.
          </p>
        )}
        {row !== undefined && test !== null && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <ResultBadge row={row} />
            <span className="text-(--color-text-primary)">{exitText(test)}</span>
            {at !== null && (
              <span>
                {now - at < MINUTE_MS ? 'just now' : <RelativeTime value={at} now={now} />}, by you
              </span>
            )}
          </div>
        )}
        {row !== undefined && row.error !== null && (
          <AlertBanner intent="warning" role="none">
            BBUI has no result: {row.error.replace(/\.$/, '')}.
          </AlertBanner>
        )}
      </div>
      {test !== null &&
        (test.output === '' ? (
          <p className="text-sm text-(--color-text-secondary)">It wrote nothing.</p>
        ) : (
          <CopyBlock
            name="Output"
            file={`${host}, output`}
            code={test.output}
            copy={test.output}
            onCopy={onCopy}
          />
        ))}
      <AlertBanner intent="info" role="none">
        The host keeps no trace of it. Supervision writes no error, runs no action and keeps the
        last pass as it was.
      </AlertBanner>
    </div>
  );
}

export function TestProbePanel({
  host,
  supervision,
  scripts,
  onAdd,
  onClose,
  returnFocus,
}: {
  host: string;
  supervision: Supervision;
  /** Those the site has installed. */
  scripts: readonly ProbeScript[];
  /** Opens the panel that adds this probe to a group. */
  onAdd(probe: string, args: string): void;
  onClose(): void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const own = ownProbes(supervision);
  // As it was when the panel opened: the list must not move under the pointer.
  const [list] = useState(() => listOf(scripts, own));
  const [form, setForm] = useState(() => {
    const probe = firstOf(supervision, list);
    return { probe, args: own.find((p) => p.id === probe)?.args ?? '' };
  });
  const [copyFailed, setCopyFailed] = useState(false);
  const { run, start } = useProbeTests();
  const { probe } = form;
  const args = form.args.trim();
  const mine = own.find((p) => p.id === probe);
  const note = noteOf(probe, mine, (supervision?.config ?? null) !== null);
  const argsError = runsOverSsh(probe) ? hostArgsError(args) : null;
  const isReady = probe !== '' && argsError === null;
  return (
    <Drawer open onClose={onClose} width="w-[45rem]" initialFocus="title" returnFocus={returnFocus}>
      <Drawer.Header
        title={`Test a probe on ${host}`}
        description="One probe, once, with the arguments you want."
        onClose={onClose}
      />
      <Drawer.Body>
        <div className="flex flex-col gap-6">
          <PackProbeFields
            scripts={list}
            installed={list}
            isListOnly
            probe={probe}
            probeError={null}
            args={form.args}
            argsError={argsError}
            note={
              note !== null && (
                <MonoNames text={note} names={[mine?.group ?? '', mine?.args ?? '']} />
              )
            }
            onProbe={(next) =>
              setForm({ probe: next, args: own.find((p) => p.id === next)?.args ?? '' })
            }
            onArgs={(next) => setForm({ probe, args: next })}
          />
          <Result
            host={host}
            run={run}
            isOther={run !== null && (run.probe !== probe || run.args !== args)}
            onCopy={(done) => setCopyFailed(!done)}
          />
        </div>
      </Drawer.Body>
      <Drawer.Footer className="flex-wrap">
        {copyFailed && (
          <p role="alert" className="me-auto text-xs text-red-700 dark:text-red-400">
            The browser refused the copy. Select the lines and copy them.
          </p>
        )}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button variant="secondary" disabled={!isReady} onClick={() => onAdd(probe, args)}>
          Add it to a group…
        </Button>
        <Button
          icon={Play}
          disabled={!isReady}
          onClick={() => {
            setCopyFailed(false);
            start(probe, args, [host]);
          }}
        >
          {run === null ? 'Run' : 'Run again'}
        </Button>
      </Drawer.Footer>
    </Drawer>
  );
}
