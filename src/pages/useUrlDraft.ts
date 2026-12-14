import { useEffect, useRef, useState } from 'react';

/**
 * The value of a text field that lives in the URL. The field shows a draft held in plain React
 * state, so a key is never lost to the router's deferred update; each change is also written
 * through to the URL. The draft follows the URL only when the URL changes from outside (Back, a
 * link, a saved filter), not when it catches up with what was typed.
 */
export function useUrlDraft(
  urlValue: string,
  write: (value: string) => void
): [string, (value: string) => void] {
  const [draft, setDraft] = useState(urlValue);
  // What was written and has not come back in the URL yet, oldest first.
  const pending = useRef<string[]>([]);
  const latestUrl = useRef(urlValue);
  useEffect(() => {
    latestUrl.current = urlValue;
    const at = pending.current.indexOf(urlValue);
    if (at >= 0) pending.current.splice(0, at + 1);
    else {
      pending.current = [];
      setDraft(urlValue);
    }
  }, [urlValue]);
  const change = (value: string) => {
    setDraft(value);
    if (value !== latestUrl.current) pending.current.push(value);
    write(value);
  };
  return [draft, change];
}
