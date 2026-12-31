import { Input, SegmentedControl, TagInput } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import { MonoNames } from './InventoryLines';
import { RetryBanner, type Failed } from './RetryBanner';
import { StepTitle } from './StepTitle';

export type Where = 'groups' | 'hosts';

const WHERE: { value: Where; label: string }[] = [
  { value: 'groups', label: 'Groups' },
  { value: 'hosts', label: 'Some hosts' },
];

type GroupsProps = {
  value: string[];
  /** The groups the site is known to have. */
  known: string[];
  accepts(name: string): boolean;
  invalid: string;
  onChange(groups: string[]): void;
  /** Hears of the text that is in the field and in no group yet. */
  onPending(pending: PendingGroup | null): void;
};

/** A group typed and not entered, or refused: then its text may be gone, after a paste. */
export type PendingGroup = { text: string; refused: boolean };

function GroupsField({ value, known, accepts, invalid, onChange, onPending }: GroupsProps) {
  const field = useRef<HTMLInputElement>(null);
  // TagInput gives what is typed, but says nowhere that it refuses it, nor a name of a paste, which
  // leaves the field empty. Each event that may change either renders this too, in the same commit,
  // and the effect reads the field as it is then.
  const [, look] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const text = field.current!.value.trim();
    const refused = field.current!.getAttribute('aria-invalid') === 'true';
    onPending(text === '' && !refused ? null : { text, refused });
  });
  return (
    <div onKeyDown={look} onPaste={look}>
      <TagInput
        ref={field}
        label="Groups"
        // The tags and what is typed, not the label nor the text under the field.
        className="[&_bdi]:font-mono [&_input]:font-mono"
        value={value}
        suggestions={known}
        validate={accepts}
        invalidMessage={invalid}
        onChange={onChange}
        onInputChange={look}
      />
    </div>
  );
}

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
  children,
}: {
  where: Where;
  onWhere(where: Where): void;
  groups: GroupsProps;
  hosts: {
    value: string;
    hint: string | undefined;
    error: string | null;
    onChange(hosts: string): void;
  };
  newGroup: {
    value: string;
    hint: string;
    error: string | null;
    onChange(name: string): void;
  };
  /** How many hosts, what a failure does to them, and who sets this probe already. */
  texts: string[];
  /** What the texts write in the mono font. */
  names: string[];
  /** Why the groups could not be read, when asking again may help. */
  failed: Failed | null;
  /** What the kind of probe adds under the texts. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={2} title="Where" />
      {failed !== null && <RetryBanner failed={failed} />}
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
        <GroupsField {...groups} />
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
            description={newGroup.hint}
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
      {children}
    </div>
  );
}
