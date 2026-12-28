import { Combobox, Input, type ComboboxOption } from '@sckyzo/cosmos-react';
import { PACK_SCRIPTS, checkLabel, whatItChecks } from '../../data/checks';
import { runsOverSsh } from '../../data/rules';
import { StepTitle } from './StepTitle';

// The field shows the label of the option, and searches in it: the script's name is part of it.
const OPTIONS: ComboboxOption[] = PACK_SCRIPTS.map(({ name }) => ({
  value: name,
  label: `${checkLabel(name)} ${name}`,
}));

/** The script a text names. A label typed whole reads as the option, so it is that option. */
function scriptOf(text: string): string {
  const typed = text.trim();
  return OPTIONS.find((o) => o.label === typed)?.value ?? typed;
}

function describe(probe: string): string | undefined {
  if (probe === '') return undefined;
  const what = whatItChecks(probe);
  if (what === null) {
    return 'BBUI does not know this script. If it is not on the management host, every host fails at its first pass.';
  }
  return `${what} ${runsOverSsh(probe) ? 'Runs on the host, over SSH.' : 'Runs on the management host.'}`;
}

/** Step 1 for a probe of the pack: its script, one of the pack's or typed by name, and its arguments. */
export function PackProbeFields({
  probe,
  probeError,
  args,
  argsError,
  onProbe,
  onArgs,
}: {
  probe: string;
  probeError: string | null;
  args: string;
  argsError: string | null;
  onProbe(probe: string): void;
  onArgs(args: string): void;
}) {
  const script = PACK_SCRIPTS.find((s) => s.name === probe);
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={1} title="What it checks" />
      <Combobox
        label="Probe"
        options={OPTIONS}
        allowCustomValue
        value={probe}
        onChange={(text) => onProbe(scriptOf(text))}
        helperText={describe(probe)}
        error={probeError ?? undefined}
      />
      <Input
        label="Arguments"
        required={script?.needsArgs}
        className="font-mono"
        autoComplete="off"
        spellCheck={false}
        value={args}
        description={script?.usage ?? undefined}
        error={argsError ?? undefined}
        onChange={(e) => onArgs(e.target.value)}
      />
    </div>
  );
}
