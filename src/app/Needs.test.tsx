import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { OptionalTool } from './mode';
import { Needs } from './Needs';
import { ToolsContext } from './site';

describe('Needs', () => {
  it('shows its children on a site with every tool, as in the demo', () => {
    render(<Needs part="loki">the card</Needs>);
    expect(screen.getByText('the card')).toBeInTheDocument();
  });

  it.each<[OptionalTool, OptionalTool, string]>([
    ['loki', 'slurmrestd', 'Loki'],
    ['slurmrestd', 'loki', 'slurmrestd'],
  ])('says that %s is not configured on a site with %s alone', (part, other, name) => {
    render(
      <ToolsContext value={new Set([other])}>
        <Needs part={other}>the other card</Needs>
        <Needs part={part} title="Jobs">
          the card
        </Needs>
      </ToolsContext>
    );
    expect(screen.getByText('the other card')).toBeInTheDocument();
    expect(screen.queryByText('the card')).toBeNull();
    expect(screen.getByRole('region', { name: 'Jobs' })).toHaveTextContent(
      `Not configuredThis card needs ${name}, which is not configured on this site.`
    );
  });

  it('draws no card of its own in a card', () => {
    render(
      <ToolsContext value={new Set()}>
        <Needs part="loki">the lines</Needs>
      </ToolsContext>
    );
    expect(screen.getByText('Not configured')).toBeInTheDocument();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
