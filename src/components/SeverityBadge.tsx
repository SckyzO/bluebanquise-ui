import { Badge } from '@sckyzo/cosmos-react';
import type { Alert } from '../data/model';
import { SEVERITY } from './severity';

export function SeverityBadge({ severity }: { severity: Alert['severity'] }) {
  const { label, icon, intent } = SEVERITY[severity];
  return (
    <Badge intent={intent} icon={icon}>
      {label}
    </Badge>
  );
}
