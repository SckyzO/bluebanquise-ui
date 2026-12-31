import { Combobox, Input, type ComboboxOption } from '@sckyzo/cosmos-react';
import { useMemo, type ReactNode } from 'react';
import { checkLabel, whatItChecks, type ProbeScript } from '../../data/checks';
import { runsOverSsh } from '../../data/rules';
import { StepTitle } from './StepTitle';

const NOT_THERE = 'If it is not on the management host, every host fails at its first pass.';

/** `installed` are the scripts that the site gives, null when it does not give them. */
function describe(probe: string, installed: readonly ProbeScript[] | null): string | undefined {
  if (probe === '') return undefined;
  const what = whatItChecks(probe);
  const script = installed?.find((s) => s.name === probe);
  if (script === undefined && what === null) return `BBUI does not know this script. ${NOT_THERE}`;
  if (script === undefined && installed !== null) {
    return `This site's Supervision does not list this script. ${NOT_THERE}`;
  }
  const place = (script?.onHost ?? runsOverSsh(probe)) ? 'host, over SSH' : 'management host';
  return `${what === null ? '' : `${what} `}Runs on the ${place}.`;
}

/**
 * Step 1 for a probe of the pack: its script, one of `scripts` or typed by name, and its arguments. The
 * panel that tests one has the same step.
 */
export function PackProbeFields({
  scripts,
  installed,
  isListOnly = false,
  note,
  probe,
  probeError,
  args,
  argsError,
  onProbe,
  onArgs,
}: {
  /** The scripts to list. */
  scripts: readonly ProbeScript[];
  /** Every script that the site gives, null when it does not give them. */
  installed: readonly ProbeScript[] | null;
  /** Takes no name that is not in the list. */
  isListOnly?: boolean;
  /** Under the arguments, with what the script says of them. */
  note?: ReactNode;
  probe: string;
  probeError: string | null;
  args: string;
  argsError: string | null;
  onProbe(probe: string): void;
  onArgs(args: string): void;
}) {
  const script = scripts.find((s) => s.name === probe);
  // The field shows the label of the option, and searches in it: the script's name is part of it.
  const options = useMemo(
    (): ComboboxOption[] =>
      scripts.map(({ name }) => ({ value: name, label: `${checkLabel(name)} ${name}` })),
    [scripts]
  );
  /** The script a text names. A label typed whole reads as the option, so it is that option. */
  const scriptOf = (text: string): string => {
    const typed = text.trim();
    return options.find((o) => o.label === typed)?.value ?? typed;
  };
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={1} title="What it checks" />
      <Combobox
        label="Probe"
        options={options}
        allowCustomValue={!isListOnly}
        value={probe}
        onChange={(text) => onProbe(scriptOf(text))}
        helperText={describe(probe, installed)}
        error={probeError ?? undefined}
      />
      <Input
        label="Arguments"
        required={script?.needsArgs}
        className="font-mono"
        autoComplete="off"
        spellCheck={false}
        value={args}
        description={script?.usage ? `Usage from the script: ${script.usage}` : undefined}
        error={argsError ?? undefined}
        onChange={(e) => onArgs(e.target.value)}
      />
      {note && <p className="text-xs text-(--color-text-secondary)">{note}</p>}
    </div>
  );
}
