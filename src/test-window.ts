// The window's width in the tests: jsdom has no matchMedia.

const WIDTH_QUERY = /^\((min|max)-width:\s*([\d.]+)(px|rem)\)$/;

let width = 0;
// One per listener: tells it the answer to its query, when that answer changes.
const listening = new Set<() => void>();

function answer(query: string): boolean {
  const asked = WIDTH_QUERY.exec(query);
  if (!asked) return false;
  const [, bound, value, unit] = asked;
  const px = Number(value) * (unit === 'rem' ? 16 : 1);
  return bound === 'min' ? width >= px : width <= px;
}

function matchMedia(query: string) {
  const added = new Map<EventListener, () => void>();
  return {
    media: query,
    get matches() {
      return answer(query);
    },
    addEventListener: (_type: 'change', listener: EventListener) => {
      let last = answer(query);
      const tell = () => {
        const matches = answer(query);
        if (matches === last) return;
        last = matches;
        listener(Object.assign(new Event('change'), { matches, media: query }));
      };
      added.set(listener, tell);
      listening.add(tell);
    },
    removeEventListener: (_type: 'change', listener: EventListener) => {
      const tell = added.get(listener);
      if (tell) listening.delete(tell);
    },
  };
}

/** Makes the window `px` wide: `matchMedia` answers the width queries for it, and no other. */
export function setWindowWidth(px: number): void {
  width = px;
  // The setup also runs for the tests in Node, which have no window.
  if (typeof window !== 'undefined') {
    window.matchMedia = matchMedia as unknown as typeof window.matchMedia;
  }
  for (const tell of listening.values()) tell();
}
