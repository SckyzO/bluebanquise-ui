import { Textarea, type TextareaProps } from '@sckyzo/cosmos-react';
import { useImperativeHandle, useRef } from 'react';
import { endsWord } from './endsWord';

type Props = Omit<
  TextareaProps,
  'value' | 'onChange' | 'className' | 'rows' | 'maxRows' | 'autoResize' | 'maxLength' | 'showCount'
> & {
  value: string;
  onChange: (value: string) => void;
  /** The most characters it takes, counted beside the label without the spaces around the text. */
  max?: number;
};

// Past it the field scrolls, so that the buttons of a dialog stay near.
const MAX_ROWS = 8;

/**
 * A text of one line, such as a reason, that a person reads whole as they write it: the field grows
 * with it. What it holds stays one line, as the packs and the store ask: Enter sends the form, as in
 * an `Input`, and does nothing where there is no form; a line break that is pasted becomes a space.
 * While the text fits on one line, it is as high as an `Input`, 2 px more in the `md` size.
 */
export function LineField({ value, onChange, max, ref, ...rest }: Props) {
  // Cosmos's Textarea empties the ref it is given at each render, then fills it again: a dialog that
  // closes in that render would not find the field to give the focus back to.
  const field = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => field.current!, []);
  // Cosmos's Textarea keeps a line for its help even when it has none, which an Input does not.
  const help = Boolean(rest.error || rest.description || rest.success);
  return (
    <div className="flow-root">
      <div className={help ? undefined : '-mb-5'}>
        <Textarea
          {...rest}
          ref={field}
          className="min-h-ctrl-32"
          labelTrailing={
            max === undefined ? undefined : (
              <span className="font-mono text-xs text-(--color-text-secondary)">
                {[...value.trim()].length}/{max}
              </span>
            )
          }
          rows={1}
          autoResize
          maxRows={MAX_ROWS}
          value={value}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || endsWord(e)) return;
            e.preventDefault();
            if (!e.repeat) e.currentTarget.form?.requestSubmit();
          }}
          onChange={(e) => {
            const typed = e.currentTarget;
            if (typed.value.includes('\n')) {
              // One character for one, so the caret stays where the paste left it.
              const caret = typed.selectionStart;
              typed.value = typed.value.replaceAll('\n', ' ');
              typed.setSelectionRange(caret, caret);
            }
            onChange(typed.value);
          }}
        />
      </div>
    </div>
  );
}
