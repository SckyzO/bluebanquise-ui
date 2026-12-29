import { Button, type ButtonProps } from '@sckyzo/cosmos-react';
import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Copies `text`, and says whether the browser did it. `button` is the one that was pressed. */
async function copyText(text: string, button: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // A page served over http has no clipboard: the older command copies what is selected.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.className = 'fixed top-0 opacity-0';
  // Beside the button: the panel does not let the focus out.
  button.after(area);
  area.focus({ preventScroll: true });
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    button.focus({ preventScroll: true });
  }
}

const COPIED_MS = 1500;

/**
 * Cosmos's `Clipboard`, with its "Copied", for a `Button` of any look. That one needs a secure page
 * and says nothing when a copy fails: this one also copies over http, and `onCopy` hears how it went.
 */
export function CopyButton({
  text,
  label,
  onCopy,
  ...button
}: Pick<ButtonProps, 'variant' | 'size' | 'disabled' | 'className'> & {
  text: string;
  label: string;
  onCopy(done: boolean): void;
}) {
  // How many copies "Copied" stands for: one more shows it for its whole time again.
  const [copies, setCopies] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (copies === 0) return;
    const timer = setTimeout(() => setCopies(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copies]);
  return (
    <Button
      {...button}
      ref={ref}
      icon={copies > 0 ? Check : Copy}
      onClick={async () => {
        const done = await copyText(text, ref.current!);
        setCopies((n) => (done ? n + 1 : 0));
        onCopy(done);
      }}
    >
      {/* One over the other: a button that changed its width would move the next one under the pointer. */}
      <span className="inline-grid justify-items-start">
        {[label, 'Copied'].map((text, i) => {
          const shown = copies > 0 === (i === 1);
          return (
            <span
              key={i}
              aria-hidden={!shown}
              className={`col-start-1 row-start-1 ${shown ? '' : 'invisible'}`}
            >
              {text}
            </span>
          );
        })}
      </span>
    </Button>
  );
}
