import { Badge, type MarkStyle } from '@sckyzo/cosmos-react';
import type { ComponentType } from 'react';
import { useNodeMapStyle } from '../app/useNodeMapStyle';
import { badgeLabel } from './badgeLabel';
import type { Layer } from './mapLayers';
import { lookOf } from './nodeMapStyle';
import { StateMark } from './StateMark';

// Badge draws its `icon` as a component of its own: one per look, kept, so a render that changes
// nothing does not remount the mark. The looks are few (intent x fill x shape).
const ICONS = new Map<string, ComponentType<{ className?: string }>>();

function markIcon(look: MarkStyle): ComponentType<{ className?: string }> {
  const key = `${look.intent}|${look.fill ?? ''}|${look.shape ?? ''}`;
  let icon = ICONS.get(key);
  if (icon === undefined) {
    const frozen = { ...look };
    // Badge gives `className` its icon size, which StateMark takes for its box.
    icon = function NodeStateIcon({ className }) {
      return <StateMark look={frozen} className={className} />;
    };
    ICONS.set(key, icon);
  }
  return icon;
}

/**
 * A neutral badge that says a state in words and draws it as the map does: the mark of its look is
 * the icon, at the badge's icon size. The meaning is the mark and the words, never an intent color.
 */
export function NodeStateBadgeView({ label, look }: { label: string; look: MarkStyle }) {
  return <Badge icon={markIcon(look)}>{label}</Badge>;
}

/**
 * The state of a node on one layer, as a badge with the map's style (the user's own, else the
 * site's). `label` replaces the state's words where a screen says it otherwise.
 */
export function NodeStateBadge({
  layer,
  state,
  label,
}: {
  layer: Layer;
  state: string;
  label?: string;
}) {
  const { style } = useNodeMapStyle();
  return (
    <NodeStateBadgeView
      label={label ?? badgeLabel(layer, state)}
      look={lookOf(style, layer, state)}
    />
  );
}
