import type { MarkStyle } from '@sckyzo/cosmos-react';
import type { ComponentType } from 'react';
import { StateMark } from './StateMark';

// Badge draws its `icon` as a component of its own: one per look, kept, so a render that changes
// nothing does not remount the mark. The looks are few (intent x fill x shape).
const ICONS = new Map<string, ComponentType<{ className?: string }>>();

export function markIcon(look: MarkStyle): ComponentType<{ className?: string }> {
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
