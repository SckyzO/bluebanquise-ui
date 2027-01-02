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

describe('Reassign', () => {
  it.each([
    ['c017', 'Reassign c017 to you?'],
    ['c[211-212]', 'Reassign c[211-212] to you?'],
    // A name alone stays, whatever its length.
    ['compute-gpu-island2-node0031', 'Reassign compute-gpu-island2-node0031 to you?'],
    // 24 characters, then 25.
    ['gpu[101,103,105,107,109]', 'Reassign gpu[101,103,105,107,109] to you?'],
    ['node[101,103,105,107,109]', 'Reassign 5 nodes to you?'],
  ])('asks about %s in its title', (set, title) => {
    expect(asked(expand(set), MLEFEVRE).title).toBe(title);
  });

  it('counts a long set in its title, and says it whole under it', () => {
    const { title, says } = asked(ODD, MLEFEVRE);
    expect(title).toBe('Reassign 147 nodes to you?');
    expect(says).toHaveTextContent(
      `${fold(ODD)} have been assigned to mlefevre since 08:40 UTC. Reassign them to you?`
    );
  });

  it('says it whole under it with several holders too', () => {
    const { title, says } = asked(ODD, ALICE, MLEFEVRE);
    expect(title).toBe('Reassign 147 nodes to you?');
    expect(says).toHaveTextContent(
      `These nodes are assigned to alice and mlefevre: ${fold(ODD)}. Reassign them to you?`
    );
  });

  it('leaves a short set to its title with several holders', () => {
    const { says } = asked(expand('c[211-212]'), ALICE, MLEFEVRE);
    expect(says).toHaveTextContent(
      'These nodes are assigned to alice and mlefevre. Reassign them to you?'
    );
  });
});
