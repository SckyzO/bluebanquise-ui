import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expand, fold } from '../../data/nodeset';
import type { OtherHolder } from './claim';
import { MINUTE, NOW, makeSnapshot } from './fixtures/ops';
import { fakeSource, nowWrapper } from './fixtures/source';
import { TakeOverDialog } from './TakeOverDialog';

const ODD = Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`);
const MLEFEVRE = { user: 'mlefevre', since: NOW - 20 * MINUTE };
const ALICE = { user: 'alice', since: NOW - MINUTE };

/** The question on these nodes: its title, and what it says under it. */
function asked(hosts: string[], ...holders: OtherHolder[]) {
  render(<TakeOverDialog hosts={hosts} holders={holders} onClose={vi.fn()} onConfirm={vi.fn()} />, {
    wrapper: nowWrapper(fakeSource(makeSnapshot()).source, 'operator'),
  });
  const title = screen.getByRole('heading').textContent;
  const dialog = screen.getByRole('alertdialog', { name: title });
  return { title, says: document.getElementById(dialog.getAttribute('aria-describedby')!) };
}

describe('Take over', () => {
  it.each([
    ['c017', 'Take over c017?'],
    ['c[211-212]', 'Take over c[211-212]?'],
    // A name alone stays, whatever its length.
    ['compute-gpu-island2-node0031', 'Take over compute-gpu-island2-node0031?'],
    // 24 characters, then 25.
    ['gpu[101,103,105,107,109]', 'Take over gpu[101,103,105,107,109]?'],
    ['node[101,103,105,107,109]', 'Take over 5 nodes?'],
  ])('asks about %s in its title', (set, title) => {
    expect(asked(expand(set), MLEFEVRE).title).toBe(title);
  });

  it('counts a long set in its title, and says it whole under it', () => {
    const { title, says } = asked(ODD, MLEFEVRE);
    expect(title).toBe('Take over 147 nodes?');
    expect(says).toHaveTextContent(`mlefevre is on ${fold(ODD)} since 08:40 UTC. Take over?`);
  });

  it('says it whole under it with several holders too', () => {
    const { title, says } = asked(ODD, ALICE, MLEFEVRE);
    expect(title).toBe('Take over 147 nodes?');
    expect(says).toHaveTextContent(
      `alice and mlefevre are on these nodes: ${fold(ODD)}. Take over?`
    );
  });

  it('leaves a short set to its title with several holders', () => {
    const { says } = asked(expand('c[211-212]'), ALICE, MLEFEVRE);
    expect(says).toHaveTextContent('alice and mlefevre are on these nodes. Take over?');
  });
});
