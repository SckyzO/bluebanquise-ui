import { SearchInput } from '@sckyzo/cosmos-react';
import { X } from 'lucide-react';
import { useRef, type ComponentProps } from 'react';

/**
 * The search of a list: the last of its line of filters, at the right of the page and 288 px wide,
 * or the whole width on a phone. The `/` key reaches it. `AppTable` takes its text as `search`.
 * The cross, which Cosmos's field has not yet (cosmos#966), empties it and gives it the focus back.
 * Escape empties it too, as it does a browser's own search field.
 */
export function ListSearch({
  onChange,
  ...props
}: Omit<ComponentProps<typeof SearchInput>, 'className' | 'value' | 'onChange'> & {
  'aria-label': string;
  value: string;
  onChange: (value: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || props.value === '') return;
        event.preventDefault();
        onChange('');
      }}
      className="relative ms-auto w-full sm:w-72"
    >
      <SearchInput
        data-shortcut-filter=""
        className="[&>input]:pe-9"
        onChange={onChange}
        {...props}
      />
      {props.value !== '' && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            box.current?.querySelector('input')?.focus();
          }}
          className="focus-visible:focus-indicator absolute inset-e-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}
