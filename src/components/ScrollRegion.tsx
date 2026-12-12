import type { ReactNode } from 'react';

// A panel body that scrolls inside its card. Focusable and named, so the keyboard scrolls it too.
export function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto">
      {children}
    </div>
  );
}
