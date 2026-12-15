import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../app/preferencesContext';
import { ConfigContext, DEFAULT_CONFIG } from '../config';
import { LAYER_STATES, type Layer } from './mapLayers';
import { badgeLabel } from './badgeLabel';
import { NodeStateBadge, NodeStateBadgeView } from './NodeStateBadge';
import { lookOf, type NodeMapStyle } from './nodeMapStyle';

const SITE: NodeMapStyle = { preset: 'bluebanquise', states: {} };

function withStyles(personal: NodeMapStyle | null, children: ReactNode) {
  const prefs = {
    preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle: personal },
  } as PreferencesContextValue;
  return (
    <ConfigContext value={{ config: { ...DEFAULT_CONFIG, nodeMapStyle: SITE }, warning: null }}>
      <PreferencesContext value={prefs}>{children}</PreferencesContext>
    </ConfigContext>
  );
}

const tokens = (look: Parameters<typeof nodeGridStateClass>[0]) =>
  nodeGridStateClass(look).trim().split(/\s+/);

const markOf = (badge: HTMLElement) =>
  badge.querySelector<HTMLElement>('.forced-color-adjust-none') as HTMLElement;

describe('badgeLabel', () => {
  it("says today's words", () => {
    expect(badgeLabel('fed', 'unknown')).toBe('Unknown');
    expect(badgeLabel('sup', 'unknown')).toBe('Unknown');
    expect(badgeLabel('power', 'unknown')).toBe('Unknown');
    expect(badgeLabel('slurm', 'unknown')).toBe('Unknown');
    expect(badgeLabel('slurm', 'mix')).toBe('Mixed');
    expect(badgeLabel('slurm', 'alloc')).toBe('Allocated');
    expect(badgeLabel('power', 'error')).toBe('BMC error');
    expect(badgeLabel('alerts', 'error')).toBe('Critical');
  });

  it('knows every state of every layer', () => {
    for (const layer of Object.keys(LAYER_STATES) as Layer[]) {
      for (const s of LAYER_STATES[layer]) expect(badgeLabel(layer, s.id)).not.toBe('');
    }
  });
});

describe('NodeStateBadge', () => {
  it("draws the state's mark as its icon, on a neutral badge", () => {
    render(withStyles(null, <NodeStateBadge layer="slurm" state="mix" />));
    const badge = screen.getByText('Mixed').closest('span') as HTMLElement;
    const mark = markOf(badge);
    for (const c of tokens(lookOf(SITE, 'slurm', 'mix')))
      expect(mark.classList.contains(c)).toBe(true);
    expect(badge.className).toMatch(/bg-gray-100/);
    expect(badge.className).not.toMatch(/green|red|amber|blue|brand/);
    // At the badge's own icon size.
    expect(badge.querySelector('.h-3.w-3')).not.toBeNull();
  });

  it('follows the personal style', () => {
    const personal: NodeMapStyle = {
      preset: 'shapes',
      states: { slurm: { mix: { intent: 'orange', fill: 'solid', shape: 'circle' } } },
    };
    render(withStyles(personal, <NodeStateBadge layer="slurm" state="mix" />));
    const mark = markOf(screen.getByText('Mixed').closest('span') as HTMLElement);
    for (const c of tokens(lookOf(personal, 'slurm', 'mix'))) {
      expect(mark.classList.contains(c)).toBe(true);
    }
    expect(mark.classList.contains('rounded-full')).toBe(true);
  });

  it('takes an explicit label, for words that are not the state name', () => {
    render(withStyles(null, <NodeStateBadge layer="alerts" state="none" label="None firing" />));
    expect(screen.getByText('None firing')).toBeInTheDocument();
  });
});

describe('NodeStateBadgeView', () => {
  it('keeps the same icon component for the same look, so the mark is not remounted', () => {
    const look = { intent: 'teal', fill: 'solid', shape: 'square' } as const;
    const { rerender } = render(<NodeStateBadgeView label="Mixed" look={look} />);
    const mark = markOf(screen.getByText('Mixed').closest('span') as HTMLElement);
    rerender(<NodeStateBadgeView label="Mixed" look={{ ...look }} />);
    expect(markOf(screen.getByText('Mixed').closest('span') as HTMLElement)).toBe(mark);
  });
});
