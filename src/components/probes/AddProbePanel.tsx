// "Add a probe": an operator picks a Supervision probe and where it goes, reads which hosts it would
// stop, and copies the lines into the site's inventory. BBUI writes nothing itself, so what was typed
// is lost when the panel closes.
import { Button, Drawer } from '@sckyzo/cosmos-react';
import { useMemo, useState, type RefObject } from 'react';
import { PACK_NAMES } from '../../data/actionNames';
import { PACK_SCRIPTS } from '../../data/checks';
import { countText } from '../../data/clusterSize';
import type { Snapshot } from '../../data/model';
import { joinNames } from '../../data/joinNames';
import { noDataText, waitingForHosts } from '../../data/noData';
import { fold } from '../../data/nodeset';
import {
  groupPiece,
  hostArgsError,
  probePiece,
  takeBackText,
  templateError,
  wholeBlock,
} from '../../data/probeLines';
import {
  reachOf,
  reachText,
  setterTexts,
  settersOf,
  siteGroup,
  siteGroups,
  type SiteGroup,
} from '../../data/probeTargets';
import { runsOverSsh } from '../../data/rules';
import { useSnapshot } from '../../data/source';
import { parseNodeset } from '../../data/validate';
import { TYPED_COUNT_ABOVE } from '../actions/guards';
import { CopyButton } from '../CopyButton';
import { TypedCount } from '../TypedCount';
import { InventoryLines, type LinesBlock } from './InventoryLines';
import { PackProbeFields } from './PackProbeFields';
import { StepTitle } from './StepTitle';
import { useProbeGroups } from './useProbeGroups';
import { WhereFields, type PendingGroup, type Where } from './WhereFields';

/** What the panel opens with. With `hosts`, it opens on "Some hosts". */
export type ProbeDraft = { probe: string; args: string; hosts: string[] | null };

type Form = {
  probe: string;
  args: string;
  where: Where;
  groups: string[];
  hosts: string;
  /** The new group's name once edited; null while it follows the probe. */
  name: string | null;
  /** The count of hosts, typed to see the lines. */
  typed: string;
};

const selectHosts = (s: Snapshot) => s.hosts;
const selectReads = (s: Snapshot) => s.reads;
// A site without the pack may still have Slurm, and an on_fail that calls scontrol by itself.
const selectSlurmKnown = (s: Snapshot) => s.reads.slurmSummary.asOf !== null;

const NAME = /^[\w.-]+$/;
const GROUP_REFUSED = 'Only letters, digits, _ - and . in the name of a group.';

const probeError = (probe: string): string | null =>
  probe === '' || NAME.test(probe)
    ? null
    : 'Only letters, digits, _ - and . in the name of a script.';

const argsError = (probe: string, args: string): string | null =>
  // A template first: the braces would be refused on the host too, for a lesser reason.
  templateError(args) ?? (runsOverSsh(probe) ? hostArgsError(args) : null);

/** Why Ansible or the packs would not take a new group of this name, or null. */
function newGroupError(name: string, site: readonly SiteGroup[]): string | null {
  if (name === '') return null;
  if (!/^[A-Za-z_]\w*$/.test(name)) return 'Only letters, digits and _, and no digit first.';
  if (/^(fn|hw|os)_/.test(name)) {
    return 'The packs sort the hosts by fn_, hw_ and os_: take another start.';
  }
  // Ansible has these two everywhere.
  const taken = name === 'all' || name === 'ungrouped' || site.some((g) => g.name === name);
  return taken ? 'The site has a group of this name already.' : null;
}

/** How many of the unknown hosts an error names. */
const NAMED = 8;

/** The hosts of a node set, or why it is refused. `known` is null while the host list has not come. */
function hostsOf(
  text: string,
  known: ReadonlySet<string> | null
): { hosts: string[] } | { error: string | null } {
  // An empty field is not an error yet.
  if (text.trim() === '') return { error: null };
  const parsed = parseNodeset(text, () => null);
  if ('error' in parsed || known === null) return parsed;
  const unknown = parsed.hosts.filter((name) => !known.has(name));
  if (unknown.length === 0) return parsed;
  const more = unknown.length > NAMED ? ` and ${unknown.length - NAMED} more` : '';
  return { error: `Not in the inventory: ${fold(unknown.slice(0, NAMED))}${more}.` };
}

const countOf = (hosts: number) => (hosts === 1 ? '1 host' : `${countText(hosts)} hosts`);

const hostsHint = (count: number) =>
  `${countOf(count)}. Supervision sets probes on groups only, so the lines make a group for ${count === 1 ? 'it' : 'them'}.`;

/** A group the lines go to; `hosts` null for one that nobody knows. */
type Chosen = { name: string; hosts: string[] | null; block: SiteGroup['block'] };

export function AddProbePanel({
  draft,
  onClose,
  returnFocus,
}: {
  draft?: Partial<ProbeDraft>;
  onClose(): void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const [form, setForm] = useState<Form>(() => ({
    probe: draft?.probe ?? '',
    args: draft?.args ?? '',
    where: draft?.hosts ? 'hosts' : 'groups',
    groups: [],
    hosts: fold(draft?.hosts ?? []),
    name: null,
    typed: '',
  }));
  const [pending, setPending] = useState<PendingGroup | null>(null);
  // The last copy, and why it failed; `n` tells it from the one before, to say it again.
  const [copy, setCopy] = useState<{ n: number; failed: string | null } | null>(null);
  // The count was typed for the form as it was: any other change asks it again.
  const change = (part: Partial<Form>) => {
    setForm((now) => ({ ...now, typed: '', ...part }));
    setCopy(null);
  };
  const copied = (failed: string | null) => setCopy((last) => ({ n: (last?.n ?? 0) + 1, failed }));
  const onCopy = (done: boolean) =>
    copied(done ? null : 'The browser refused the copy. Select the lines and copy them.');

  const inventory = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const slurmKnown = useSnapshot(selectSlurmKnown);
  const { groups, error: groupsError, retry } = useProbeGroups(true);
  const site = useMemo(() => siteGroups(inventory, groups), [inventory, groups]);
  const inventoryNames = useMemo(() => new Set(inventory.map((h) => h.name)), [inventory]);

  // Until both have answered, the panel says nothing of the hosts, and gives no lines.
  const noHosts = waitingForHosts(reads);
  let waiting: string | null = null;
  if (noHosts !== null) waiting = noDataText(noHosts);
  else if (groups === null && groupsError === null) {
    waiting = `No answer yet from ${PACK_NAMES.supervision}.`;
  }

  const { probe, where } = form;
  const entry = { key: probe, args: form.args.trim() };
  const refusedProbe = probeError(probe);
  const refusedArgs = argsError(probe, entry.args);
  const name = form.name ?? (probe === '' ? '' : `probes_${probe.replace(/[^A-Za-z0-9_]/g, '_')}`);
  const refusedName = newGroupError(name, site);
  const picked = hostsOf(form.hosts, noHosts === null ? inventoryNames : null);

  let chosen: Chosen[];
  if (where === 'groups') {
    chosen = form.groups.map((group) => {
      const known = siteGroup(group, site, inventory);
      // The site's groups with a block are all in the list, once it gives them.
      return known ?? { name: group, hosts: null, block: groups === null ? null : 'none' };
    });
  } else {
    chosen = 'hosts' in picked ? [{ name, hosts: picked.hosts, block: 'none' }] : [];
  }
  const several = chosen.length > 1;
  const reached = [...new Set(chosen.flatMap((c) => c.hosts ?? []))];
  const complete =
    probe !== '' &&
    refusedProbe === null &&
    refusedArgs === null &&
    chosen.length > 0 &&
    (where === 'groups' || (name !== '' && refusedName === null));

  const texts: string[] = [];
  const setters: string[] = [];
  if (waiting === null && chosen.length > 0) {
    const sure = chosen.flatMap(({ name: group, hosts }) =>
      hosts === null ? [] : { group, hosts }
    );
    const reach = () => reachText(reachOf(reached, inventory, groups, slurmKnown));
    if (sure.length < chosen.length) {
      const unknown = chosen.flatMap((c) => (c.hosts === null ? c.name : []));
      texts.push(
        `BBUI does not know which hosts are in ${several ? joinNames(unknown) : 'this group'}, so it cannot say how many this probe would stop.`
      );
      // Not who sets the probe already: the lines of an unknown group may come after theirs.
      if (reached.length > 0) {
        const others = sure.length === 1 ? 'The other group' : 'The other groups';
        texts.push(`${others}: ${countOf(reached.length)}. ${reach()}`);
      }
    } else if (reached.length === 0) {
      texts.push(chosen.length === 1 ? 'No host is in this group.' : 'No host is in these groups.');
    } else {
      const placed = sure.map(({ group, hosts }) => {
        const at = groups?.findIndex((g) => g.name === group) ?? -1;
        return { group, hosts, at: at === -1 ? Infinity : at };
      });
      const others = settersOf(probe, placed, groups ?? []);
      setters.push(...others.map((s) => s.args));
      const sets = setterTexts(others, entry.args, several);
      if (groups === null && probe !== '') {
        sets.push('BBUI cannot see whether another group sets this probe already.');
      }
      if (where === 'groups') {
        texts.push(`${countOf(reached.length)}. ${reach()}`, ...sets);
      } else {
        texts.push(...sets, reach());
      }
    }
  }

  // Why there are no lines yet, but for the count.
  let held: string | null;
  if (pending !== null) {
    held = pending.refused
      ? 'Correct the groups to see the lines.'
      : `Press Enter to add ${pending.text}, or clear the field, to see the lines.`;
  } else if (!complete) held = 'Fill in the probe and where it goes to see the lines.';
  else if (entry.args === '' && PACK_SCRIPTS.some((s) => s.needsArgs && s.name === probe)) {
    held = 'This probe fails on every host without its arguments.';
  } else held = waiting;
  const asksCount = held === null && reached.length > TYPED_COUNT_ABOVE;
  const ready = held === null && (!asksCount || form.typed.trim() === String(reached.length));
  const pieces = ready ? chosen.map((c) => probePiece(entry, c.name, c.block)) : [];
  const blocks: LinesBlock[] = pieces.map((piece, i) => ({
    name: chosen[i]!.name,
    piece,
    copyable: several,
  }));
  if (ready && where === 'hosts') {
    const piece = groupPiece(name, reached);
    blocks.unshift({ name: piece.file, piece, copyable: true });
  }
  const replaced = chosen.flatMap(({ name: group, block }) => {
    if (block === null || block === 'none') return [];
    const had = block.probes.find((p) => p.id === probe);
    return had ? [{ group, args: had.args }] : [];
  });
  const mono = [...site.map((g) => g.name), ...form.groups, name, ...setters];

  return (
    <Drawer open onClose={onClose} width="w-[80rem]" initialFocus="title" returnFocus={returnFocus}>
      <Drawer.Header
        title="Add a probe"
        description="BBUI prepares it. The inventory holds it."
        onClose={onClose}
      />
      <Drawer.Body>
        <div className="@container/probe">
          <div className="grid gap-x-9 gap-y-6 @min-[1100px]/probe:grid-cols-[35rem_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <PackProbeFields
                probe={probe}
                probeError={refusedProbe}
                args={form.args}
                argsError={refusedArgs}
                onProbe={(probe) => change({ probe })}
                onArgs={(args) => change({ args })}
              />
              <WhereFields
                where={where}
                onWhere={(where) => {
                  change({ where });
                  // The field goes, with what was typed in it.
                  setPending(null);
                }}
                groups={{
                  value: form.groups,
                  known: site.map((g) => g.name),
                  accepts: (group) => NAME.test(group) || site.some((g) => g.name === group),
                  invalid: GROUP_REFUSED,
                  onChange: (groups) => change({ groups }),
                  onPending: (now) =>
                    setPending((was) =>
                      was?.text === now?.text && was?.refused === now?.refused ? was : now
                    ),
                }}
                hosts={{
                  value: form.hosts,
                  hint: 'hosts' in picked ? hostsHint(picked.hosts.length) : undefined,
                  error: 'hosts' in picked ? null : picked.error,
                  onChange: (hosts) => change({ hosts }),
                }}
                newGroup={{
                  value: name,
                  // Whatever the site gives: a group of another kind with no block is in no list.
                  hint: 'BBUI cannot see every group of the site: check that this name is free.',
                  error: refusedName,
                  onChange: (name) => change({ name }),
                }}
                texts={texts}
                names={mono}
                failed={
                  groupsError !== null && groupsError.kind !== 'absent'
                    ? {
                        message: groupsError.message,
                        retry: () => {
                          // The answer may change what the lines do: the count is asked again.
                          change({});
                          retry();
                        },
                      }
                    : null
                }
              />
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <div className="flex flex-col gap-3">
                <StepTitle n={3} title="Try it" />
                <p className="text-sm text-(--color-text-secondary)">
                  This site&apos;s Supervision cannot run one probe alone. To try it: put one host
                  in maintenance, add the probe for it, apply the role, then use Probe now. If it
                  fails, take the lines out and apply the role again before you end the maintenance.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <StepTitle n={4} title="Add it to the inventory" />
                {held !== null && (
                  <p className="text-sm wrap-anywhere text-(--color-text-secondary)">{held}</p>
                )}
                {asksCount && (
                  <TypedCount
                    count={reached.length}
                    label={`Type ${reached.length} to see the lines`}
                    hint={`Asked because nothing was tried on these ${countText(reached.length)} hosts.`}
                    value={form.typed}
                    onChange={(typed) => change({ typed })}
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
                      newGroup: where === 'hosts',
                    })}
                    newGroup={where === 'hosts'}
                    names={[...mono, ...replaced.map((r) => r.args)]}
                    onCopy={onCopy}
                  />
                )}
              </div>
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
          <p>
            The whole block is only for a site that does not set{' '}
            <span className="font-mono wrap-anywhere">bluebanquise_supervision_checks</span> yet.
            Where it is set, it would replace every other probe.
          </p>
        </div>
        {/* On a phone the cross of the header is enough. */}
        <Button variant="secondary" className="max-sm:hidden" onClick={onClose}>
          Close
        </Button>
        <CopyButton
          text={wholeBlock(
            entry,
            chosen.map((c) => c.name)
          )}
          label="Copy the whole block"
          variant="secondary"
          disabled={!ready}
          onCopy={(done) =>
            // That one block is not on the page: there is nothing to select.
            !done && several
              ? copied('The browser refused the copy. Copy each block instead.')
              : onCopy(done)
          }
        />
        {!several && (
          <CopyButton
            text={pieces[0]?.copy ?? ''}
            label="Copy the lines"
            disabled={!ready}
            onCopy={onCopy}
          />
        )}
      </Drawer.Footer>
    </Drawer>
  );
}
