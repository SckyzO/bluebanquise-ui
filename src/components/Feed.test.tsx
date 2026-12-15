import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ClusterEvent } from '../data/model';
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
  it('says why it is empty, in the sentence it is given', () => {
    render(<Feed events={[]} now={100_000} empty="Nothing happened on this host yet." />);
    expect(screen.getByText('No event yet')).toBeInTheDocument();
    expect(screen.getByText('Nothing happened on this host yet.')).toBeInTheDocument();
  });

  it('counts the hosts of a grouped row in its badge and names them in the text', () => {
    render(<Feed events={[event(1, 'c001'), event(2, 'c002'), event(3, 'c003')]} now={100_000} />);
    expect(screen.getByText('3 hosts')).toBeInTheDocument();
    expect(screen.getByText(/NodeDown firing on c\[001-003\]/)).toBeInTheDocument();
    expect(screen.queryByText(/<host>/)).toBeNull();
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
    render(<Feed events={two} now={100_000} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText(/2 hosts (is|does|resolved)/)).toBeNull();
  });

  it('names the source and the person in the header, and keeps the text line to the text alone', () => {
    const real = {
      ...event(1, 'c001'),
      text: 'NodeDown: c001 is not answering (node_exporter down)',
    };
    render(<Feed events={[{ ...real, src: 'operation', user: 'alice' }]} now={100_000} />);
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
      />
    );
    expect(
      screen.getByText('NodeDown: c[001-002] is not answering (node_exporter down)')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Alertmanager')).toHaveLength(2);
    expect(screen.queryByText(/Alertmanager:/)).toBeNull();
  });

  it('keeps the host name in the text of a single event', () => {
    render(<Feed events={[event(1, 'c001')]} now={100_000} />);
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
      />
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(rows[rows.length - 1].querySelector('span[aria-hidden="true"]')).toBeNull();
  });
});
