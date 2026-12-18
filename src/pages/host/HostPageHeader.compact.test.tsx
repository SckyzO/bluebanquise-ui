import { cleanup, render, screen, within } from '@testing-library/react';
import { useCallback, useMemo } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { RoleContext } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { ConfigContext, DEFAULT_CONFIG, useConfig } from '../../config';
import type { Snapshot } from '../../data/model';
import { DataSourceProvider, useHostDetail, useSnapshot } from '../../data/source';
import { verdictOf } from '../../data/verdict';
import { createSimulatorSource } from '../../sim';
import { HostPageHeader } from './HostPageHeader';
import { createJobsOn } from './jobsOn';
import type { HostSection } from './sections';

afterEach(cleanup);

const selectSources = (s: Snapshot) => s.sources;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectNow = (s: Snapshot) => s.now;

function Page({ name, section }: { name: string; section: HostSection }) {
  const detail = useHostDetail(name)!;
  const sources = useSnapshot(selectSources);
  const all = useSnapshot(selectAlerts);
  const own = all.filter((a) => a.host === name);
  const now = useSnapshot(selectNow);
  const jobsOn = useMemo(() => createJobsOn(), []);
  const jobs = useSnapshot(
    useCallback((s: Snapshot) => jobsOn(s.jobs.running, name), [jobsOn, name])
  );
  const { hosts } = useConfig();
  const timeZone = useTimeZone();
  const input = { detail, sources, alerts: own, events: [], now };
  const verdict = verdictOf(input, jobs, hosts.verdictColor, (t) => formatWhen(t, now, timeZone));
  return (
    <HostPageHeader
      input={input}
      verdict={verdict}
      paused={false}
      onPaused={() => {}}
      onOpen={() => {}}
      onAction={() => {}}
      section={section}
      next={<p data-testid="next">The next line</p>}
    />
  );
}

function mount(section: HostSection, url: string) {
  render(
    <ConfigContext value={{ config: DEFAULT_CONFIG, warning: null }}>
      <DataSourceProvider source={createSimulatorSource()}>
        <MemoryRouter initialEntries={[url]}>
          <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
            <BatchRunner>
              <Page name="c017" section={section} />
            </BatchRunner>
          </RoleContext>
        </MemoryRouter>
      </DataSourceProvider>
    </ConfigContext>
  );
}

describe('HostPageHeader, compact', () => {
  it('on a sub-page: the crumbs, the name, the verdict badge, the claim, then the next line', () => {
    mount('logs', '/hosts/c017/logs?range=6h');
    const crumbs = within(screen.getByRole('navigation', { name: /breadcrumb/i }));
    expect(crumbs.getByRole('link', { name: 'Hosts' })).toHaveAttribute('href', '/hosts');
    expect(crumbs.getByRole('link', { name: 'c017' })).toHaveAttribute(
      'href',
      '/hosts/c017?range=6h'
    );
    expect(crumbs.getByText('Logs').closest('[aria-current]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
    const badge = screen.getByText('Out of production: 2 to fix');
    // Cosmos's Badge draws its intent as classes, on the element that holds the text.
    expect(badge.parentElement).toHaveClass('bg-amber-100', 'text-amber-700');
    const claim = screen.getByText(/^mlefevre is on it since/);
    const next = screen.getByTestId('next');
    expect(claim.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/^Kernel errors \(dmesg\) failed/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open in Grafana' })).toBeNull();
    expect(screen.queryByText('Open in')).toBeNull();
    expect(screen.queryByText(/rack r01/)).toBeNull();
    // The controls stay.
    expect(screen.getByRole('button', { name: 'Probe now' })).toBeInTheDocument();
  });

  it('on the Overview: the four rows are back, the next node is a fifth row', () => {
    mount('overview', '/hosts/c017');
    expect(screen.getByText(/^Kernel errors \(dmesg\) failed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open in Grafana' })).toBeInTheDocument();
    expect(screen.getByTestId('next')).toBeInTheDocument();
  });
});
