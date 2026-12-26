// What a check of Supervision printed. It says first what it is doing ("Checking dmesg for …"),
// then what it found, one line each.

const PROBLEM = /^(critical|error|fail|warning)/i;
const ROUTINE = /^(checking|ok)\b/i;

/**
 * The line that says why a check failed, for the one line a list gives it: the first that names a
 * problem, else the first that is neither a step nor a success, else the first. '' for no output.
 */
export function causeOf(output: string): string {
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  return (
    lines.find((line) => PROBLEM.test(line)) ??
    lines.find((line) => !ROUTINE.test(line)) ??
    lines[0] ??
    ''
  );
}
