import { AlertBanner, Button, Input, SegmentedControl, TagInput } from '@sckyzo/cosmos-react';
import { useRef } from 'react';
import { focusHeading } from '../../app/focus';
import { MonoNames } from './InventoryLines';
import { StepTitle } from './StepTitle';

export type Where = 'groups' | 'hosts';

const WHERE: { value: Where; label: string }[] = [
  { value: 'groups', label: 'Groups' },
  { value: 'hosts', label: 'Some hosts' },
];

/** Step 2: the groups, or some hosts and the group made for them; then what the choice means. */
export function WhereFields({
  where,
  onWhere,
  groups,
  hosts,
  newGroup,
  texts,
  names,
  failed,
}: {
  where: Where;
  onWhere(where: Where): void;
  groups: {
    value: string[];
    /** The groups the site is known to have. */
    known: string[];
    accepts(name: string): boolean;
    invalid: string;
    onChange(groups: string[]): void;
  };
  hosts: {
    value: string;
    hint: string | undefined;
    error: string | null;
    onChange(hosts: string): void;
  };
  newGroup: { value: string; error: string | null; onChange(name: string): void };
  /** How many hosts, what a failure does to them, and who sets this probe already. */
  texts: string[];
  /** What the texts write in the mono font. */
  names: string[];
  /** Why the groups could not be read, when asking again may help. */
  failed: { message: string; retry(): void } | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} className="flex flex-col gap-3">
      <StepTitle n={2} title="Where" />
      {failed !== null && (
        <AlertBanner
          intent="warning"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                // The banner goes with the question: the focus would be lost with its button.
                focusHeading(root.current?.querySelector('h3'));
                failed.retry();
              }}
            >
              Try again
            </Button>
          }
        >
          {failed.message}
        </AlertBanner>
      )}
      <SegmentedControl
        aria-label="Where"
        fullWidth
        // Cosmos leaves the options at the start of the row: here they share it.
        className="[&>[role=radio]]:flex-1 [&>[role=radio]]:justify-center"
        options={WHERE}
        value={where}
        onChange={onWhere}
      />
      {where === 'groups' ? (
        <TagInput
          label="Groups"
          // The tags and what is typed, not the label nor the text under the field.
          className="[&_bdi]:font-mono [&_input]:font-mono"
          value={groups.value}
          suggestions={groups.known}
          validate={groups.accepts}
          invalidMessage={groups.invalid}
          // How to add a group, until one is there.
          helperText={groups.value.length > 0 ? '' : undefined}
          onChange={groups.onChange}
        />
      ) : (
        <>
          <Input
            label="Hosts"
            className="font-mono"
            placeholder="c[001-004]"
            autoComplete="off"
            spellCheck={false}
            value={hosts.value}
            description={hosts.hint}
            error={hosts.error ?? undefined}
            onChange={(e) => hosts.onChange(e.target.value)}
          />
          <Input
            label="Name of the new group"
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
            value={newGroup.value}
            error={newGroup.error ?? undefined}
            onChange={(e) => newGroup.onChange(e.target.value)}
          />
        </>
      )}
      {texts.map((text) => (
        <p key={text} className="text-sm text-(--color-text-secondary)">
          <MonoNames text={text} names={names} />
        </p>
      ))}
    </div>
  );
}
