import { CommandPalette, Modal } from '@sckyzo/cosmos-react';
import {
  Bookmark,
  CirclePause,
  Keyboard,
  RefreshCw,
  RotateCw,
  Server,
  Settings,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ReasonDialog } from '../components/ReasonDialog';
import { useRunAction } from '../components/useRunAction';
import type { Snapshot } from '../data/model';
import { fold } from '../data/nodeset';
import { useActions, useSnapshot } from '../data/source';
import { SUPERVISION_MAX, drainReasonMax, parseNodeset } from '../data/validate';
import { PAGES } from './pages';
import { usePreferences } from './preferencesContext';
import { FILTER_PAGE_LABELS, FILTER_PATHS, filterUrl } from './savedFilters';
import { USER, useRole } from './role';

const selectHosts = (s: Snapshot) => s.hosts;
const operatorOnly = (to: string) => PAGES.find((p) => p.to === to)?.operatorOnly === true;
// Hosts listed for what is typed: enough to pick from, few enough to read.
const HOST_LIMIT = 8;
const HOTKEY = 'mod+k';

type Ask = { kind: 'drain' | 'maintStart'; hosts: string[] } | { kind: 'reset'; hosts: string[] };

/**
 * The command palette: the pages, the hosts that match what is typed, and, for a node set, the
 * actions an operator can run on it. A viewer gets the pages that open for them and nothing else.
 */
export function Palette({
  open,
  onOpenChange,
  onShowShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShowShortcuts: () => void;
}) {
  const hosts = useSnapshot(selectHosts);
  const { canAct } = useRole();
  const { preferences } = usePreferences();
  const act = useActions();
  const run = useRunAction();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);

  const byName = new Map(hosts.map((h) => [h.name, h]));
  const text = query.trim().toLowerCase();
  const pages = PAGES.filter(
    (p) => (canAct || !p.operatorOnly) && p.label.toLowerCase().includes(text)
  );
  // Settings is not in PAGES: the sidebar stays as it is, the palette and the user menu reach it.
  const showSettings = 'settings'.includes(text);
  const showShortcuts = 'keyboard shortcuts help keys ?'.includes(text);
  const matching =
    !canAct || text === '' ? [] : hosts.filter((h) => h.name.includes(text)).slice(0, HOST_LIMIT);
  const parsed = canAct
    ? parseNodeset(query, (name) => (byName.has(name) ? null : `Not in the inventory: ${name}`))
    : { error: '' };
  // A filter of a page this role cannot open is left out.
  const saved = preferences.savedFilters.filter(
    (f) => canAct || !operatorOnly(FILTER_PATHS[f.page])
  );
  const set = 'hosts' in parsed ? parsed.hosts : null;
  const slurmSet = set !== null && set.every((name) => byName.get(name)?.slurm !== null);

  const close = () => {
    onOpenChange(false);
    setQuery('');
  };
  const go = (to: string) => {
    close();
    void navigate(to);
  };
  const choose = (next: Ask) => {
    close();
    setAsk(next);
  };

  // The value is what cmdk filters on: the typed set stays in it, so the actions never vanish.
  const valueOf = (what: string) => `${query} ${what}`;

  return (
    <>
      <CommandPalette
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
        hotkey={HOTKEY}
      >
        <CommandPalette.Input
          placeholder={canAct ? 'Go to a page or host, or type a node set…' : 'Go to a page…'}
          value={query}
          onValueChange={setQuery}
          onClose={close}
        />
        <CommandPalette.List>
          <CommandPalette.Empty>Nothing matches.</CommandPalette.Empty>
          {set !== null && (
            <CommandPalette.Group
              heading={`${set.length} node${set.length > 1 ? 's' : ''}: ${fold(set)}`}
            >
              <CommandPalette.Item
                icon={RefreshCw}
                value={valueOf('probe')}
                onSelect={() => {
                  close();
                  run(`Probe ${fold(set)}`, () => act.probe(set, USER));
                }}
              >
                Probe
              </CommandPalette.Item>
              {slurmSet && (
                <CommandPalette.Item
                  icon={CirclePause}
                  value={valueOf('drain')}
                  onSelect={() => choose({ kind: 'drain', hosts: set })}
                >
                  Drain…
                </CommandPalette.Item>
              )}
              <CommandPalette.Item
                icon={Wrench}
                value={valueOf('start maintenance')}
                onSelect={() => choose({ kind: 'maintStart', hosts: set })}
              >
                Start maintenance…
              </CommandPalette.Item>
              <CommandPalette.Item
                icon={RotateCw}
                value={valueOf('power reset')}
                onSelect={() => choose({ kind: 'reset', hosts: set })}
              >
                Power reset…
              </CommandPalette.Item>
            </CommandPalette.Group>
          )}
          {(pages.length > 0 || showSettings) && (
            <CommandPalette.Group heading="Pages">
              {pages.map(({ label, to, icon }) => (
                <CommandPalette.Item
                  key={to}
                  icon={icon}
                  value={`page ${label}`}
                  meta={to}
                  onSelect={() => go(to)}
                >
                  {label}
                </CommandPalette.Item>
              ))}
              {showSettings && (
                <CommandPalette.Item
                  icon={Settings}
                  value="page Settings"
                  meta="/settings"
                  onSelect={() => go('/settings')}
                >
                  Settings
                </CommandPalette.Item>
              )}
            </CommandPalette.Group>
          )}
          {saved.length > 0 && (
            <CommandPalette.Group heading="Saved filters">
              {saved.map((f) => (
                <CommandPalette.Item
                  key={f.id}
                  icon={Bookmark}
                  value={`saved filter ${f.name} ${FILTER_PAGE_LABELS[f.page]}`}
                  meta={FILTER_PAGE_LABELS[f.page]}
                  onSelect={() => go(filterUrl(f))}
                >
                  {f.name}
                </CommandPalette.Item>
              ))}
            </CommandPalette.Group>
          )}
          {showShortcuts && (
            <CommandPalette.Group heading="Help">
              <CommandPalette.Item
                icon={Keyboard}
                value="help Keyboard shortcuts keys ?"
                onSelect={() => {
                  close();
                  onShowShortcuts();
                }}
              >
                Keyboard shortcuts
              </CommandPalette.Item>
            </CommandPalette.Group>
          )}
          {matching.length > 0 && (
            <CommandPalette.Group heading="Hosts">
              {matching.map((h) => (
                <CommandPalette.Item
                  key={h.name}
                  icon={Server}
                  value={`host ${h.name}`}
                  meta={`${h.rack} · ${h.fed}`}
                  onSelect={() => go(`/hosts/${h.name}`)}
                >
                  {h.name}
                </CommandPalette.Item>
              ))}
            </CommandPalette.Group>
          )}
        </CommandPalette.List>
      </CommandPalette>
      {canAct && ask !== null && ask.kind !== 'reset' && (
        <ReasonDialog
          title={`${ask.kind === 'drain' ? 'Drain' : 'Start maintenance on'} ${fold(ask.hosts)}`}
          text={
            ask.kind === 'drain'
              ? `Running jobs finish, no new job starts. Slurm records the reason as "[${USER}] <reason>".`
              : 'The probe loop skips hosts in maintenance: no event and no action until it ends.'
          }
          max={ask.kind === 'drain' ? drainReasonMax(USER) : SUPERVISION_MAX}
          noLeadingDash={ask.kind === 'drain'}
          intent={ask.kind === 'drain' ? 'danger' : undefined}
          confirmLabel={ask.kind === 'drain' ? 'Drain' : 'Start maintenance'}
          onClose={() => setAsk(null)}
          onConfirm={(reason) => {
            const { kind, hosts: names } = ask;
            setAsk(null);
            run(
              kind === 'drain' ? `Drain ${fold(names)}` : `Start maintenance ${fold(names)}`,
              () =>
                kind === 'drain'
                  ? act.drain(names, reason, USER)
                  : act.maintStart(names, reason, USER)
            );
          }}
        />
      )}
      {canAct && ask?.kind === 'reset' && (
        <Modal.Alert
          open
          intent="danger"
          title={`Power reset ${fold(ask.hosts)}?`}
          message={`Running jobs on ${ask.hosts.length > 1 ? 'them' : 'it'} are killed. Operation runs bluebanquise-power ${fold(ask.hosts)} power reset.`}
          cancelLabel="Cancel"
          labels={{ confirm: 'Reset' }}
          onClose={() => setAsk(null)}
          onConfirm={() => {
            const { hosts: names } = ask;
            setAsk(null);
            run(`Power reset ${fold(names)}`, () => act.power(names, 'reset', USER));
          }}
        />
      )}
    </>
  );
}
