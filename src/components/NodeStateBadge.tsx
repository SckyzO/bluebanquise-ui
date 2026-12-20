import { Badge, type MarkStyle } from '@sckyzo/cosmos-react';
import { useNodeMapStyle } from '../app/useNodeMapStyle';
import { badgeLabel } from './badgeLabel';
import type { Layer } from './mapLayers';
import { markIcon } from './markIcon';
import { lookOf } from './nodeMapStyle';

/**
 * A neutral badge that says a state in words and draws it as the map does: the mark of its look is
 * the icon, at the badge's icon size. The meaning is the mark and the words, never an intent color.
 */
export function NodeStateBadgeView({ label, look }: { label: string; look: MarkStyle }) {
  return <Badge icon={markIcon(look)}>{label}</Badge>;
}

/**
 * The state of a node on one layer, as a badge with the map's style (the user's own, else the
 * site's).
 */
export function NodeStateBadge({ layer, state }: { layer: Layer; state: string }) {
  const { style } = useNodeMapStyle();
  return <NodeStateBadgeView label={badgeLabel(layer, state)} look={lookOf(style, layer, state)} />;
}
