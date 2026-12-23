import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { withParams } from '../app/withParams';
import { SavedFilters } from '../components/SavedFilters';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { GroupsTab } from './hosts/GroupsTab';
import { hostsInStates, inInventory, parseNodesParam, parseStates } from './hosts/hostRows';
import { HostsTab } from './hosts/HostsTab';
import { useProbeGroups } from './hosts/useProbeGroups';
import { defineTabs } from './tabParam';

const TABS = defineTabs(['hosts', 'groups']);

const selectHosts = (s: Snapshot) => s.hosts;

/**
 * Every host of the cluster and, in a second tab, the inventory groups that have a
 * block in `bluebanquise_supervision_checks`.
 * The `state` parameter holds the picked federated states (the watch list links here with the
 * states that need a look), `group` the inventory group whose hosts are listed. A viewer gets the
 * list, which says no more than the map, but may not read the groups: no tabs, and `tab` and
 * `group` do nothing.
 */
export function Hosts() {
  const hosts = useSnapshot(selectHosts);
  const { canRead } = useRole();
  const [params, setParams] = useSearchParams();
  const { groups, error, retry } = useProbeGroups(canRead);
  const tab = TABS.of(canRead ? params.get('tab') : null);
  const group = (canRead && params.get('group')) || null;
  const stateParam = params.get('state');
  const states = useMemo(() => parseStates(stateParam), [stateParam]);
  const nodeParam = params.get('nodes');
  const names = useMemo(() => parseNodesParam(nodeParam), [nodeParam]);
  const nodes = useMemo(
    () => inInventory(names, new Set(hosts.map((h) => h.name))),
    [names, hosts]
  );
  // Null until the groups say who is in the group; a group they do not know has no host.
  const shown = useMemo(() => {
    if (group === null) return hostsInStates(hosts, states, nodes);
    if (groups === null) return null;
    const members = new Set(groups.find((g) => g.name === group)?.hosts);
    return hostsInStates(hosts, states, nodes, members);
  }, [hosts, states, nodes, group, groups]);

  // Hosts, the first tab, has no parameter. A tab change replaces the entry, as on Operations.
  const setTab = (next: string) =>
    setParams(
      (current) =>
        withParams(
          current,
          ['tab'],
          new URLSearchParams(TABS.of(next) === TABS.keys[0] ? {} : { tab: next })
        ),
      { replace: true }
    );

  const total = hosts.length;
  const attention = hosts.filter((h) => h.fed !== 'ok').length;
  const filtered = states.size > 0 || nodes !== null;
  // The filters are the Hosts tab's: over the groups, the header counts the whole cluster. With a
  // group, the tab writes the count beside the group's tag.
  const count =
    tab === 'hosts' && filtered && group === null && shown !== null
      ? `${shown.length} of ${total} hosts`
      : `${total} hosts`;
  const description = `${count}, ${attention} need a look${
    canRead ? '' : '. Host pages need the operator level, as in the BlueBanquise packs.'
  }`;

  const hostsTab = (
    <HostsTab
      hosts={hosts}
      shown={shown}
      states={states}
      group={group}
      nodes={nodes}
      error={group === null ? null : error}
      onRetry={retry}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Hosts"
        description={description}
        actions={<SavedFilters page="hosts" />}
      />
      {canRead ? (
        <Tabs value={tab} onChange={setTab}>
          <Tabs.List>
            <Tabs.Trigger value="hosts" badge={total}>
              Hosts
            </Tabs.Trigger>
            <Tabs.Trigger value="groups" badge={groups?.length}>
              Groups
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Panel value="hosts">{hostsTab}</Tabs.Panel>
          <Tabs.Panel value="groups">
            <GroupsTab groups={groups} error={error} onRetry={retry} />
          </Tabs.Panel>
        </Tabs>
      ) : (
        hostsTab
      )}
    </div>
  );
}
