import type { NodeGridIntent, NodeGridState } from '@sckyzo/cosmos-react';
import { StateMark } from '../StateMark';

export type Mark = Pick<NodeGridState, 'intent' | 'fill' | 'shape'>;

// Dark enough in both themes for a white number. `some` is the warning color, lighter, with a dark
// one: it has to stand out from them. `somePale` is the same in a style without color.
const TONES: Record<NodeGridIntent | 'some' | 'somePale', string> = {
  success: 'bg-green-700 text-white dark:bg-green-900',
  info: 'bg-blue-700 text-white dark:bg-blue-900',
  neutral: 'bg-gray-600 text-white',
  warning: 'bg-amber-700 text-white dark:bg-amber-900',
  danger: 'bg-red-700 text-white dark:bg-red-900',
  teal: 'bg-teal-700 text-white dark:bg-teal-900',
  violet: 'bg-violet-700 text-white dark:bg-violet-900',
  orange: 'bg-orange-700 text-white dark:bg-orange-900',
  pink: 'bg-pink-700 text-white dark:bg-pink-900',
  indigo: 'bg-indigo-700 text-white dark:bg-indigo-900',
  some: 'bg-amber-400 text-gray-900',
  somePale: 'bg-gray-300 text-gray-900',
};

export type Tone = keyof typeof TONES;

/**
 * What a tile shows, on the map and in its legend: the mark of a state, or else its number of nodes
 * out, when there is one, on the color of `tone`.
 */
export function TileFace({
  mark,
  tone,
  out,
  className = 'h-6 w-full',
}: {
  mark: Mark | null;
  tone: Tone;
  out: number;
  className?: string;
}) {
  return (
    <span
      className={`grid place-items-center rounded font-mono text-xs font-semibold forced-color-adjust-none ${className} ${
        mark === null ? TONES[tone] : 'border border-gray-300 dark:border-gray-700'
      }`}
    >
      {mark !== null ? <StateMark look={mark} /> : out > 0 && out}
    </span>
  );
}
