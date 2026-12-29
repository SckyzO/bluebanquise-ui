import type { NodeGridIntent } from '@sckyzo/cosmos-react';
import { Fragment } from 'react';
import { useNodeMapStyle } from '../app/useNodeMapStyle';
import { STATE_STATUS, type StateKey, type TipRow } from './mapLayers';
import { lookOf } from './nodeMapStyle';
import { StateMark } from './StateMark';

// The colors of the marks, as words on NodeGrid's tooltip: a dark panel in every theme, gray-900 on a
// light one and gray-700 on a dark one, where red needs a lighter shade to be read (4.5:1).
const WORD: Record<NodeGridIntent, string> = {
  success: 'text-green-400',
  warning: 'text-amber-400',
  danger: 'text-red-400 dark:text-red-300',
  info: 'text-blue-300',
  neutral: 'text-white',
  teal: 'text-teal-300',
  violet: 'text-violet-300',
  orange: 'text-orange-300',
  pink: 'text-pink-300',
  indigo: 'text-indigo-300',
};

// The map's red and blue are made for a card: one shade lighter, they reach 3:1 on the panel. Not in
// forced colors, whose panel can be white.
const LIGHTER_MARKS =
  'not-forced-colors:[--color-red-500:var(--color-red-400)] not-forced-colors:[--color-blue-500:var(--color-blue-400)]';

const isFine = (state: StateKey) => STATE_STATUS[state] === 'OK';

/**
 * One answer in a tooltip of the map: the mark the map gives the state, then the words, in bold and in
 * color for a state worth a look. One that is fine steps back.
 */
export function TipAnswer({ layer, state, words }: Pick<TipRow, 'layer' | 'state' | 'words'>) {
  const { style } = useNodeMapStyle();
  return (
    <span className={`flex gap-1.5 ${LIGHTER_MARKS}`}>
      <span className={`flex h-[1lh] items-center ${isFine(state) ? 'opacity-50' : ''}`}>
        <StateMark look={lookOf(style, layer, state)} />
      </span>
      <span className="min-w-0 wrap-break-word">
        {words.map((word, i) => (
          <Fragment key={i}>
            {i > 0 && ', '}
            <span
              className={
                isFine(word.state)
                  ? undefined
                  : `font-semibold ${WORD[lookOf(style, layer, word.state).intent]}`
              }
            >
              {word.text}
            </span>
          </Fragment>
        ))}
      </span>
    </span>
  );
}

/** The answers of a tooltip of the map, a row a source. */
export function TipRows({ rows }: { rows: TipRow[] }) {
  return (
    <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4">
      {rows.map(({ source, ...answer }) => (
        <Fragment key={source}>
          <span>{source}</span>
          <TipAnswer {...answer} />
        </Fragment>
      ))}
    </span>
  );
}
