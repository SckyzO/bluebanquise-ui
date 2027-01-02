import { Input } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/** What a Settings tab needs of the page's one draft to draw and edit its fields. */
export type SettingsFields = {
  draft: Record<string, string>;
  errors: Record<string, string>;
  /** Sets a typed value, and remembers the field for the focus after Save or Discard. */
  edit: (field: string, value: string) => void;
  /**
   * Sets a value from a choice control, and forgets the field last edited. `focusField` names the
   * input to keep the focus on, for a value typed inside a composite field such as a list of rows
   * (`customLinks-0-url` for `config-customLinks-0-url`).
   */
  pick: (field: string, value: string, focusField?: string) => void;
  /** The reader left a field: the error of a new one shows from now on. */
  leave: (field: string) => void;
  /** The title of a drawer that the tab opens, then null: the save bar makes room beside it. */
  onDrawer: (title: HTMLElement | null) => void;
  /** One text field, `expression` for a PromQL one. */
  text: (field: string, width?: string, expression?: boolean) => ReactNode;
};

/** One text field. Its row names it and describes it, whatever the row's own description says. */
export function TextField({
  id,
  value,
  error,
  onChange,
  width = 'w-full sm:w-80',
  expression = false,
}: {
  id: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
  width?: string;
  expression?: boolean;
}) {
  // config.json may have an expression on several lines, which an input would join without a space.
  const shown = expression ? value.replace(/\s*\n\s*/g, ' ') : value;
  return (
    // Small and in monospace, a PromQL expression fits on its line.
    <div
      className={
        expression
          ? `${width} [&_input]:font-mono [&_input]:text-xs [&_input]:text-ellipsis`
          : width
      }
    >
      <Input id={id} value={shown} error={error} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
