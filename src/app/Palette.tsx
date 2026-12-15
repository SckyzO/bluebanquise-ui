import { CommandPalette, Modal } from '@sckyzo/cosmos-react';
import {
  Bookmark,
  CirclePause,
  Keyboard,
  List,
  RefreshCw,
  RotateCw,
  Server,
  Settings,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  CONFIRM_ASKS,
  DIRECT_ASKS,
  REASON_ASKS,
  actionToast,
  menuLabel,
} from '../components/actionAsks';
import { ReasonDialog } from '../components/ReasonDialog';
import { useRunAction } from '../components/useRunAction';
import type { Snapshot } from '../data/model';
import { fold } from '../data/nodeset';
import { useActions, useSnapshot } from '../data/source';
import { parseNodeset } from '../data/validate';
import { focusIfLost, focusPageHeading } from './focus';
import { keepsFocus } from './routeFocus';
import { PAGES, operatorOnly } from './pages';
import { usePreferences } from './preferencesContext';
import { FILTER_PAGE_LABELS, FILTER_PATHS, filterUrl } from './savedFilters';
import { useRole } from './role';

const selectHosts = (s: Snapshot) => s.hosts;
// Hosts listed for what is typed: enough to pick from, few enough to read.
const HOST_LIMIT = 8;
const HOTKEY = 'mod+k';

type Ask =
  { kind: 'drain' | 'maintStart'; hosts: string[] } | { kind: 'powerReset'; hosts: string[] };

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
  const { pathname } = useLocation();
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

  // Cosmos gives the focus back to what had it when the palette opened, and so does a dialog that
  // an item opens. Two cases are left to the palette.
  // A dialog that opens in the update that closes the palette loses the focus (Cosmos 0.13): the
  // palette's trap pulls it back, then the palette hands it to its opener, behind the dialog. What
  // an item opens waits until the palette has closed, and so does a jump: the leave guard of
  // Settings may stop it with a dialog.
  const afterClose = useRef<(() => void) | null>(null);
  const jumpTo = useRef<string | null>(null);
  useEffect(() => {
    if (open) {
      // A new palette starts with no jump pending, whatever became of the last one.
      jumpTo.current = null;
      return;
    }
    const next = afterClose.current;
    afterClose.current = null;
    next?.();
  }, [open]);
  // A jump to another page gives the focus to its heading once the page is drawn. The palette has
  // closed by then and given the focus back on the page it left, so nothing takes it afterwards.
  // A dialog or the Director that has the focus keeps it.
  useEffect(() => {
    const target = jumpTo.current;
    jumpTo.current = null;
    if (target === pathname && !keepsFocus()) focusPageHeading();
  }, [pathname]);

  // Power reset's confirmation gives the focus back as the reason dialogs do, and when nothing had
  // it before the palette, the page heading takes it as it does after them.
  useEffect(() => (ask?.kind === 'powerReset' ? focusIfLost : undefined), [ask]);

  const close = () => {
    onOpenChange(false);
    setQuery('');
  };
  const go = (to: string) => {
    const target = new URL(to, window.location.href).pathname;
    jumpTo.current = target === pathname ? null : target;
    afterClose.current = () => {
      void navigate(to);
      // A leave guard that stopped the jump has a dialog with the focus by the next frame: the
      // jump is over, and a later change to that page is not it.
      requestAnimationFrame(() => {
        if (keepsFocus()) jumpTo.current = null;
      });
    };
    close();
  };
  const choose = (next: Ask) => {
    afterClose.current = () => setAsk(next);
    close();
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
          placeholder={canAct ? 'Go to a page or host, or type a node set' : 'Go to a page'}
          value={query}
          onValueChange={setQuery}
          onClose={close}
        />
        <CommandPalette.List>
          <CommandPalette.Empty>Nothing matches.</CommandPalette.Empty>
          {/* First, so that Enter on an exact host name opens it; "Show these hosts" is one arrow key away, the node-set actions two. */}
          {matching.length > 0 && (
            <CommandPalette.Group heading="Hosts">
              {matching.map((h) => (
                <CommandPalette.Item
                  key={h.name}
                  icon={Server}
                  // The bare name: cmdk ranks by score, and an exact name scores 1.0, above "<set> probe"
                  // (0.99), so Enter on a typed host opens it whatever the order of the groups.
                  value={h.name}
                  meta={`${h.rack}, ${h.fed}`}
                  onSelect={() => go(`/hosts/${h.name}`)}
                >
                  {h.name}
                </CommandPalette.Item>
              ))}
            </CommandPalette.Group>
          )}
          {set !== null && (
            <CommandPalette.Group
              heading={`${set.length} node${set.length > 1 ? 's' : ''}: ${fold(set)}`}
            >
              {/* The first match of a typed set: a bare Enter changes nothing, it shows the hosts. */}
              <CommandPalette.Item
                icon={List}
                value={valueOf('show these hosts')}
                onSelect={() => go(`/hosts?nodes=${encodeURIComponent(fold(set))}`)}
              >
                Show these hosts
              </CommandPalette.Item>
              <CommandPalette.Item
                icon={RefreshCw}
                value={valueOf('probe')}
                onSelect={() => {
                  close();
                  run(actionToast(DIRECT_ASKS.probe.name, set), () =>
                    DIRECT_ASKS.probe.send(act, set)
                  );
                }}
              >
                {DIRECT_ASKS.probe.name}
              </CommandPalette.Item>
              {slurmSet && (
                <CommandPalette.Item
                  icon={CirclePause}
                  value={valueOf('drain')}
                  onSelect={() => choose({ kind: 'drain', hosts: set })}
                >
                  {menuLabel('drain')}
                </CommandPalette.Item>
              )}
              <CommandPalette.Item
                icon={Wrench}
                value={valueOf('start maintenance')}
                onSelect={() => choose({ kind: 'maintStart', hosts: set })}
              >
                {menuLabel('maintStart')}
              </CommandPalette.Item>
              <CommandPalette.Item
                icon={RotateCw}
                value={valueOf('power reset')}
                onSelect={() => choose({ kind: 'powerReset', hosts: set })}
              >
                {menuLabel('powerReset')}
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
                  afterClose.current = onShowShortcuts;
                  close();
                }}
              >
                Keyboard shortcuts
              </CommandPalette.Item>
            </CommandPalette.Group>
          )}
        </CommandPalette.List>
      </CommandPalette>
      {canAct && ask !== null && ask.kind !== 'powerReset' && (
        <ReasonDialog
          title={REASON_ASKS[ask.kind].title(ask.hosts)}
          text={REASON_ASKS[ask.kind].text}
          label={REASON_ASKS[ask.kind].field}
          max={REASON_ASKS[ask.kind].max}
          noLeadingDash={REASON_ASKS[ask.kind].noLeadingDash}
          intent={REASON_ASKS[ask.kind].danger ? 'danger' : undefined}
          confirmLabel={REASON_ASKS[ask.kind].confirm}
          onClose={() => setAsk(null)}
          onConfirm={(reason) => {
            const { kind, hosts: names } = ask;
            setAsk(null);
            run(actionToast(REASON_ASKS[kind].name, names), () =>
              REASON_ASKS[kind].send(act, names, reason)
            );
          }}
        />
      )}
      {canAct && ask?.kind === 'powerReset' && (
        <Modal.Alert
          open
          intent="danger"
          title={CONFIRM_ASKS.powerReset.title(ask.hosts)}
          message={CONFIRM_ASKS.powerReset.text(ask.hosts)}
          cancelLabel="Cancel"
          labels={{ confirm: CONFIRM_ASKS.powerReset.confirm }}
          onClose={() => setAsk(null)}
          onConfirm={() => {
            const { hosts: names } = ask;
            setAsk(null);
            run(actionToast(CONFIRM_ASKS.powerReset.name, names), () =>
              CONFIRM_ASKS.powerReset.send(act, names)
            );
          }}
        />
      )}
    </>
  );
}
