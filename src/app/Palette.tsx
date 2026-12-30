import { CommandPalette } from '@sckyzo/cosmos-react';
import {
  Bookmark,
  CirclePause,
  Keyboard,
  List,
  RefreshCw,
  RotateCw,
  Server,
  Settings,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { menuLabel, type NodeActionKey } from '../components/actionAsks';
import { menuItems, type MenuItem } from '../components/actions/menuItems';
import { NodeActionDialogs, type NodeActionRequest } from '../components/actions/NodeActionDialogs';
import { useNodeAction } from '../components/actions/useNodeAction';
import { breakable } from '../components/breakable';
import { listOf } from '../components/table/pageOf';
import { countText } from '../data/clusterSize';
import type { Host, Snapshot } from '../data/model';
import { HOST_LIST, noDataText } from '../data/noData';
import { fold } from '../data/nodeset';
import { statesKnown } from '../data/packs';
import { useSnapshot, useSource } from '../data/source';
import { unitsOf, type Unit } from '../data/units';
import { parseNodeset } from '../data/validate';
import { focusPageHeading } from './focus';
import { keepsFocus } from './routeFocus';
import { PAGES, usePageAccess } from './pages';
import { usePreferences } from './preferencesContext';
import { FILTER_PAGE_LABELS, FILTER_PATHS, filterUrl } from './savedFilters';
import { useRole } from './role';

const selectHosts = (s: Snapshot) => s.hosts;
const selectSources = (s: Snapshot) => s.sources;
const selectSilences = (s: Snapshot) => s.silences;
const selectInventoryRead = (s: Snapshot) => s.reads.inventory;
// Hosts and racks listed for what is typed: enough to pick from, few enough to read.
const HOST_LIMIT = 8;
const RACK_LIMIT = 5;
const HOTKEY = 'mod+k';

/** The node actions the palette offers on a set, in its order, and the words cmdk filters on. */
const SET_ACTIONS: { key: NodeActionKey; icon: LucideIcon; words: string }[] = [
  { key: 'drain', icon: CirclePause, words: 'drain' },
  { key: 'maintStart', icon: Wrench, words: 'start maintenance' },
  { key: 'powerReset', icon: RotateCw, words: 'power reset' },
];

const rackValue = (name: string) => `rack ${name}`;

/** The first racks whose name has the text, "rack" or not before it: those it begins come first. */
function racksNamed(hosts: readonly Host[], text: string): Unit[] {
  const begins = ({ name }: Unit) => Number(name.toLowerCase().startsWith(text));
  return unitsOf(hosts.filter((h) => h.rack !== null))
    .filter(
      ({ name }) =>
        name.toLowerCase().includes(text) || rackValue(name).toLowerCase().startsWith(text)
    )
    .sort((a, b) => begins(b) - begins(a))
    .slice(0, RACK_LIMIT);
}

/**
 * The command palette: the pages, the hosts and the racks that match what is typed, and, for a node
 * set, the actions an operator can run on it. They are the node menus' items, so the palette bypasses no
 * guard: an item that acts on none of the nodes, or that the role may not send, is disabled with
 * why, and an enabled one opens the shared action dialog. An action the source cannot serve is
 * absent. A viewer gets the pages that open for them and nothing else.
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
  const sources = useSnapshot(selectSources);
  const silences = useSnapshot(selectSilences);
  const inventoryRead = useSnapshot(selectInventoryRead);
  // Until a pack has answered, a host has no state to give.
  const answered = useSnapshot(statesKnown);
  const { role, canRead, canAct } = useRole();
  const { can } = useSource();
  const access = usePageAccess();
  const { preferences } = usePreferences();
  const send = useNodeAction();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  // The item picked, held until its dialog closes: a new request would open a new dialog.
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const closeRequest = useCallback(() => setRequest(null), []);

  const byName = new Map(hosts.map((h) => [h.name, h]));
  const text = query.trim().toLowerCase();
  const pages = PAGES.filter(
    (p) => access(p.to) === 'open' && p.label.toLowerCase().includes(text)
  );
  // Settings and Profile are not in PAGES. The sidebar footer and the palette reach Settings, for
  // the admin only; the user menu and the palette reach Profile, for every role.
  const showSettings = access('/settings') === 'open' && 'settings'.includes(text);
  const showProfile = 'profile'.includes(text);
  const showShortcuts = 'keyboard shortcuts help keys ?'.includes(text);
  const matching =
    !canRead || text === '' ? [] : hosts.filter((h) => h.name.includes(text)).slice(0, HOST_LIMIT);
  const racks = !canRead || text === '' ? [] : racksNamed(hosts, text);
  const parsed = canRead
    ? parseNodeset(query, (name) => (byName.has(name) ? null : `Not in the inventory: ${name}`))
    : { error: '' };
  // A filter of a page that does not open here, or not for this role, is left out.
  const saved = preferences.savedFilters.filter((f) => access(FILTER_PATHS[f.page]) === 'open');
  const set = 'hosts' in parsed ? parsed.hosts : null;
  // The set's items as the node menus give them: a parsed set names inventory hosts only.
  const items =
    set === null
      ? []
      : menuItems(
          set.map((name) => byName.get(name)!),
          { role, can, sources, silences }
        );
  // One node gets the host page's menu: Drain only while it is not drained or down, Start
  // maintenance only while it is not in maintenance.
  const offered = SET_ACTIONS.flatMap(({ key, icon, words }) => {
    const item = items.find((i) => i.key === key);
    return item === undefined ? [] : [{ item, icon, words }];
  });

  // Cosmos gives the focus back to what had it when the palette opened, and so does a dialog that
  // an item opens. Two cases are left to the palette.
  // A jump waits until the palette has closed: the leave guard of Settings may stop it with a
  // dialog.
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
  const choose = (item: MenuItem) => {
    close();
    setRequest({ item });
  };

  // The value is what cmdk filters on: the typed set stays in it, so the actions never vanish.
  const valueOf = (what: string) => `${query} ${what}`;

  const setItem = ({ item, icon, words }: (typeof offered)[number]) => (
    <CommandPalette.Item
      key={item.key}
      icon={icon}
      value={valueOf(words)}
      // cmdk skips a disabled item on the arrow keys and never selects it.
      disabled={item.disabled !== null}
      description={item.disabled ?? undefined}
      onSelect={() => choose(item)}
    >
      {item.label}
    </CommandPalette.Item>
  );

  return (
    <>
      <CommandPalette
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
        hotkey={HOTKEY}
      >
        <CommandPalette.Input
          placeholder={canRead ? 'Go to a page or host, or type a node set' : 'Go to a page'}
          value={query}
          onValueChange={setQuery}
          onClose={close}
        />
        <CommandPalette.List>
          <CommandPalette.Empty>
            {canRead && inventoryRead.asOf === null
              ? `No page matches. ${noDataText({ read: inventoryRead, source: HOST_LIST })}`
              : 'Nothing matches.'}
          </CommandPalette.Empty>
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
                  meta={[h.rack, answered ? h.fed : null].filter((m) => m !== null).join(', ')}
                  onSelect={() => go(`/hosts/${h.name}`)}
                >
                  {h.name}
                </CommandPalette.Item>
              ))}
            </CommandPalette.Group>
          )}
          {racks.length > 0 && (
            <CommandPalette.Group heading="Racks">
              {racks.map(({ name, hosts: inRack }) => (
                <CommandPalette.Item
                  key={name}
                  icon={List}
                  // Not the bare name: a host typed in full, or begun, ranks above it.
                  value={rackValue(name)}
                  meta={`${countText(inRack.length)} ${inRack.length === 1 ? 'host' : 'hosts'}`}
                  // A set too long for an address: its row in the list of the racks says the rest.
                  onSelect={() => go(listOf(fold(inRack.map((h) => h.name))) ?? '/hosts?tab=racks')}
                >
                  {name}
                </CommandPalette.Item>
              ))}
            </CommandPalette.Group>
          )}
          {set !== null && (
            <CommandPalette.Group
              value="node set"
              // The caption is drawn in capitals: the set keeps its own case.
              heading={
                <>
                  {`${countText(set.length)} node${set.length > 1 ? 's' : ''}: `}
                  <span className="font-mono wrap-anywhere normal-case">
                    {breakable(fold(set))}
                  </span>
                </>
              }
            >
              {/* The first match of a typed set: a bare Enter changes nothing, it shows the hosts. */}
              <CommandPalette.Item
                icon={List}
                value={valueOf('show these hosts')}
                onSelect={() => go(`/hosts?nodes=${encodeURIComponent(fold(set))}`)}
              >
                Show these hosts
              </CommandPalette.Item>
              {canAct && (
                <CommandPalette.Item
                  icon={RefreshCw}
                  value={valueOf('probe')}
                  onSelect={() => {
                    close();
                    send('probe', set, '');
                  }}
                >
                  {menuLabel('probe')}
                </CommandPalette.Item>
              )}
              {offered.map(setItem)}
            </CommandPalette.Group>
          )}
          {(pages.length > 0 || showSettings || showProfile) && (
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
              {showProfile && (
                <CommandPalette.Item
                  icon={UserRound}
                  value="page Profile"
                  meta="/profile"
                  onSelect={() => go('/profile')}
                >
                  Profile
                </CommandPalette.Item>
              )}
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
        </CommandPalette.List>
      </CommandPalette>
      {/* Opened from the palette, the dialog has no context and its reason starts empty. It gives
          the focus back as the palette does, and to the page heading when nothing had it. */}
      <NodeActionDialogs request={request} context={null} prefill="" onClose={closeRequest} />
    </>
  );
}
