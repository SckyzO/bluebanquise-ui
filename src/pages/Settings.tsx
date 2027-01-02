import { AlertBanner, Tabs } from '@sckyzo/cosmos-react';
import { Database, Gauge, LayoutGrid, PanelsTopLeft, Settings2 } from 'lucide-react';
import type { ElementType } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useConfigOverrides } from '../app/configOverridesContext';
import { usePageAccess } from '../app/pages';
import { useRole } from '../app/role';
import { FormPage } from './settings/FormPage';
import { LeaveGuard } from './settings/LeaveGuard';
import { ReadOnlySettings } from './settings/ReadOnlySettings';
import { SaveBar } from './settings/SaveBar';
import { SettingsForm } from './settings/SettingsForm';
import {
  SETTINGS_TABS,
  SETTINGS_TAB_LABELS,
  settingsRedirect,
  tabOfField,
  type SettingsTab,
} from './settings/settingsTabs';
import { useConfigDraft } from './settings/useConfigDraft';
import { useSaveSession } from './settings/useSaveSession';
import { useTabParam } from './tabParam';
import { PageHead } from '../components/PageHead';
import { PageFrame } from '../components/PageFrame';

const TAB_ICONS: Record<SettingsTab, ElementType> = {
  general: Settings2,
  pages: PanelsTopLeft,
  'node-map': LayoutGrid,
  operations: Gauge,
  data: Database,
};

/** The site configuration, for the admin: a form in the demo, read only on a live site. */
export function Settings() {
  const { editable } = useConfigOverrides();
  const access = usePageAccess();
  if (editable) return <EditableSettings />;
  return access('/settings') === 'open' ? <ReadOnlySettings /> : <Navigate to="/profile" replace />;
}

/**
 * Five tabs over one draft, which lives here so that a tab switch keeps it. An old link lands on
 * its tab, and anyone but the admin lands on Profile.
 */
function EditableSettings() {
  const { role } = useRole();
  const { search, hash } = useLocation();
  const [tab, setTab] = useTabParam(SETTINGS_TABS);
  // Above the gate, so the draft belongs to the page and not to the form that the gate unmounts.
  // A switch away from admin with a draft asks first (LeaveGuard); Discard drops it.
  const configDraft = useConfigDraft();
  const { dirty, discard } = configDraft;
  const redirect = settingsRedirect(search, hash);
  // An old link lands on its tab; anyone but the admin lands on Profile.
  const away = redirect ?? (role === 'admin' ? null : '/profile');
  return (
    <>
      {/* Always first, so it stays mounted through a redirect, and knows the draft is gone when
          Discard lets a role switch through. */}
      <LeaveGuard dirty={dirty} tabs={SETTINGS_TABS} onDiscard={discard} />
      {away !== null ? (
        <Navigate to={away} replace />
      ) : (
        <SettingsPage tab={tab} setTab={setTab} configDraft={configDraft} />
      )}
    </>
  );
}

function SettingsPage({
  tab,
  setTab,
  configDraft,
}: {
  tab: SettingsTab;
  setTab: (next: SettingsTab) => void;
  configDraft: ReturnType<typeof useConfigDraft>;
}) {
  const { changed, changeCount } = configDraft;
  const changedTabs = SETTINGS_TABS.keys.filter((key) =>
    changed.some((f) => tabOfField(f) === key)
  );
  const wide = tab === 'node-map';
  const session = useSaveSession(configDraft, tab, setTab);
  return (
    <FormPage wide={wide}>
      <PageFrame>
        <PageHead
          title="Settings"
          description="The site configuration, for everyone who uses this UI"
        />
        <Tabs value={tab} onChange={(next) => setTab(SETTINGS_TABS.of(next))}>
          <Tabs.List>
            {SETTINGS_TABS.keys.map((key) => (
              <Tabs.Trigger
                key={key}
                value={key}
                icon={TAB_ICONS[key]}
                dirty={changedTabs.includes(key)}
              >
                {SETTINGS_TAB_LABELS[key]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {/* 20 px above, as under the tabs, which leave the same below it. */}
          <AlertBanner intent="warning" className="mt-5">
            Demo. Changes are saved in this browser only. A real deployment reads{' '}
            <code>config.json</code>, so download it when you are done.
          </AlertBanner>
          <SettingsForm configDraft={configDraft} session={session} />
          {changed.length > 0 && (
            <SaveBar
              wide={wide}
              changes={changeCount}
              tabs={changedTabs.map((key) => SETTINGS_TAB_LABELS[key])}
              reason={session.reason}
              lastUsed={session.lastUsed}
              drawer={session.drawer}
              onSave={session.onSave}
              onDiscard={session.onDiscard}
            />
          )}
        </Tabs>
      </PageFrame>
    </FormPage>
  );
}
