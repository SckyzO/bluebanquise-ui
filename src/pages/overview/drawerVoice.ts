import { useRef, useState } from 'react';

/** What a drawer tells a screen reader, and its title, where the focus goes for want of a button. */
export function useDrawerVoice() {
  const heading = useRef<HTMLHeadingElement>(null);
  // Numbered, so that a screen reader hears the same words again.
  const [said, setSaid] = useState({ words: '', n: 0 });
  const say = (words: string) => setSaid(({ n }) => ({ words, n: n + 1 }));
  return { heading, said, say };
}
