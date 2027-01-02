import type { ReactNode } from 'react';
import type { NewsPlace } from '../../app/preferences';
import { usePreferences } from '../../app/preferencesContext';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

const BRAND = 'var(--color-brand-500)';
const PANEL = 'var(--color-bg-panel)';

const Box = ({
  at: [x, y, width, height],
  opacity = 0.16,
}: {
  at: [x: number, y: number, width: number, height: number];
  opacity?: number;
}) => <rect {...{ x, y, width, height, opacity }} rx="2" fill="currentColor" />;

/** The Overview in small, in gray: the menu, the top bar, the title, the tiles and the cards. */
function Page({ children, down = 0 }: { children: ReactNode; down?: number }) {
  return (
    <svg viewBox="0 0 180 104" className="h-auto w-full" aria-hidden="true">
      <rect
        x="0.5"
        y="0.5"
        width="179"
        height="103"
        rx="5"
        fill="none"
        stroke="currentColor"
        opacity="0.3"
      />
      <Box at={[5, 5, 24, 94]} opacity={0.08} />
      <Box at={[34, 5, 141, 9]} opacity={0.08} />
      <circle cx="158" cy="9.5" r="2.6" fill="currentColor" opacity="0.4" />
      <circle cx="168" cy="9.5" r="2.6" fill="currentColor" opacity="0.4" />
      <Box at={[34, 20, 36, 5]} opacity={0.5} />
      {[34, 70, 106, 142].map((x) => (
        <Box key={x} at={[x, 31 + down, 33, 16]} />
      ))}
      <Box at={[34, 51 + down, 84, 48 - down]} />
      <Box at={[122, 51 + down, 53, 48 - down]} />
      {children}
    </svg>
  );
}

const WORD = { fontSize: 6, fontWeight: 600 };
const FRAME = { rx: 3, fill: PANEL, stroke: BRAND };
const LINES = { stroke: BRAND, strokeWidth: 2, opacity: 0.75 };

const CHOICES: { place: NewsPlace; label: string; words: string; drawing: ReactNode }[] = [
  {
    place: 'counter',
    label: 'Counter',
    words: 'A number beside the title. Click it for the list. It takes no room on the page.',
    drawing: (
      <Page>
        <rect x="74" y="18" width="27" height="9" rx="4.5" fill={BRAND} />
        <text x="87.5" y="24.6" textAnchor="middle" fill="#fff" {...WORD}>
          10 new
        </text>
        <rect x="60" y="29" width="58" height="34" {...FRAME} />
        <path d="M65 37h48M65 44h40M65 51h44M65 58h24" {...LINES} />
      </Page>
    ),
  },
  {
    place: 'banner',
    label: 'Banner',
    words:
      'A line across the page, with the newest by name. "Mark as seen" takes it away, and it comes back when there is more.',
    drawing: (
      <Page down={10}>
        <rect
          x="34"
          y="29"
          width="141"
          height="9"
          rx="2"
          fill={BRAND}
          stroke={BRAND}
          opacity=".35"
        />
        <text x="39" y="35.6" fill="currentColor" {...WORD}>
          10 new: gpu012, c0417, c0102 and 7 more
        </text>
        <path d="m167 31.5 4 4m0-4-4 4" stroke={BRAND} strokeWidth="1.2" />
      </Page>
    ),
  },
  {
    place: 'bell',
    label: 'Bell',
    words:
      'At the top of the notifications, on every page. The bell has the number, and you open it for the names.',
    drawing: (
      <Page>
        <circle cx="158" cy="9.5" r="5" fill={BRAND} />
        <text x="158" y="11.6" textAnchor="middle" fill="#fff" {...WORD}>
          10
        </text>
        <rect x="118" y="17" width="57" height="40" {...FRAME} />
        <path d="M123 25h46M123 32h34M123 39h40M123 46h26" {...LINES} />
      </Page>
    ),
  },
];

// Lighter in a light theme, where the gray words need the contrast.
const CHOSEN = 'border-brand-500 bg-brand-500/5 dark:bg-brand-500/8';
const OTHER =
  'border-gray-200 hover:border-gray-400 dark:border-gray-700 dark:hover:border-gray-500';

/**
 * Where the news shows. The cards are ours: the drawing of an `OptionCard` of Cosmos is 40 px high.
 * Each is a real radio button, so the keyboard and a screen reader have it as one.
 */
export function NewsSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  return (
    <SettingsSection
      {...identity}
      description="Where Overview and Operations say what is new. With nothing new, nothing shows."
    >
      <div role="radiogroup" aria-label={identity.title} className="grid gap-4 p-1 sm:grid-cols-3">
        {CHOICES.map(({ place, label, words, drawing }) => {
          const id = `${identity.id}-${place}`;
          const isChosen = preferences.news === place;
          return (
            <label
              key={place}
              className={`has-focus-visible:outline-brand-500 flex cursor-pointer flex-col gap-3 rounded-lg border p-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 ${isChosen ? CHOSEN : OTHER}`}
            >
              {drawing}
              <span className="flex items-start gap-2.5">
                <input
                  type="radio"
                  name={identity.id}
                  value={place}
                  checked={isChosen}
                  onChange={() => setPreference('news', place)}
                  aria-labelledby={id}
                  aria-describedby={`${id}-words`}
                  className="accent-brand-500 mt-0.5 size-4"
                />
                <span className="min-w-0">
                  <span id={id} className="block text-sm font-medium">
                    {label}
                  </span>
                  <span
                    id={`${id}-words`}
                    className="mt-0.5 block text-xs text-(--color-text-secondary)"
                  >
                    {words}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </SettingsSection>
  );
}
