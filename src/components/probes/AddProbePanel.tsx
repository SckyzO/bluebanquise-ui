// "Add a probe": an operator picks a Supervision probe, or writes one on a Prometheus query and tries
// it, says where it goes, reads which hosts it would stop, and copies the lines into the site's
// inventory. For a script of their own, it gives one to start from. BBUI writes nothing itself, so
// what was typed is lost when the panel closes.
import { AlertBanner, Button, Clipboard, Drawer, SegmentedControl } from '@sckyzo/cosmos-react';
import { Play } from 'lucide-react';
import { useMemo, useState, type RefObject } from 'react';
import { PACK_NAMES } from '../../data/actionNames';
import { ON_QUERY } from '../../data/checks';
import type { Snapshot } from '../../data/model';
import { noDataText, waitingForHosts } from '../../data/noData';
import { packVerdict, untriedOf } from '../../data/packTrial';
import { takeBackText, wholeBlock } from '../../data/probeLines';
import { scriptNameError, scriptSkeleton } from '../../data/probeScript';
import { siteGroups } from '../../data/probeTargets';
import { useSnapshot, useSource } from '../../data/source';
import { verdictOf } from '../../data/trial';
import { TypedCount } from '../TypedCount';
import {
  acceptsGroup,
  formOf,
  GROUP_REFUSED,
  listedScripts,
  readForm,
  readLines,
  readTried,
  untriedText,
  type Form,
  type Kind,
  type OnQuery,
  type ProbeDraft,
} from './form';
import { InventoryLines } from './InventoryLines';
import { PackProbeFields } from './PackProbeFields';
import { PackTrial } from './PackTrial';
import { QueryFields } from './QueryFields';
import { QueryTrial } from './QueryTrial';
import { ScriptFields, ScriptInstall } from './ScriptHelp';
import { StepTitle } from './StepTitle';
import { TryByHand } from './TryByHand';
import { useProbeGroups } from './useProbeGroups';
import { useProbeScripts } from './useProbeScripts';
import { useProbeTests } from './useProbeTests';
import { useTrial } from './useTrial';
import { WhereFields, type PendingGroup } from './WhereFields';

const selectHosts = (s: Snapshot) => s.hosts;
const selectReads = (s: Snapshot) => s.reads;
// A site without the pack may still have Slurm, and an on_fail that calls scontrol by itself.
const selectSlurmKnown = (s: Snapshot) => s.reads.slurmSummary.asOf !== null;

const NO_ANSWER = `No answer yet from ${PACK_NAMES.supervision}.`;

const NOTHING_TYPED = { text: '', trial: null };

const KINDS: { value: Kind; label: string }[] = [
  { value: 'pack', label: 'Probe of the pack' },
  { value: 'query', label: 'Prometheus query' },
  { value: 'script', label: 'Your own script' },
];

export function AddProbePanel({
  draft,
  onClose,
  returnFocus,
}: {
  draft?: Partial<ProbeDraft>;
  onClose(): void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const [form, setForm] = useState<Form>(() => formOf(draft));
  // The count of hosts, typed for the form as it was and for what one try said of it: a change or
  // another try asks it again.
  const [typed, setTyped] = useState<{ text: string; trial: object | null }>(NOTHING_TYPED);
  const [pending, setPending] = useState<PendingGroup | null>(null);
  // The last copy, and why it failed; `n` tells it from the one before, to say it again.
  const [copy, setCopy] = useState<{ n: number; failed: string | null } | null>(null);
  // The hosts to try a probe of the pack on, null while they follow step 2.
  const [triedOn, setTriedOn] = useState<string | null>(null);
  const { run, start, drop } = useProbeTests();
  const change = (part: Partial<Form>) => {
    setForm((now) => ({ ...now, ...part }));
    setTyped(NOTHING_TYPED);
    setCopy(null);
    // What was tried is no longer what the lines say.
    drop();
  };
  const copied = (failed: string | null) => setCopy((last) => ({ n: (last?.n ?? 0) + 1, failed }));
  const onCopy = (done: boolean) =>
    copied(done ? null : 'The browser refused the copy. Select the lines and copy them.');

  const inventory = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const slurmKnown = useSnapshot(selectSlurmKnown);
  const { groups, error: groupsError, retry: retryGroups } = useProbeGroups(true);
  const { scripts, test, error: scriptsError, retry: retryScripts } = useProbeScripts(true);
  const { can } = useSource();
  const list = useMemo(() => siteGroups(inventory, groups), [inventory, groups]);
  const names = useMemo(() => new Set(inventory.map((h) => h.name)), [inventory]);
  const listed = useMemo(() => listedScripts(scripts), [scripts]);

  // Until both have answered, the panel says nothing of the hosts, and gives no lines.
  const noHosts = waitingForHosts(reads);
  const hostsKnown = noHosts === null;
  let waiting: string | null = null;
  if (noHosts !== null) waiting = noDataText(noHosts);
  else if (groups === null && groupsError === null) waiting = NO_ANSWER;

  const isQuery = form.kind === 'query';
  const isScript = form.kind === 'script';
  const reading = useMemo(
    () => readForm(form, { inventory, names, groups, list, slurmKnown, hostsKnown, waiting }),
    [form, inventory, names, groups, list, slurmKnown, hostsKnown, waiting]
  );
  const { errors, probe, chosen, reach, tried, newGroup, texts, setters } = reading;
  const trial = useTrial(probe.query, tried);
  const verdict =
    probe.query !== null && trial.now !== null && reach !== null
      ? verdictOf(probe.query, trial.now, reach, trial.running)
      : null;
  // A probe of the pack is tried where Supervision can run one alone, and BBUI may ask it.
  const isPack = form.kind === 'pack';
  const runsAlone = isPack && test && can.testProbe;
  // Why it is tried by hand elsewhere, null until Supervision has answered.
  let byHand: string | null = null;
  if (test) byHand = 'BBUI cannot run one probe alone on a live site yet.';
  else if (scripts !== null || scriptsError?.kind === 'absent') {
    byHand = "This site's Supervision cannot run one probe alone.";
  } else if (scriptsError !== null) {
    byHand = "BBUI cannot see whether this site's Supervision can run one probe alone.";
  }
  const triedHosts = readTried(triedOn, reading, hostsKnown ? names : null);
  const canTry = probe.entry !== null && triedHosts.hosts.length > 0;
  const tryIt = () => {
    if (probe.entry === null || !canTry) return;
    setTyped(NOTHING_TYPED);
    setCopy(null);
    start(probe.entry.key, probe.entry.args, triedHosts.hosts);
  };
  const packSays =
    run !== null && run.endedAt !== null
      ? packVerdict(run.rows, tried.length > 0 ? reach : null, reading.someUnknown)
      : null;
  // A trial that gave no result has tried nothing: the count is asked as before.
  const wasTried = packSays !== null && run!.rows.some((row) => row.test?.ok != null);
  let failing: number | null = null;
  if (isQuery) failing = verdict?.failing.length ?? null;
  else if (wasTried) failing = packSays.failing.length;
  const leftOut = packSays?.allFail ? untriedOf(reading.reached, run!.rows) : 0;
  // A run has said nothing until it ends: a count typed before that is not for what it says.
  const runId = packSays === null ? null : run!.id;
  const trialId = isQuery ? trial.id : runId;
  const typedCount = typed.trial === trialId ? typed.text : '';
  let onQuery: OnQuery = 'asking';
  if (scripts !== null) onQuery = scripts.some((s) => s.name === ON_QUERY) ? 'yes' : 'no';
  // A site without the list is taken as one without the probe: its lines would fail on every host.
  else if (scriptsError !== null) onQuery = scriptsError.kind === 'absent' ? 'no' : 'unread';
  const { held, count, ready, pieces, blocks } = readLines(form, reading, {
    waiting: waiting ?? (isQuery && onQuery === 'asking' ? NO_ANSWER : null),
    pending,
    trial,
    onQuery,
    failing,
    leftOut,
    typed: typedCount,
  });

  const scriptError = scriptNameError(form.script, scripts?.map((s) => s.name) ?? []);
  // Exit code 3 came to Supervision with the probe on a query.
  const notChecked = onQuery === 'yes';
  let noScript: string | null = null;
  // Its command would write over a script of the same name, which BBUI has not seen yet.
  if (scripts === null && scriptsError === null) noScript = NO_ANSWER;
  else if (form.script === '') noScript = 'Give it a name to see the script.';
  else if (scriptError !== null) noScript = 'Correct the name to see the script.';
  const skeleton = noScript === null ? scriptSkeleton(form.script, notChecked) : null;

  const several = chosen.length > 1;
  const replaced = chosen.flatMap(({ name: group, block }) => {
    if (block === null || block === 'none') return [];
    const had = block.probes.find((p) => p.id === probe.key);
    return had ? [{ group, args: had.args }] : [];
  });
  const mono = [...list.map((g) => g.name), ...form.groups, newGroup, ...setters];
  // The groups first: more depends on them. A probe of the pack does without the site's list of
  // scripts: BBUI has its own.
  const unread = [groupsError, isQuery ? scriptsError : null].find(
    (e) => e !== null && e.kind !== 'absent'
  );

  return (
    <Drawer open onClose={onClose} width="w-[80rem]" initialFocus="title" returnFocus={returnFocus}>
      <Drawer.Header
        title="Add a probe"
        description={`BBUI prepares it${isQuery || runsAlone ? ' and tries it' : ''}. The inventory holds it.`}
        onClose={onClose}
      />
      <Drawer.Body>
        <div className="@container/probe">
          <div className="grid gap-x-9 gap-y-6 @min-[1100px]/probe:grid-cols-[35rem_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <SegmentedControl
                aria-label="Kind of probe"
                fullWidth
                // Cosmos leaves the options at the start of the row: here they share it.
                // On a phone the three names fit on one line each in small letters only.
                className="[&>[role=radio]]:flex-1 [&>[role=radio]]:justify-center max-sm:[&>[role=radio]]:px-1 max-sm:[&>[role=radio]]:text-xs"
                options={KINDS}
                value={form.kind}
                onChange={(kind) => change({ kind })}
              />
              {isScript ? (
                <ScriptFields
                  name={form.script}
                  error={scriptError}
                  unseen={scriptsError !== null}
                  failed={
                    scriptsError === null || scriptsError.kind === 'absent'
                      ? null
                      : {
                          message: scriptsError.message,
                          retry: () => {
                            change({});
                            retryScripts();
                          },
                        }
                  }
                  held={noScript}
                  skeleton={skeleton}
                  notChecked={notChecked}
                  onName={(script) => change({ script })}
                  onCopy={onCopy}
                />
              ) : (
                <>
                  {isQuery ? (
                    <QueryFields
                      value={form.onQuery}
                      errors={errors}
                      refused={trial.state === 'refused' ? trial.message : null}
                      onChange={(part) => change({ onQuery: { ...form.onQuery, ...part } })}
                      onEnter={trial.run}
                    />
                  ) : (
                    <PackProbeFields
                      scripts={listed}
                      installed={scripts}
                      probe={form.probe}
                      probeError={errors.probe}
                      args={form.args}
                      argsError={errors.args}
                      onProbe={(probe) => change({ probe })}
                      onArgs={(args) => change({ args })}
                    />
                  )}
                  <WhereFields
                    where={form.where}
                    onWhere={(where) => {
                      change({ where });
                      // The field goes, with what was typed in it.
                      setPending(null);
                    }}
                    groups={{
                      value: form.groups,
                      known: list.map((g) => g.name),
                      accepts: (group) => acceptsGroup(group, list),
                      invalid: GROUP_REFUSED,
                      onChange: (groups) => change({ groups }),
                      onPending: (now) =>
                        setPending((was) =>
                          was?.text === now?.text && was?.refused === now?.refused ? was : now
                        ),
                    }}
                    hosts={{
                      value: form.hosts,
                      hint: reading.hostsHint,
                      error: errors.hosts,
                      onChange: (hosts) => change({ hosts }),
                    }}
                    newGroup={{
                      value: newGroup,
                      // Whatever the site gives: a group of another kind with no block is in no list.
                      hint: 'BBUI cannot see every group of the site: check that this name is free.',
                      error: errors.newGroup,
                      onChange: (name) => change({ name }),
                    }}
                    texts={texts}
                    names={mono}
                    failed={
                      unread
                        ? {
                            message: unread.message,
                            retry: () => {
                              // The answer may change what the lines do: the count is asked again.
                              change({});
                              if (groupsError !== null) retryGroups();
                              if (scriptsError !== null) retryScripts();
                            },
                          }
                        : null
                    }
                  >
                    {isQuery && (
                      <AlertBanner intent="info" role="none">
                        If Prometheus does not answer, or has no value for a host, the probe says
                        Not checked. It stops no host.
                      </AlertBanner>
                    )}
                  </WhereFields>
                </>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              {isScript ? (
                <ScriptInstall
                  name={skeleton === null ? null : form.script}
                  listed={scripts !== null}
                  onCopy={onCopy}
                />
              ) : (
                <>
                  {isQuery ? (
                    <QueryTrial
                      trial={trial}
                      untried={untriedText(form, reading, waiting)}
                      q={probe.query}
                      hosts={tried}
                      verdict={verdict}
                    />
                  ) : runsAlone ? (
                    <PackTrial
                      hosts={triedHosts.text}
                      error={triedHosts.error}
                      onHosts={(hosts) => {
                        setTriedOn(hosts);
                        setTyped(NOTHING_TYPED);
                        setCopy(null);
                        drop();
                      }}
                      onEnter={tryIt}
                      untried={
                        canTry
                          ? 'Nothing runs until you press Try it.'
                          : 'Fill in the probe and these hosts to try it.'
                      }
                      run={run}
                      verdict={packSays}
                    />
                  ) : (
                    <TryByHand why={byHand} />
                  )}
                  <div className="flex flex-col gap-3">
                    <StepTitle n={4} title="Add it to the inventory" />
                    {held !== null && (
                      <p className="text-sm wrap-anywhere text-(--color-text-secondary)">{held}</p>
                    )}
                    {count !== null && (
                      <TypedCount
                        count={count.of}
                        label={`Type ${count.of} to see the lines`}
                        hint={count.hint}
                        value={typedCount}
                        onChange={(text) => {
                          setTyped({ text, trial: trialId });
                          setCopy(null);
                        }}
                      />
                    )}
                    {ready && (
                      <InventoryLines
                        blocks={blocks}
                        takeBack={takeBackText({
                          replaced,
                          added: chosen.some((c) => c.block === null)
                            ? null
                            : replaced.length < chosen.length,
                          newGroup: form.where === 'hosts',
                        })}
                        newGroup={form.where === 'hosts'}
                        names={[...mono, ...replaced.map((r) => r.args)]}
                        onCopy={onCopy}
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </Drawer.Body>
      <Drawer.Footer className="flex-wrap">
        <div className="me-auto basis-full text-xs text-(--color-text-secondary) sm:max-w-[34rem] sm:flex-1 sm:basis-0">
          {copy !== null && copy.failed !== null && (
            <p key={copy.n} role="alert" className="text-red-700 dark:text-red-400">
              {copy.failed}
            </p>
          )}
          <p role="status" className="sr-only">
            {copy !== null && copy.failed === null && <span key={copy.n}>Copied</span>}
          </p>
          {!isScript && (
            <p>
              The whole block is only for a site that does not set{' '}
              <span className="font-mono wrap-anywhere">bluebanquise_supervision_checks</span> yet.
              Where it is set, it would replace every other probe.
            </p>
          )}
        </div>
        {/* On a phone the cross of the header is enough. */}
        <Button variant="secondary" className="max-sm:hidden" onClick={onClose}>
          Close
        </Button>
        {isScript ? (
          <Clipboard
            variant="button"
            buttonVariant="primary"
            size="md"
            value={skeleton === null ? '' : `${skeleton}\n`}
            labels={{ copy: 'Copy the script', copied: 'Copied', failed: 'Failed' }}
            disabled={skeleton === null}
            onCopy={() => onCopy(true)}
            onError={() => onCopy(false)}
          />
        ) : (
          <>
            {runsAlone && (
              <Button variant="secondary" icon={Play} disabled={!canTry} onClick={tryIt}>
                {run === null ? 'Try it' : 'Try again'}
              </Button>
            )}
            <Clipboard
              variant="button"
              buttonVariant="secondary"
              size="md"
              value={
                probe.entry === null
                  ? ''
                  : wholeBlock(
                      probe.entry,
                      chosen.map((c) => c.name)
                    )
              }
              labels={{ copy: 'Copy the whole block', copied: 'Copied', failed: 'Failed' }}
              disabled={!ready}
              onCopy={() => onCopy(true)}
              onError={() =>
                // That one block is not on the page: there is nothing to select.
                several
                  ? copied('The browser refused the copy. Copy each block instead.')
                  : onCopy(false)
              }
            />
            {!several && (
              <Clipboard
                variant="button"
                buttonVariant="primary"
                size="md"
                value={pieces[0]?.copy ?? ''}
                labels={{ copy: 'Copy the lines', copied: 'Copied', failed: 'Failed' }}
                disabled={!ready}
                onCopy={() => onCopy(true)}
                onError={() => onCopy(false)}
              />
            )}
          </>
        )}
      </Drawer.Footer>
    </Drawer>
  );
}
