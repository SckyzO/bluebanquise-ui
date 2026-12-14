import {
  Badge,
  CUSTOMIZER_SECTIONS,
  CommandPaletteTrigger,
  Customizer,
  PageContainer,
  Shell as CosmosShell,
  Sidebar,
  Toaster,
  Topbar,
  UserMenu,
  toast,
} from '@sckyzo/cosmos-react';
import {
  ChartLine,
  Database,
  Eye,
  Flame,
  Search,
  ShieldCheck,
  Settings,
  SlidersHorizontal,
  User,
  BellRing,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router';
import { useConfig, type Config } from '../config';
import { DEFAULT_APPEARANCE } from './appearance';
import { ConfigBanner } from './ConfigBanner';
import { CustomizerContext } from './customizerContext';
import { useDirector } from './directorContext';
import { DirectorHost } from './DirectorHost';
import { Notifications } from './Notifications';
import { useAlertNotifier } from './notify/useAlertNotifier';
import { Palette } from './Palette';
import { PAGES } from './pages';
import { ShortcutsHelp } from './ShortcutsHelp';
import { useGlobalShortcuts } from './shortcuts';
import { THEMES } from './themes';
import { usePreferences } from './preferencesContext';
import { USER, useRole, type Role } from './role';
import { WatchList } from './WatchList';
import type { RouteHandle } from './routes';

// Deep links are out of scope for the POC: each tool shows its target URL in a toast.
// Logs are operator-level, as the Logs page is: a viewer gets no link to them either.
const TOOLS: {
  label: string;
  link: keyof Config['links'];
  icon: LucideIcon;
  operatorOnly: boolean;
}[] = [
  { label: 'Grafana', link: 'grafana', icon: ChartLine, operatorOnly: false },
  { label: 'Alertmanager', link: 'alertmanager', icon: BellRing, operatorOnly: false },
  { label: 'Prometheus', link: 'prometheus', icon: Flame, operatorOnly: false },
  { label: 'Thanos', link: 'thanos', icon: Database, operatorOnly: false },
  { label: 'Loki', link: 'explore', icon: Search, operatorOnly: true },
];

const ROLES: { role: Role; label: string; hint: string; icon: LucideIcon }[] = [
  { role: 'viewer', label: 'Viewer', hint: 'Overview, Hosts and alerts, read only', icon: Eye },
  { role: 'operator', label: 'Operator', hint: 'Every page and action', icon: User },
  {
    role: 'admin',
    label: 'Admin',
    hint: 'Operator, plus the Configuration tab of Settings',
    icon: ShieldCheck,
  },
];

// The frame of NotificationsPanel.Trigger, so the Customize button sits in the same box as the bell
// next to it. Cosmos 0.12.0 has no bordered 40px icon button to reuse: Button stops at 36 and 44px,
// and PageActionIconButton is filled.
const TOPBAR_ICON_BUTTON =
  'focus-visible:focus-indicator h-ctrl-40 w-ctrl-40 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white';

// The Customizer's `layout` section stays out: the app has no top-navigation layout.
const SECTIONS = CUSTOMIZER_SECTIONS.filter((section) => section !== 'layout');

const isActive = (to: string, pathname: string) =>
  to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

// A component of its own: the alerts and hosts the hook reads change on every tick, and that
// re-renders this empty component, not the shell.
function AlertNotifier() {
  useAlertNotifier();
  return null;
}

// Cosmos 0.12 has no skip link. The first tab stop of every page, visible only while it has the
// focus: it moves the focus to the content, past the 20-odd stops of the sidebar and the top bar.
function SkipLink() {
  return (
    <a
      href="#content"
      className="focus-visible:focus-indicator sr-only rounded-lg bg-(--color-bg-elevated) px-4 py-2 text-sm font-medium text-(--color-text-primary) focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2"
      onClick={(e) => {
        e.preventDefault();
        document.getElementById('content')?.focus();
      }}
    >
      Skip to content
    </a>
  );
}

export function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const matches = useMatches();
  const config = useConfig();
  const { role, setRole, canAct } = useRole();
  const { appearance, setAppearance } = usePreferences();
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const customizer = useMemo(() => ({ openCustomizer: () => setCustomizerOpen(true) }), []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const director = useDirector();
  useGlobalShortcuts(() => setHelpOpen(true));

  const { sidebar = 'expanded', container = 'fluid' } = appearance;
  const last = matches.at(-1);
  const title = (last?.handle as RouteHandle | undefined)?.title(last?.params ?? {});

  return (
    <>
      <SkipLink />
      <CosmosShell
        container={container}
        sidebarCollapsed={sidebar === 'collapsed' || sidebar === 'hover'}
        onCollapsedChange={(collapsed) =>
          setAppearance({ ...appearance, sidebar: collapsed ? 'collapsed' : 'expanded' })
        }
        collapseControl={sidebar === 'compact' ? 'sidebar' : 'topbar'}
        topbar={
          <Topbar
            pageTitle={title}
            center={
              <div className="mx-auto w-full max-w-md">
                <CommandPaletteTrigger
                  labels={{ placeholder: 'Search pages and hosts' }}
                  onClick={() => setPaletteOpen(true)}
                />
              </div>
            }
            endActions={
              <>
                <Badge intent="warning" appearance="outline">
                  Simulated cluster
                </Badge>
                <button
                  type="button"
                  aria-label="Customize"
                  className={TOPBAR_ICON_BUTTON}
                  onClick={() => setCustomizerOpen(true)}
                >
                  <SlidersHorizontal aria-hidden className="size-5" />
                </button>
                <Notifications />
                <AlertNotifier />
                <UserMenu>
                  <UserMenu.Trigger name={USER} hideName />
                  <UserMenu.Content width="w-72">
                    <UserMenu.Header name={USER} badge={<Badge size="sm">{role}</Badge>} />
                    <UserMenu.Items>
                      {ROLES.map(({ role: option, label, hint, icon }) => (
                        <UserMenu.Item
                          key={option}
                          icon={icon}
                          aria-current={option === role}
                          onClick={() => setRole(option)}
                        >
                          {label}: {hint}
                        </UserMenu.Item>
                      ))}
                      <UserMenu.Separator />
                      <UserMenu.Item icon={Settings} onClick={() => void navigate('/settings')}>
                        Settings
                      </UserMenu.Item>
                    </UserMenu.Items>
                  </UserMenu.Content>
                </UserMenu>
              </>
            }
          />
        }
        sidebar={
          <Sidebar
            variant={sidebar === 'compact' ? 'compact' : 'default'}
            expandOnHover={sidebar === 'hover' ? 'overlay' : false}
          >
            <Sidebar.Brand
              logo={<span className="text-base font-bold">B</span>}
              title="BlueBanquise"
              subtitle={config.clusterName}
              href="/"
            />
            <Sidebar.Section label="Monitoring">
              {PAGES.filter((page) => canAct || !page.operatorOnly).map(({ label, to, icon }) => (
                <Sidebar.Item
                  key={to}
                  icon={icon}
                  label={label}
                  href={to}
                  active={isActive(to, pathname)}
                />
              ))}
            </Sidebar.Section>
            <WatchList compact={sidebar === 'compact'} />
            <Sidebar.Section label="Tools">
              {TOOLS.filter((tool) => canAct || !tool.operatorOnly).map(({ label, link, icon }) => (
                <Sidebar.Item
                  key={link}
                  icon={icon}
                  label={label}
                  onClick={() => toast(label, { description: `Would open ${config.links[link]}` })}
                />
              ))}
            </Sidebar.Section>
          </Sidebar>
        }
      >
        {/* The target of the skip link: Cosmos's <main> is not ours to give a tabindex. */}
        <div id="content" tabIndex={-1} className="outline-none">
          <PageContainer width="full">
            <ConfigBanner />
            <CustomizerContext value={customizer}>
              <Outlet />
            </CustomizerContext>
          </PageContainer>
        </div>
      </CosmosShell>
      <Customizer
        open={customizerOpen}
        onClose={() => setCustomizerOpen(false)}
        value={appearance}
        onChange={setAppearance}
        defaultValue={DEFAULT_APPEARANCE}
        sections={SECTIONS}
        themes={THEMES}
        variant="sliders"
        help
      />
      <Palette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onShowShortcuts={() => setHelpOpen(true)}
      />
      <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} />
      {director !== null && <DirectorHost director={director} />}
      <Toaster />
    </>
  );
}
