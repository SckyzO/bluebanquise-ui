// The whole chain, from the answers of a live site to the page.
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, type DataSource } from '../data/source';
import error422 from '../live/fixtures/error-422.json';
import {
  ALERTS,
  cut,
  down,
  HOSTS,
  json,
  liveSite,
  PENDING,
  RANGE,
  refuse,
  SILENCES,
  type Answer,
} from '../live/fixtures/site';
import { BOARD } from '../live/fixtures/store';
import { AllocatedProvider } from '../pages/overview/allocated';
import { LoadCard } from '../pages/overview/LoadCard';
import { OverviewChoicesProvider } from '../pages/overview/overviewChoices';
import { serviceRow, servicesWord } from '../pages/overview/fixtures/services';
import { ServicesLine } from '../pages/overview/ServicesLine';
import { createSimulatorSource } from '../sim';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleProvider } from './RoleProvider';
import type { Session } from './session';
import { SourceBanner } from './SourceBanner';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

function mount(source: DataSource, session: Session | null) {
  render(
    <PreferencesProvider>
      <DataSourceProvider source={source}>
        <RoleProvider session={session}>
          <MemoryRouter>
            <div data-testid="banner">
              <SourceBanner />
            </div>
            <ServicesLine />
            <OverviewChoicesProvider>
              <AllocatedProvider>
                <LoadCard />
              </AllocatedProvider>
            </OverviewChoicesProvider>
          </MemoryRouter>
        </RoleProvider>
      </DataSourceProvider>
    </PreferencesProvider>
  );
}

/**
 * A live site on screen, with `first` among its first answers. Its reader is a viewer, who has five
 * services: Loki is for operators.
 */
async function opened(first: Record<string, Answer> = {}) {
  const site = liveSite();
  Object.assign(site.answers, { [RANGE]: () => json(error422, 422) }, first);
  mount(site.source, site.session);
  await pass(SECOND);
  return site;
}

const banner = () => screen.getByTestId('banner');
const LOST = 'No charts, no CPU and GPU numbers, and no new alert can fire.';

describe('the banner of the sources', () => {
  it('takes no place while the sources answer', async () => {
    await opened();
    expect(banner()).toBeEmptyDOMElement();
  });

  it('takes no place in the demo', async () => {
    mount(createSimulatorSource(), null);
    await pass(5 * SECOND);
    expect(banner()).toBeEmptyDOMElement();
  });

  it('comes with the second failure, together with the words of the source, and not before', async () => {
    const { answers } = await opened();
    expect(servicesWord()).toHaveTextContent('5 services OK');
    answers[PENDING] = down;
    // Its first failure is 15 s after its first answer.
    await pass(16 * SECOND);
    expect(banner()).toBeEmptyDOMElement();
    expect(servicesWord()).toHaveTextContent('5 services OK');
    const unknown = () => servicesWord().textContent === '4 of 5 services OK';
    for (let s = 0; s < 20; s++) {
      await pass(SECOND);
      expect(unknown()).toBe(banner().childElementCount > 0);
    }
    expect(banner()).toHaveTextContent(
      new RegExp(`^Prometheus has not answered for \\d\\d seconds\\. ${LOST}The 4 others answer$`)
    );
    expect(serviceRow('Prometheus')).toHaveTextContent(/down, \d\d s.*The tool does not answer\.$/);
    answers[PENDING] = () => json({ status: 'success', data: { alerts: [] } });
    await pass(16 * SECOND);
    expect(banner()).toBeEmptyDOMElement();
  });

  it('has a line for each, and promises no data that never came', async () => {
    await opened({ [HOSTS]: down, [ALERTS]: down, [SILENCES]: down });
    // The host list is read again 30 s after its failure.
    await pass(39 * SECOND);
    expect(banner()).toHaveTextContent(
      /^The cluster's host list has not answered for (39|40) seconds\. No data from it yet\.Alertmanager has not answered for (39|40) seconds\. No data from it yet\.The 4 others answer$/
    );
    expect(within(banner()).getAllByRole('alert')).toHaveLength(2);
    expect(serviceRow('Alertmanager')).toHaveTextContent(/down, \d+ s/);
  });

  it('does not call silent a source whose answers cannot be read, as its line says', async () => {
    const { answers } = await opened();
    answers[PENDING] = () => new Response('<!doctype html><title>Sign in</title>');
    await pass(40 * SECOND);
    expect(banner()).toHaveTextContent(
      /^Prometheus has given no answer BBUI can read for \d\d seconds\. No charts/
    );
    expect(serviceRow('Prometheus')).toHaveTextContent(
      /Prometheus answered something BBUI cannot read\.$/
    );
  });

  it('says that the host list refuses a good login, and not that it is silent', async () => {
    await opened({ [HOSTS]: refuse });
    expect(banner()).toHaveTextContent(
      /^The cluster's host list refused a login that BBUI accepts\. No data from it yet\.$/
    );
    expect(within(banner()).getByRole('alert')).toHaveTextContent(/BBUI accepts\.$/);
  });

  it('announces what is quiet once, not each second of it', async () => {
    await opened({ [PENDING]: down });
    await pass(20 * SECOND);
    const said = within(banner()).getByRole('alert');
    expect(said).toHaveTextContent(/^Prometheus has not answered$/);
    await pass(10 * SECOND);
    expect(within(banner()).getByRole('alert')).toBe(said);
    expect(said).toHaveTextContent(/^Prometheus has not answered$/);
  });

  it('announces that BBUI itself does not answer once, and blames nothing else', async () => {
    const { answers, login } = await opened();
    const before = { ...answers };
    for (const url of [...Object.keys(answers), BOARD]) answers[url] = cut;
    login(() => Promise.resolve('unknown'));
    for (let s = 0; s < 30 && banner().childElementCount === 0; s++) await pass(SECOND);
    const said = within(banner()).getByRole('alert');
    expect(said).toHaveTextContent(/^BBUI has not answered$/);
    await pass(5 * MINUTE);
    expect(banner()).toHaveTextContent(
      /^BBUI has not answered for 5 minutes\. The page shows what it read before, and nothing can be saved\.$/
    );
    expect(within(banner()).getByRole('alert')).toBe(said);
    expect(servicesWord()).toHaveTextContent('Services not known');
    delete answers[BOARD];
    Object.assign(answers, before);
    login(() => Promise.resolve('accepted'));
    for (let s = 0; s < 60; s++) {
      await pass(SECOND);
      if (!banner().textContent.startsWith('BBUI')) expect(banner()).toBeEmptyDOMElement();
    }
    expect(banner()).toBeEmptyDOMElement();
  });

  it('says that the login is refused and nothing else, and the site is asked nothing more', async () => {
    const { answers, asked } = await opened({ [PENDING]: down });
    await pass(20 * SECOND);
    expect(banner()).toHaveTextContent(/^Prometheus has not answered/);
    answers[ALERTS] = refuse;
    await pass(11 * SECOND);
    const LOGIN = /^Your login is no longer accepted\. Reload the page to sign in again\.$/;
    expect(banner()).toHaveTextContent(LOGIN);
    asked.length = 0;
    await pass(60 * SECOND);
    expect(asked).toEqual([]);
    expect(banner()).toHaveTextContent(LOGIN);
    expect(banner().childElementCount).toBe(1);
  });

  it('says that there were too many failed logins, and no source is called silent', async () => {
    const SENTENCE = 'Too many failed logins from 192.0.2.10, try again in 240 seconds';
    const limited: Answer = () =>
      new Response(JSON.stringify({ error: SENTENCE }), {
        status: 429,
        headers: { 'Retry-After': '240' },
      });
    const { answers, asked, unblock } = await opened();
    const good = { ...answers };
    Object.assign(answers, { [ALERTS]: limited, [SILENCES]: limited, [PENDING]: limited });
    await pass(20 * SECOND);
    asked.length = 0;
    await pass(60 * SECOND);
    expect(asked).toEqual([]);
    expect(banner()).toHaveTextContent(
      /^Too many failed logins from 192\.0\.2\.10\. BBUI tries again by itself at \d\d:\d\d\.$/
    );
    expect(banner().childElementCount).toBe(1);
    // Nor by the word, which is not there.
    expect(screen.queryByRole('button', { name: /services/ })).toBeNull();
    // It ends: everything is read at once, before anyone is told that a source gave nothing.
    Object.assign(answers, good);
    act(unblock);
    await pass(SECOND);
    expect(banner()).toBeEmptyDOMElement();
    expect(servicesWord()).toHaveTextContent('5 services OK');
  });

  it('says when a block ends in the time zone of the profile', async () => {
    localStorage.setItem('bbui.preferences', JSON.stringify({ times: 'utc' }));
    const { session } = await opened();
    act(() =>
      session.block('Too many failed logins from 192.0.2.10, try again in 240 seconds', 240)
    );
    expect(banner()).toHaveTextContent('BBUI tries again by itself at 10:05 UTC.');
  });

  it('is absent for a wrong expression, whose sentence is on its own chart', async () => {
    await opened();
    await pass(30 * SECOND);
    // The CPUs, the GPUs and the power.
    expect(screen.getAllByText(error422.error)).toHaveLength(3);
    expect(banner()).toBeEmptyDOMElement();
  });
});
