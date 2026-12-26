import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MINUTE, NOW, makeSnapshot } from './fixtures/ops';
import { fakeSource, nowWrapper } from './fixtures/source';
import { StaleNotices } from './StaleNotices';

const renderNotices = (stale: Parameters<typeof StaleNotices>[0]['stale']) =>
  render(<StaleNotices stale={stale} />, {
    wrapper: nowWrapper(fakeSource(makeSnapshot()).source),
  });

describe('StaleNotices', () => {
  it('each pack with no fresh data says what Now leaves out, with its stale badge', () => {
    renderNotices([
      { pack: 'supervision', since: NOW - 58 * MINUTE },
      { pack: 'operation', since: NOW - 58 * MINUTE },
      { pack: 'slurm', since: NOW - 58 * MINUTE },
    ]);
    const notices = screen.getAllByRole('listitem');
    expect(notices.map((n) => n.firstElementChild?.textContent)).toEqual([
      'Supervision has no fresh data since 08:02 UTC: checks and maintenances are left out until it answers.',
      'Operation has no fresh data since 08:02 UTC: power is shown as unknown.',
      'Slurm has no fresh data since 08:02 UTC: drains and downs are left out until it answers.',
    ]);
    // BB UI's words for the badge, with no " · ", on the snapshot's clock: 58 minutes, not the
    // real clock's distance to the snapshot.
    expect(notices.map((n) => n.lastElementChild?.textContent)).toEqual([
      'Stale, updated 58 minutes ago',
      'Stale, updated 58 minutes ago',
      'Stale, updated 58 minutes ago',
    ]);
  });

  it('a pack that never answered says so', () => {
    renderNotices([{ pack: 'slurm', since: null }]);
    const [notice] = screen.getAllByRole('listitem');
    expect(notice.firstElementChild).toHaveTextContent(
      'Slurm has not answered yet: drains and downs are left out until it answers.'
    );
    expect(notice).toHaveTextContent(/No data yet$/);
  });

  it('Alertmanager says it as the packs do; its old alerts are not left out', () => {
    renderNotices([{ pack: 'alertmanager', since: null }]);
    expect(screen.getByRole('listitem').firstElementChild).toHaveTextContent(
      /^Alertmanager has not answered yet: alerts are left out until it answers\.$/
    );
    renderNotices([{ pack: 'alertmanager', since: NOW - 58 * MINUTE }]);
    expect(screen.getAllByRole('listitem')[1]!.firstElementChild).toHaveTextContent(
      /^Alertmanager has no fresh data since 08:02 UTC\.$/
    );
  });

  it('a source that answers with a refusal gives it in the place of "not answered yet"', () => {
    renderNotices([
      { pack: 'supervision', since: null, why: 'Your account cannot read Supervision.' },
    ]);
    expect(screen.getByRole('listitem').firstElementChild).toHaveTextContent(
      /^Your account cannot read Supervision: checks and maintenances are left out until it answers\.$/
    );
  });

  it('says nothing while every pack is fresh', () => {
    const { container } = renderNotices([]);
    expect(container).toBeEmptyDOMElement();
  });
});
