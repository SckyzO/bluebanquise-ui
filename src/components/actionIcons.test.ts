// The rule of the icons, read in the code of the app: a button has the icon of its action, from
// `ACTION_ICONS`, and an icon alone has a tooltip. It reads the words of the code, not the values: an
// icon that comes in a variable or a prop is not followed.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..');

/** The buttons with no icon, by reason: a word, or a word of one file. Any other needs one. */
const NO_ICON = {
  'only closes': ['Cancel', 'Close', 'components/ReasonDialog.tsx: {cancelLabel}'],
  'only shows something, or goes to it': [
    'Open',
    'Open Customize',
    'Open the plan',
    'Show all',
    'Show all stages',
    'Show them all',
    'components/actions/ActionDialog.tsx: Show the {hosts.length}',
  ],
  'a choice among others, which says by itself that it is taken': [
    'app/Director.tsx: {s.label}',
    'app/Director.tsx: {s.title}',
    'components/probes/QueryFields.tsx: {label}',
    'pages/slurm/ByReason.tsx: {label}',
  ],
  'the same word alone in the bell, the banner and the count': ['Mark as seen'],
};

/** Files that take an icon from lucide-react for a button, and why. */
const OWN_ICONS: Record<string, string> = {
  'app/Director.tsx': 'the controls of the demo, which no site has',
  'components/ToggleChip.tsx': 'a filter: the icon of what it filters, a check once it is on',
};

const BUTTONS = ['Button', 'OperatorButton', 'SplitButton', 'Menu.Trigger', 'DrawerButton'];

/** What a person presses, which may be an icon alone. */
const PRESSED = ['Button', 'IconButton', 'Menu.Trigger', 'Popover.Trigger', 'button'];

const TOOLTIPS = ['IconTip', 'Tooltip'];

const parse = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** The names a file imports from lucide-react. */
function lucideOf(source: ts.SourceFile): Set<string> {
  const names = source.statements.flatMap((s) => {
    if (!ts.isImportDeclaration(s) || !s.moduleSpecifier.getText().includes('lucide-react')) {
      return [];
    }
    const bindings = s.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings) ? bindings.elements.map((e) => e.name.text) : [];
  });
  return new Set(names);
}

/** What the rule refuses in a file. `used` gets the entries of `NO_ICON` that it needed. */
function faultsOf(file: string, text: string, used = new Set<string>()): string[] {
  const source = parse(file, text);
  const lucide = lucideOf(source);
  const allowed = Object.values(NO_ICON).flat();
  const faults: string[] = [];

  const check = (node: ts.JsxOpeningElement | ts.JsxSelfClosingElement) => {
    const tag = node.tagName.getText();
    const props = new Map<string, string>();
    let passesOn = false;
    for (const p of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(p)) passesOn ||= p.expression.getText() === 'props';
      else props.set(p.name.getText(), p.initializer?.getText() ?? '');
    }
    const children = ts.isJsxOpeningElement(node) ? node.parent.children : [];
    const word = children
      .map((c) => c.getText())
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    const say = (what: string) => faults.push(`${file}: ${tag} "${word}" ${what}`);

    const element = ts.isJsxOpeningElement(node) ? node.parent : node;
    const around = ts.isJsxElement(element.parent)
      ? element.parent.openingElement.tagName.getText()
      : '';
    const isIcon = children.every((c) => {
      if (!ts.isJsxSelfClosingElement(c)) return c.getText().trim() === '';
      // A plain button may hold a drawing, such as a tile of the map.
      const drawn = c.tagName.getText();
      return tag !== 'button' || lucide.has(drawn) || drawn.startsWith('ACTION_ICONS.');
    });
    const hasTooltip = props.has('tooltip') || TOOLTIPS.includes(around);
    if (PRESSED.includes(tag) && isIcon && !passesOn && !hasTooltip) say('has no tooltip');
    if (
      tag === 'Menu.Item' &&
      (props.get('icon')?.match(/\w+/g) ?? []).some((n) => lucide.has(n))
    ) {
      say('takes its icon from lucide-react, not from ACTION_ICONS');
    }
    // A trigger with no variant draws its own content; a button that passes its props on has theirs.
    if (!BUTTONS.includes(tag) || passesOn) return;
    if (tag === 'Menu.Trigger' && !props.has('variant')) return;
    const icon = props.get('icon');
    if (icon === undefined) {
      const entry = [word, `${file}: ${word}`].find((e) => allowed.includes(e));
      if (entry === undefined) say('has no icon');
      else used.add(entry);
    } else if (/\bundefined\b/.test(icon)) {
      say('has no icon at times');
    } else if (!(file in OWN_ICONS) && (icon.match(/\w+/g) ?? []).some((n) => lucide.has(n))) {
      say('takes its icon from lucide-react, not from ACTION_ICONS');
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) check(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return faults;
}

it('gives every button the icon of its action', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')
  );
  const used = new Set<string>();
  const faults = files.flatMap((f) => faultsOf(f, readFileSync(join(SRC, f), 'utf8'), used));
  expect(faults).toEqual([]);
  // An entry that no button needs any more goes.
  expect(
    Object.values(NO_ICON)
      .flat()
      .filter((e) => !used.has(e))
  ).toEqual([]);
});

it.each([
  ['<Button>Save</Button>', 'has no icon'],
  ['<Button icon={isHere ? ACTION_ICONS.save : undefined}>Save</Button>', 'has no icon at times'],
  ['<Button icon={Save}>Save</Button>', 'takes its icon from lucide-react, not from ACTION_ICONS'],
  ['<Menu.Trigger variant="secondary">Save</Menu.Trigger>', 'has no icon'],
  ['<IconButton aria-label="Save"><ACTION_ICONS.save /></IconButton>', 'has no tooltip'],
  ['<Button icon={ACTION_ICONS.save} aria-label="Save" />', 'has no tooltip'],
  ['<button aria-label="Save"><ACTION_ICONS.save /></button>', 'has no tooltip'],
  ['<Menu.Item icon={Save}>Save</Menu.Item>', 'takes its icon from lucide-react'],
])('refuses %s', (button, fault) => {
  const text = `import { Save } from 'lucide-react';\nexport const a = ${button};`;
  expect(faultsOf('a.tsx', text)).toEqual([expect.stringContaining(fault)]);
});

it.each([
  '<Button icon={ACTION_ICONS.save}>Save</Button>',
  '<Button variant="secondary">Cancel</Button>',
  '<Button {...props} />',
  '<IconButton aria-label="Save" tooltip><ACTION_ICONS.save /></IconButton>',
  '<IconTip content="Save"><Button icon={ACTION_ICONS.save} aria-label="Save" /></IconTip>',
])('takes %s', (button) => {
  expect(faultsOf('a.tsx', `export const a = ${button};`)).toEqual([]);
});
