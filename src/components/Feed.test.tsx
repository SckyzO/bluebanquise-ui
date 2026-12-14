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
  it('says how many hosts a grouped row covers, and prints no placeholder', () => {
    render(<Feed events={[event(1, 'c001'), event(2, 'c002'), event(3, 'c003')]} now={100_000} />);
    expect(screen.getByText(/NodeDown firing on 3 hosts/)).toBeInTheDocument();
    expect(screen.queryByText(/<host>/)).toBeNull();
  });

  it('keeps the host name in the text of a single event', () => {
    render(<Feed events={[event(1, 'c001')]} now={100_000} />);
    expect(screen.getByText(/NodeDown firing on c001/)).toBeInTheDocument();
  });
});
