import {
  Badge,
  CUSTOMIZER_SECTIONS,
  CommandPaletteTrigger,
  Customizer,
  IconButton,
  PageContainer,
  Shell as CosmosShell,
  Sidebar,
  Toaster,
  Topbar,
  UserMenu,
} from '@sckyzo/cosmos-react';
import {
  ChartLine,
  Database,
  Eye,
  Flame,
  LogOut,
  Search,
  ShieldCheck,
  Settings,
  UserRound,
  SlidersHorizontal,
  User,
  BellRing,
  type LucideIcon,
} from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router';
import { BatchRunner } from '../components/actions/BatchRunner';
import { useConfig, type Config, type CustomLink } from '../config';
import { SharedNowProvider } from '../pages/overview/nowData';
import { useReportFirstSeen } from '../pages/operations/useReportFirstSeen';
import { useAvatar } from './avatar';
import { DEFAULT_APPEARANCE } from './appearance';
import { ConfigBanner } from './ConfigBanner';
import { CustomizerContext } from './customizerContext';
import { useDirector } from './directorContext';
import { DirectorBadge } from './DirectorBadge';
import { DirectorHost } from './DirectorHost';
import { useDirectorShown } from './useDirectorShown';
import { useLinkIcon } from './linkIcons';
import { Logo } from './Logo';
import { LogOutContext } from './logOutContext';
import { Notifications } from './Notifications';
import { useAlertNotifier } from './notify/useAlertNotifier';
import { Palette } from './Palette';
import { useOpenLink } from './openLink';
import { PAGES, usePageAccess } from './pages';
import { useRouteFocus } from './routeFocus';
import { ShortcutsHelp } from './ShortcutsHelp';
import { SaidContext } from './said';
import { SourceBanner } from './SourceBanner';
import { useGlobalShortcuts } from './shortcuts';
import { THEMES } from './themes';
import { usePortraitOf } from './portraits';
import { usePreferences } from './preferencesContext';
import { useRole, type Role } from './role';
import { useIdentify } from './useIdentify';
import { WatchList } from './WatchList';
import type { RouteHandle } from './routes';

// A tool whose link the site has not set is left out.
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

// A custom link of the Tools, with its icon. A component of its own: useLinkIcon is a hook.
function CustomLinkItem({ link }: { link: CustomLink }) {
  const openLink = useOpenLink();
  return (
    <Sidebar.Item
      icon={useLinkIcon(link.icon)}
      label={link.name}
      onClick={() => openLink(link.name, link.url)}
    />
  );
}

const ROLES: { role: Role; label: string; hint: string; icon: LucideIcon }[] = [
  {
    role: 'viewer',
    label: 'Viewer',
    hint: 'Read only, no Slurm or Logs',
    icon: Eye,
  },
  { role: 'operator', label: 'Operator', hint: 'Every page and action', icon: User },
  {
    role: 'admin',
    label: 'Admin',
    hint: 'Operator, plus Settings',
    icon: ShieldCheck,
  },
];

// The Customizer's `layout` section stays out: the app has no top-navigation layout.
const SECTIONS = CUSTOMIZER_SECTIONS.filter((section) => section !== 'layout');

// From `lg` up, where `main` scrolls and not the window, a page that holds `data-fills-page` is as
// high as `main`, its padding and the banners included, and higher only when it cannot be less.
const FILLED =
  'lg:has-[[data-fills-page]]:flex lg:has-[[data-fills-page]]:h-full lg:has-[[data-fills-page]]:min-h-min lg:has-[[data-fills-page]]:flex-col';

// Every control of the top bar is 40 px high, as IconButton lg. Cosmos has no such size for the search
// nor for the person (cosmos#962): remove both when it has.
const SEARCH_HEIGHT = 'h-ctrl-40! max-sm:w-ctrl-40!';
const PERSON_HEIGHT = 'h-ctrl-40 py-0!';

// What gives way, so that the search stays whole: its shortcut where its text would be cut, and on
// the narrowest phones the arrow of the person and a part of the gaps.
const SHORTCUT_IF_ROOM = '@max-[16.5rem]:[&>kbd]:hidden';
const NO_ARROW =
  'max-[359px]:w-ctrl-40 max-[359px]:justify-center max-[359px]:px-0 max-[359px]:[&>svg]:hidden';

// The search is in the middle of the bar, and its place does not depend on the title, whose length
// changes with the page. The title and the buttons share equally what the search leaves, the
// button that folds the menu and its gap counting with the title when they are there. On a narrow
// bar the buttons take more than their half: the search moves and shrinks, by as much on every page.
// From `lg` up, the title keeps the room of the longest one, "login1 · Inventory".
const SEARCH_IN_THE_MIDDLE = [
  'sm:[&>p]:min-w-24 lg:[&>p]:min-w-44 sm:[&>p]:flex-[1_1_0%]',
  'sm:[&>p+div]:flex-[0_1_28rem]',
  'sm:[&>div:last-child]:flex-[1_0_0%]',
  'sm:[&:has(>button)>div:last-child]:basis-[calc(var(--spacing-ctrl-40)+--spacing(3))]',
  'sm:[&>div:last-child]:min-w-max [&>div:last-child]:justify-end',
].join(' ');

const isActive = (to: string, pathname: string) =>
  to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

// A component of its own: the alerts and hosts the hook reads change on every tick, and that
// re-renders this empty component, not the shell.
function AlertNotifier() {
  useAlertNotifier();
  return null;
}

// Keeps the first-seen times whatever page is open, for who can write in the store.
function FirstSeenReporter() {
  useReportFirstSeen();
  return null;
}

export function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const matches = useMatches();
  const config = useConfig();
  const { user, role, setRole, canRead } = useRole();
  const access = usePageAccess();
  const logOut = useContext(LogOutContext);
  const avatar = useAvatar();
  const portraitOf = usePortraitOf();
  const { appearance, setAppearance } = usePreferences();
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const customizer = useMemo(() => ({ openCustomizer: () => setCustomizerOpen(true) }), []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [said] = useState(() => new Set<string>());
  const director = useDirector();
  const [directorShown, toggleDirector] = useDirectorShown();
  const directorBadge = useRef<HTMLButtonElement>(null);
  const openLink = useOpenLink();
  useIdentify();
  useGlobalShortcuts(() => setHelpOpen(true));
  useRouteFocus();

  const { sidebar = 'expanded', container = 'fluid' } = appearance;
  const tools = TOOLS.flatMap(({ operatorOnly, link, ...tool }) => {
    const url = config.links[link];
    return url !== null && (canRead || !operatorOnly) ? [{ ...tool, url }] : [];
  });
  const customLinks = config.customLinks.filter((custom) => canRead || !custom.operatorsOnly);
  const last = matches.at(-1);
  const title =
    access(last?.pathname ?? '') === 'absent'
      ? 'Not found'
      : (last?.handle as RouteHandle | undefined)?.title(last?.params ?? {});

  // The batches of a power change wrap the pages and the palette: a page change stops none.
  return (
    <BatchRunner>
      <SharedNowProvider>
        <CosmosShell
          container={container}
          sidebarCollapsed={sidebar === 'collapsed' || sidebar === 'hover'}
          onCollapsedChange={(collapsed) =>
            setAppearance({ ...appearance, sidebar: collapsed ? 'collapsed' : 'expanded' })
          }
          collapseControl={sidebar === 'compact' ? 'sidebar' : 'topbar'}
          topbar={
            <Topbar
              className={`max-[359px]:gap-2 max-sm:px-3 ${SEARCH_IN_THE_MIDDLE}`}
              pageTitle={title}
              center={
                <div className="@container mx-auto w-full max-w-md">
                  <CommandPaletteTrigger
                    className={`${SEARCH_HEIGHT} ${SHORTCUT_IF_ROOM}`}
                    labels={{ placeholder: 'Search pages and hosts' }}
                    onClick={() => setPaletteOpen(true)}
                  />
                </div>
              }
              endActions={
                <>
                  {director !== null && (
                    <DirectorBadge
                      ref={directorBadge}
                      shown={directorShown}
                      onToggle={toggleDirector}
                    />
                  )}
                  <IconButton
                    variant="outline"
                    size="lg"
                    aria-label="Customize"
                    tooltip
                    onClick={() => setCustomizerOpen(true)}
                  >
                    <SlidersHorizontal aria-hidden />
                  </IconButton>
                  <Notifications />
                  <AlertNotifier />
                  <UserMenu>
                    <UserMenu.Trigger
                      name={user}
                      avatarSrc={avatar ?? portraitOf(user)}
                      hideName
                      className={`${PERSON_HEIGHT} ${NO_ARROW}`}
                    />
                    <UserMenu.Content width="w-72">
                      <UserMenu.Header
                        name={user}
                        avatarSrc={avatar ?? portraitOf(user)}
                        badge={<Badge size="sm">{role}</Badge>}
                      />
                      <UserMenu.Items>
                        {setRole === null && director === null && (
                          <div className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300">
                            Signed in as {user} ({role})
                            <p className="mt-1 text-xs text-(--color-text-muted)">
                              Log out also logs you out of the packs.
                            </p>
                          </div>
                        )}
                        {setRole !== null &&
                          ROLES.map(({ role: option, label, hint, icon }) => (
                            <UserMenu.Item
                              key={option}
                              icon={icon}
                              aria-current={option === role}
                              onClick={() => setRole(option)}
                            >
                              {label}: {hint}
                            </UserMenu.Item>
                          ))}
                        {(setRole !== null || director === null) && <UserMenu.Separator />}
                        <UserMenu.Item icon={UserRound} onClick={() => void navigate('/profile')}>
                          Profile
                        </UserMenu.Item>
                        {logOut !== null && (
                          <UserMenu.Item icon={LogOut} onClick={() => void logOut()}>
                            Log out
                          </UserMenu.Item>
                        )}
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
              footer={
                access('/settings') === 'open' ? (
                  <Sidebar.Item
                    icon={Settings}
                    label="Settings"
                    href="/settings"
                    active={isActive('/settings', pathname)}
                  />
                ) : undefined
              }
            >
              <Sidebar.Brand
                logo={<Logo />}
                logoStyle="none"
                title="BlueBanquise UI"
                subtitle={config.clusterName}
                href="/"
              />
              <Sidebar.Section label="Monitoring">
                {PAGES.filter(({ to }) => access(to) === 'open').map(({ label, to, icon }) => (
                  <Sidebar.Item
                    key={to}
                    icon={icon}
                    label={label}
                    href={to}
                    active={isActive(to, pathname)}
                  />
                ))}
              </Sidebar.Section>
              <WatchList
                compact={sidebar === 'compact'}
                rail={sidebar === 'collapsed' || sidebar === 'hover'}
              />
              {tools.length + customLinks.length > 0 && (
                <Sidebar.Section label="Tools">
                  {tools.map(({ label, icon, url }) => (
                    <Sidebar.Item
                      key={label}
                      icon={icon}
                      label={label}
                      onClick={() => openLink(label, url)}
                    />
                  ))}
                  {customLinks.map((custom, index) => (
                    <CustomLinkItem key={`custom-${index}`} link={custom} />
                  ))}
                </Sidebar.Section>
              )}
            </Sidebar>
          }
        >
          <PageContainer width="full" className={FILLED}>
            <ConfigBanner />
            <SaidContext value={said}>
              {/* The Overview has it under its title. */}
              {pathname !== '/' && <SourceBanner className="mb-4" />}
              <CustomizerContext value={customizer}>
                <Outlet />
              </CustomizerContext>
            </SaidContext>
          </PageContainer>
        </CosmosShell>
      </SharedNowProvider>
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
      <FirstSeenReporter />
      {director !== null && (
        <DirectorHost
          director={director}
          shown={directorShown}
          onToggle={toggleDirector}
          badge={directorBadge}
        />
      )}
      <Toaster />
    </BatchRunner>
  );
}
