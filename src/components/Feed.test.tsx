import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ClusterEvent } from '../data/model';
import { fromSupervisionEvents } from '../data/normalize/supervision';
import { Feed } from './Feed';

const event = (id: number, host: string): ClusterEvent => ({
  id: `e${id}`,
  ts: 100_000 - id,
  host,
  src: 'alertmanager',
  kind: 'Firing',
  text: `NodeDown firing on ${host}`,
  user: 'alertmanager',
});

describe('Feed', () => {
  it('says why it is empty', () => {
    render(<Feed events={[]} now={100_000} waiting={null} />);
    expect(screen.getByText('No event yet')).toBeInTheDocument();
    expect(
      screen.getByText('The packs and the audit trail write their events here.')
    ).toBeInTheDocument();
  });

  it('says what it waits for in the place of its rows, or under them', () => {
    const WAITS = 'No answer yet from Loki.';
    const { rerender } = render(<Feed events={[]} now={100_000} waiting={WAITS} />);
    expect(screen.getByText(WAITS)).toBeInTheDocument();
    expect(screen.queryByText('No event yet')).toBeNull();
    rerender(<Feed events={[event(1, 'c001')]} now={100_000} waiting={WAITS} />);
    const list = screen.getByRole('list', { name: 'Activity' });
    expect(
      list.compareDocumentPosition(screen.getByText(WAITS)) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    rerender(<Feed events={[event(1, 'c001')]} now={100_000} waiting={null} />);
    expect(screen.queryByText(WAITS)).toBeNull();
  });

  it("draws Supervision's notes, and an event of a kind it does not know", () => {
    const time = new Date(90_000).toISOString();
    const events = fromSupervisionEvents({
      c001: {
        events: [
          { number: 1, kind: 'Note', time, by: 'jdoe', message: 'fan replaced' },
          { number: 2, kind: 'Reboot', time, by: 'jdoe', message: 'new kernel' },
        ],
      },
    });
    render(<Feed events={events} now={100_000} waiting={null} />);
    expect(screen.getAllByText('Note')).toHaveLength(2);
    expect(screen.getByText('fan replaced')).toBeInTheDocument();
    expect(screen.getByText('Reboot: new kernel')).toBeInTheDocument();
  });

  it('counts the hosts of a grouped row in its badge and names them in the text', () => {
    render(
      <Feed
        events={[event(1, 'c001'), event(2, 'c002'), event(3, 'c003')]}
        now={100_000}
        waiting={null}
      />
    );
    expect(screen.getByText('3 hosts')).toBeInTheDocument();
    expect(screen.getByText(/NodeDown firing on c\[001-003\]/)).toBeInTheDocument();
    expect(screen.queryByText(/<host>/)).toBeNull();
  });

  describe('an action on several hosts', () => {
    const drain = (hosts: string[]): ClusterEvent => ({
      ...{ id: 'a1', ts: 90_000, host: null, src: 'slurm', kind: 'AUDIT', user: 'jdoe' },
      text: 'drain: DIMM',
      audit: { action: 'drain', accepted: true, hosts, message: 'DIMM', jobId: null },
    });
    const row = (hosts: string[]) => {
      render(<Feed events={[drain(hosts)]} now={100_000} waiting={null} />);
      return within(screen.getByRole('listitem'));
    };

    it('names them and counts them, and leaves its text as it is', () => {
      const { getByText, getByTitle, queryByRole } = row(['c017', 'c018']);
      // The whole set a hover away: the card cuts a long one.
      expect(getByText('c[017-018]')).toHaveAttribute('title', 'c[017-018]');
      expect(getByText('2 hosts')).toBeInTheDocument();
      expect(getByTitle('drain: DIMM')).toHaveTextContent(/^drain: DIMM$/);
      expect(queryByRole('link')).toBeNull();
    });

    it('links to the only one the site knows', () => {
      const { getByRole, queryByText } = row(['c017']);
      expect(getByRole('link', { name: 'c017' })).toHaveAttribute('href', '/hosts/c017');
      expect(queryByText(/\bhosts?$/)).toBeNull();
    });

    it('names none when the site knows none', () => {
      const { getByText, queryByRole, queryByText } = row([]);
      expect(getByText('Slurm by jdoe')).toBeInTheDocument();
      expect(queryByRole('link')).toBeNull();
      expect(queryByText(/\bhosts?$/)).toBeNull();
    });
  });

  // The texts the simulator emits, with the host where it puts it (src/data/feed.ts, src/sim/alerts.ts).
  it.each([
    ['NodeDown: c001 is not answering (node_exporter down)', /c\[001-002\] is not answering/],
    ['BMC of c001 does not answer', /BMC of c\[001-002\] does not answer/],
    ['NodeDown resolved on c001', /NodeDown resolved on c\[001-002\]/],
  ])('keeps a grouped text a sentence: %s', (text, expected) => {
    const two = [event(1, 'c001'), event(2, 'c002')].map((e) => ({
      ...e,
      text: text.replaceAll('c001', e.host!),
    }));
    render(<Feed events={two} now={100_000} waiting={null} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText(/2 hosts (is|does|resolved)/)).toBeNull();
  });

  it('names the source and the person in the header, and keeps the text line to the text alone', () => {
    const real = {
      ...event(1, 'c001'),
      text: 'NodeDown: c001 is not answering (node_exporter down)',
    };
    render(
      <Feed events={[{ ...real, src: 'operation', user: 'alice' }]} now={100_000} waiting={null} />
    );
    const line = screen.getByTitle(real.text);
    expect(line).toHaveTextContent(/^NodeDown: c001 is not answering \(node_exporter down\)$/);
    expect(screen.getByText('Operation by alice')).toBeInTheDocument();
  });

  it('shows no chain of colons for an automatic source, single or grouped', () => {
    const texts = ['NodeDown: c001 is not answering (node_exporter down)'];
    render(
      <Feed
        events={[
          { ...event(1, 'c001'), text: texts[0] },
          { ...event(2, 'c002'), text: texts[0].replaceAll('c001', 'c002') },
          { ...event(3, 'c009'), kind: 'Resolved', text: 'NodeDown resolved on c009' },
        ]}
        now={100_000}
        waiting={null}
      />
    );
    expect(
      screen.getByText('NodeDown: c[001-002] is not answering (node_exporter down)')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Alertmanager')).toHaveLength(2);
    expect(screen.queryByText(/Alertmanager:/)).toBeNull();
  });

  it('keeps the host name in the text of a single event', () => {
    render(<Feed events={[event(1, 'c001')]} now={100_000} waiting={null} />);
    expect(screen.getByText(/NodeDown firing on c001/)).toBeInTheDocument();
  });

  // Cosmos's ActivityFeedItem draws its connector as an aria-hidden span, unless it is the last row.
  it('the last row draws no connector', () => {
    render(
      <Feed
        events={[
          event(1, 'c001'),
          { ...event(2, 'c002'), kind: 'Resolved', text: 'NodeDown resolved on c002' },
        ]}
        now={100_000}
        waiting={null}
      />
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(rows[rows.length - 1].querySelector('span[aria-hidden="true"]')).toBeNull();
  });
});
