import { Button, Input, Modal, Textarea } from '@sckyzo/cosmos-react';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { focusIfLost } from '../app/focus';
import { useRole } from '../app/role';
import type { Snapshot } from '../data/model';
import { countedNames, fold } from '../data/nodeset';
import { useSnapshot, useSource } from '../data/source';
import { parseNodeset, validateNote } from '../data/validate';
import { NOTE_ASK } from './actionAsks';
import { nodesText } from './actions/actionText';
import { ScrollRegion } from './ScrollRegion';
import { useFormWrite } from './useStoreWrite';

const selectHosts = (s: Snapshot) => s.hosts;

/** A set that goes on to the next line after a comma, inside brackets too. */
const breakable = (set: string): ReactNode =>
  set.split(',').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          ,<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));

/**
 * The keys of a comment, as Cosmos's `CommentComposer` has them with `submitOnEnter`: Enter sends
 * the form, Shift+Enter adds a line. The keyboard of a touch screen has no Shift+Enter: Enter adds
 * a line there. Ctrl+Enter or Cmd+Enter sends everywhere.
 */
function sendOnEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  // The Enter that ends a word of an input method; Safari sends it late, with the key code 229.
  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
  const addsLine = e.shiftKey || window.matchMedia?.('(pointer: coarse)').matches;
  if (addsLine && !e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  e.currentTarget.form?.requestSubmit();
}

/**
 * Adds a note on a node set. The set is checked against the inventory, the note as the host
 * page's is (`validateNote`): Add note stays disabled until both are valid, so a set refused in
 * part, or a text the store would refuse, sends nothing. It closes once the store has the note;
 * until then the button is disabled and the fields are read only, as what is typed then would be
 * lost. A note the store refuses leaves it open, and the toast says why. A note may have several
 * lines, and Enter sends it.
 * Given `hosts`, the set is fixed: the menus' Add note… asks the note alone. The title names one
 * node; it counts more, with the set under it, in a box that scrolls past a few lines.
 */
export function NoteDialog({
  hosts: fixed,
  returnFocus,
  onClose,
}: {
  /** The nodes the note goes on, when the dialog does not ask them. */
  hosts?: string[];
  /** Where the focus goes back to when it closes; by default, what had it when it opened. */
  returnFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { store } = useSource();
  const addButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(addButton);
  const { user } = useRole();
  const hosts = useSnapshot(selectHosts);
  const [nodes, setNodes] = useState('');
  const [text, setText] = useState('');
  const nodesField = useRef<HTMLInputElement>(null);
  const noteField = useRef<HTMLTextAreaElement>(null);
  // When the opener goes away with the write, the page heading takes the focus, as ReasonDialog does.
  useEffect(() => focusIfLost, []);

  const known = useMemo(() => new Set(hosts.map((h) => h.name)), [hosts]);
  const parsed = useMemo(
    () => parseNodeset(nodes, (name) => (known.has(name) ? null : `Not in the inventory: ${name}`)),
    [nodes, known]
  );
  const set = fixed ?? ('hosts' in parsed ? parsed.hosts : null);
  const noteError = validateNote(text);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (set === null || noteError !== null) return;
    const done = `Note added to ${countedNames(set)}`;
    if (await storeWrite(done, () => store.addNote(set, text.trim(), user))) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      initialFocus={fixed === undefined ? nodesField : noteField}
      returnFocus={returnFocus}
    >
      <Modal.Header
        title={fixed === undefined ? 'Add a note' : `Add a note to ${nodesText(fixed)}`}
        description={NOTE_ASK.text}
        onClose={onClose}
      />
      <form onSubmit={add} noValidate>
        <Modal.Body className="space-y-4">
          {fixed !== undefined && fixed.length > 1 && (
            <div className="flex max-h-22 flex-col text-sm">
              <ScrollRegion label="Nodes">
                <p className="font-mono wrap-anywhere">{breakable(fold(fixed))}</p>
              </ScrollRegion>
            </div>
          )}
          {fixed === undefined && (
            <Input
              label="Nodes"
              className="font-mono"
              placeholder="c[001-004]"
              value={nodes}
              autoComplete="off"
              spellCheck={false}
              error={nodes.trim() === '' || 'hosts' in parsed ? undefined : parsed.error}
              ref={nodesField}
              readOnly={sending}
              onChange={(e) => setNodes(e.target.value)}
            />
          )}
          <Textarea
            ref={noteField}
            label={NOTE_ASK.field}
            labelTrailing={
              <span className="font-mono text-xs text-(--color-text-secondary)">
                {[...text.trim()].length}/{NOTE_ASK.max}
              </span>
            }
            rows={3}
            value={text}
            readOnly={sending}
            onKeyDown={sendOnEnter}
            // An empty field is not an error yet: Add note is disabled, and the label says what
            // is expected.
            error={text.trim() === '' ? undefined : (noteError ?? undefined)}
            onChange={(e) => setText(e.target.value)}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            ref={addButton}
            type="submit"
            disabled={set === null || noteError !== null || sending}
          >
            {NOTE_ASK.confirm}
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
