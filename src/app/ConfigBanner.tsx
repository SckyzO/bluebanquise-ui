import { AlertBanner } from '@sckyzo/cosmos-react';
import { useConfigWarning } from '../config';

export function ConfigBanner() {
  const warning = useConfigWarning();
  if (!warning) return null;
  return (
    <AlertBanner intent="warning" className="mb-4">
      {warning}
    </AlertBanner>
  );
}
