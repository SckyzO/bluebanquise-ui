import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { NODESET_TEXT_MAX } from '../../data/nodeset';
import { Cut, Duration, Moment, NodeSet, Nothing, Person, SetInText } from './cells';

const renderAs = (role: Role, ui: ReactNode) =>
  render(
    <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, null)}>
      <MemoryRouter>{ui}</MemoryRouter>
    </RoleContext>
  );

describe('Nothing', () => {
  it('hides its dash from a screen reader, and gives it the word', () => {
    render(<Nothing word="not a Slurm node" />);
    expect(screen.getByText('—')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('not a Slurm node')).toHaveClass('sr-only');
  });
});

describe('Cut', () => {
  it('keeps a text on one line, whole in its title', () => {
    render(<Cut text="Slurm: drained, IB link flapping" />);
    const cut = screen.getByText('Slurm: drained, IB link flapping');
    expect(cut).toHaveClass('truncate');
    expect(cut).toHaveAttribute('title', 'Slurm: drained, IB link flapping');
  });
});

describe('Duration', () => {
  it('writes a duration as the app does', () => {
    const { container } = render(<Duration ms={(2 * 60 + 12) * 60_000} />);
    expect(container).toHaveTextContent(/^2 h 12$/);
  });

  it('writes no time at all as a duration too', () => {
    const { container } = render(<Duration ms={0} />);
    expect(container).toHaveTextContent(/^<1 min$/);
  });

  it('says when nobody knows it', () => {
    render(<Duration ms={null} />);
    expect(screen.getByText('unknown')).toHaveClass('sr-only');
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('Moment', () => {
  const at = new Date(2026, 11, 10, 7, 0).getTime();

  it('writes the clock on the same day, the day too before it, and the whole date as its title', () => {
    const { rerender } = render(<Moment at={at} now={at + 2 * 3_600_000} />);
    expect(screen.getByText('07:00')).toHaveAttribute('title', '10 Dec 2026 07:00');
    rerender(<Moment at={at} now={at + 26 * 3_600_000} />);
    const time = screen.getByText('10 Dec 07:00');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', new Date(at).toISOString());
  });

  it('says when nobody knows it', () => {
    render(<Moment at={null} now={at} />);
    expect(screen.getByText('unknown')).toHaveClass('sr-only');
  });
});

describe('SetInText', () => {
  const said = () => screen.getByTestId('said');
  const show = (hosts: string[], href?: string) =>
    renderAs(
      'operator',
      <p data-testid="said">
        <SetInText hosts={hosts} href={href} />
      </p>
    );

  it('says a short set whole, with no count', () => {
    show(['c001', 'c002'], '/hosts?nodes=c[001-002]');
    expect(said()).toHaveTextContent(/^c\[001-002\]$/);
    expect(screen.getByRole('link', { name: 'c[001-002]' })).not.toHaveAttribute('title');
  });

  it('cuts a long one, whole in its title, and counts it', () => {
    const hosts = ['c001', 'c003', 'c005', 'c007', 'c009', 'c011'];
    const set = 'c[001,003,005,007,009,011]';
    const { unmount } = show(hosts, '/hosts');
    expect(said()).toHaveTextContent(`${set} (6)`);
    expect(screen.getByRole('link', { name: set })).toHaveAttribute('title', set);
    unmount();
    // With no address of its own, it leads to its nodes: a title is for a mouse alone.
    show(hosts);
    expect(said()).toHaveTextContent(`${set} (6)`);
    expect(screen.getByRole('link', { name: set })).toHaveAttribute(
      'href',
      `/hosts?nodes=${encodeURIComponent(set)}`
    );
  });

  it('does not count one host with a long name', () => {
    const name = 'compute-gpu-island2-rack014-node0031';
    show([name]);
    expect(said().textContent).toBe(name);
    expect(screen.getByTitle(name)).toHaveClass('truncate');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('NodeSet', () => {
  it('opens the page of one host, for whoever can read it', () => {
    const { unmount } = renderAs('operator', <NodeSet hosts={['c017']} />);
    const link = screen.getByRole('link', { name: 'c017' });
    expect(link).toHaveAttribute('href', '/hosts/c017');
    expect(link).toHaveClass('font-mono');
    unmount();
    renderAs('viewer', <NodeSet hosts={['c017']} />);
    expect(screen.getByText('c017')).toHaveClass('font-mono');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each(['operator', 'viewer'] as const)('opens the list of several, for a %s', (role) => {
    renderAs(role, <NodeSet hosts={['c001', 'c002']} />);
    const link = screen.getByRole('link', { name: 'c[001-002]' });
    expect(link).toHaveAttribute('href', '/hosts?nodes=c%5B001-002%5D');
    // Cut where its room ends, whole in its title.
    expect(link).toHaveClass('truncate');
    expect(link).toHaveAttribute('title', 'c[001-002]');
  });

  it('gives no link that Hosts would not read', () => {
    // A name each: a set that folds to nothing shorter.
    const hosts = Array.from({ length: 300 }, (_, i) => `n${i}${'x'.repeat(i % 7)}-${i}y`);
    renderAs('operator', <NodeSet hosts={hosts} />);
    const text = screen.getByTitle(/^n0/);
    expect(text.textContent!.length).toBeGreaterThan(NODESET_TEXT_MAX);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says that there is none', () => {
    renderAs('operator', <NodeSet hosts={[]} />);
    expect(screen.getByText('none')).toHaveClass('sr-only');
  });
});

describe('Person', () => {
  it('names who, and says "you" to the reader', () => {
    const { container } = renderAs(
      'operator',
      <>
        <p>
          <Person user="alice" />
        </p>
        <p>
          <Person user="jdoe" />
        </p>
      </>
    );
    expect([...container.querySelectorAll('[title]')].map((e) => e.textContent)).toEqual([
      'alice',
      'you',
    ]);
    // Their initials are for the eye.
    expect(screen.getByText('A').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText('J').closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
