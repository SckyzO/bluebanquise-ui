import { Input } from '@sckyzo/cosmos-react';
import { installLine } from '../../data/probeScript';
import { CopyBlock } from './CopyBlock';
import { RetryBanner, type Failed } from './RetryBanner';
import { StepTitle } from './StepTitle';

const NOTE = 'text-sm text-(--color-text-secondary)';

/** Steps 1 and 2 for a script of the site: its name, and a script to start from. */
export function ScriptFields({
  name,
  error,
  unseen,
  failed,
  held,
  skeleton,
  notChecked,
  onName,
  onCopy,
}: {
  name: string;
  error: string | null;
  /** The site does not say which scripts it has: BBUI cannot tell whether the name is free. */
  unseen: boolean;
  /** Why they could not be read, when asking again may help. */
  failed: Failed | null;
  /** Why there is no script to show, when `skeleton` is null. */
  held: string | null;
  skeleton: string | null;
  notChecked: boolean;
  onName(name: string): void;
  onCopy(done: boolean): void;
}) {
  return (
    <>
      <div className="flex flex-col gap-3">
        <StepTitle n={1} title="What it is" />
        {failed !== null && <RetryBanner failed={failed} />}
        <Input
          label="Name"
          className="font-mono"
          autoComplete="off"
          spellCheck={false}
          value={name}
          description="A name that starts with ssh_ runs on the host. Any other runs on the management host, with the host's name first."
          error={error ?? undefined}
          onChange={(e) => onName(e.target.value)}
        />
        {unseen && (
          <p className={NOTE}>
            BBUI cannot see this site&apos;s scripts: check that this name is free.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-3">
        <StepTitle n={2} title="Start from this" />
        {skeleton === null ? (
          <p className={NOTE}>{held}</p>
        ) : (
          <CopyBlock
            name={name}
            file={name}
            code={skeleton}
            copy={`${skeleton}\n`}
            onCopy={onCopy}
          />
        )}
        <p className={NOTE}>
          0 is healthy, 2 is an error{notChecked && ', 3 is not checked'}. A command that fails is
          never “no error found”.
        </p>
      </div>
    </>
  );
}

const COMMAND_PLACE = 'management host, as root';

/** Step 3 for a script of the site. `name` is null while there is no script to install. */
export function ScriptInstall({
  name,
  listed,
  onCopy,
}: {
  name: string | null;
  /** The site gives the list of its scripts. */
  listed: boolean;
  onCopy(done: boolean): void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={3} title="Install it on the management host" />
      {name !== null && (
        <CopyBlock
          name={COMMAND_PLACE}
          file={COMMAND_PLACE}
          code={installLine(name)}
          copy={`${installLine(name)}\n`}
          onCopy={onCopy}
        />
      )}
      <p className={NOTE}>
        BBUI never sends a script: it would run as root on every host of the group. Keep yours with
        the inventory, and install it from your playbook.
      </p>
      <p className={NOTE}>
        Once it is there, {listed ? 'it is in the list of' : 'type its name in'} “Probe of the
        pack”: try it on one host, then add it to a group.
      </p>
    </div>
  );
}
