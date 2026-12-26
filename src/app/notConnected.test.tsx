import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Needs } from './notConnected';
import { MissingContext, ToolsContext } from './site';

describe('Needs', () => {
  it('shows its children when nothing is missing, as in the demo', () => {
    render(<Needs part="loki">the page</Needs>);
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('shows its children when another part is missing', () => {
    render(
      <MissingContext value={['loki']}>
        <Needs part="slurmrestd">the page</Needs>
      </MissingContext>
    );
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it.each([
    ['hostDetails', 'the details of each host'],
    ['loki', 'Loki'],
    ['slurmrestd', 'slurmrestd'],
  ] as const)('says that %s is not connected yet', (part, name) => {
    render(
      <MissingContext value={[part]}>
        <Needs part={part}>the page</Needs>
      </MissingContext>
    );
    expect(screen.queryByText('the page')).toBeNull();
    expect(screen.getByText('Not connected yet')).toBeInTheDocument();
    expect(
      screen.getByText(`This page needs ${name}. It comes with a next version.`)
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it.each([
    ['loki', 'Loki'],
    ['slurmrestd', 'slurmrestd'],
  ] as const)('promises nothing of %s on a site that has not set it up', (part, name) => {
    // Whether BBUI has the code for it or not.
    for (const missing of [[part], []]) {
      const { unmount } = render(
        <ToolsContext value={new Set()}>
          <MissingContext value={missing}>
            <Needs part={part} title="Jobs">
              the card
            </Needs>
          </MissingContext>
        </ToolsContext>
      );
      expect(screen.getByRole('region', { name: 'Jobs' })).toHaveTextContent(
        `Not configuredThis card needs ${name}, which is not configured on this site.`
      );
      expect(screen.queryByText('the card')).toBeNull();
      unmount();
    }
  });

  it('speaks of the page under a heading, and of the card under a title', () => {
    render(
      <MissingContext value={['hostDetails']}>
        <Needs part="hostDetails" heading="Operations" />
        <Needs part="hostDetails" title="BlueBanquise packs" />
      </MissingContext>
    );
    const needs = (what: string) =>
      `This ${what} needs the details of each host. It comes with a next version.`;
    expect(screen.getByRole('region', { name: 'BlueBanquise packs' })).toHaveTextContent(
      needs('card')
    );
    expect(screen.getAllByText(/ needs /).map((p) => p.textContent)).toEqual([
      needs('page'),
      needs('card'),
    ]);
  });
});
