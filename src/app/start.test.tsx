import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNTS } from '../sim/accounts';
import { PORTRAITS } from '../sim/portraits';
import { saveAvatar } from './avatar';
import { start } from './start';
import { startDemo } from './startDemo';
import type { Started } from './started';

const noLive = () => Promise.reject(new Error('not a live site'));

let root: Root;
// jsdom has no scrollIntoView, which the tab list calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ clusterName: 'atlas' })));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

/** Opens the demo at `path`, as a browser does: each call is a load of the page, a new world. */
async function open(path: string, hasLogin = true, onStarted = (_: Started) => {}) {
  window.history.replaceState(null, '', path);
  const started = startDemo(hasLogin);
  onStarted(started);
  const place = document.createElement('div');
  document.body.append(place);
  root = createRoot(place);
  await act(() => start(root, '/', 'demo', { demo: () => Promise.resolve(started), live: noLive }));
  return started;
}
async function reload(path: string, onStarted?: (started: Started) => void) {
  act(() => root.unmount());
  document.body.replaceChildren();
  return open(path, true, onStarted);
}
/** Whose board each read of the cluster gives, from now on. */
function readersOf({ source }: Started): string[] {
  const seen: string[] = [];
  const read = source.getSnapshot;
  vi.spyOn(source, 'getSnapshot').mockImplementation(() => {
    const snapshot = read();
    seen.push(snapshot.board.me.user);
    return snapshot;
  });
  return seen;
}

const nameField = () => screen.getByLabelText<HTMLInputElement>('User name');
const passwordField = () => screen.getByLabelText<HTMLInputElement>('Password');
const logInButton = () => screen.getByRole('button', { name: 'Log in' });
function fillIn(name: string, password = 'demo') {
  fireEvent.change(nameField(), { target: { value: name } });
  fireEvent.change(passwordField(), { target: { value: password } });
}
function logIn(name: string, password?: string) {
  fillIn(name, password);
  fireEvent.click(logInButton());
}
function openMenu(user: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(user) }));
  return within(screen.getByRole('menu'));
}
function logOut(user: string) {
  fireEvent.click(openMenu(user).getByRole('menuitem', { name: 'Log out' }));
}

describe('the demo without its login page', () => {
  it('opens as jdoe, who switches role and cannot log out', async () => {
    await open('/profile', false);
    expect(screen.queryByLabelText('Password')).toBeNull();
    const menu = openMenu('jdoe');
    expect(menu.getByRole('menuitem', { name: /^Viewer:/ })).toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: 'Log out' })).toBeNull();
  });
});

describe('the login page of the demo', () => {
  it('shows nothing of the cluster, and starts in the name', async () => {
    await open('/');
    expect(screen.getByRole('heading', { name: 'BlueBanquise UI' })).toBeInTheDocument();
    expect(screen.getByText('A demo on a simulated cluster of 488 hosts.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(nameField()).toHaveFocus();
  });

  it.each([
    ['jdoe', 'operator'],
    ['alice', 'operator'],
    ['mlefevre', 'admin'],
    ['guest', 'viewer'],
  ])('logs %s in as %s, once their name has filled the form in', async (user, role) => {
    await open('/profile');
    fireEvent.click(screen.getByRole('button', { name: `${user} ${role}` }));
    expect(nameField()).toHaveValue(user);
    expect(passwordField()).toHaveValue('demo');
    expect(logInButton()).toHaveFocus();
    fireEvent.click(logInButton());
    expect(screen.queryByLabelText('Password')).toBeNull();
    const menu = openMenu(user);
    expect(menu.getByText(role)).toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /^Viewer:/ })).toBeNull();
    expect(menu.queryByText(/the packs/)).toBeNull();
  });

  it.each([
    ['a wrong password', 'alice', 'secret'],
    ['a name nobody has', 'bob', 'demo'],
    ['nothing at all', '', ''],
  ])('refuses %s in words, and keeps the name', async (_, user, password) => {
    await open('/');
    expect(screen.queryByRole('alert')).toBeNull();
    logIn(user, password);
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong user name or password.');
    expect(nameField()).toHaveValue(user);
    expect(passwordField()).toHaveValue('');
    expect(passwordField()).toHaveFocus();
    expect(passwordField()).toHaveAccessibleDescription('Wrong user name or password.');
    expect(sessionStorage).toHaveLength(0);
    // A click on a name starts over: the error was about what it replaces.
    fireEvent.click(screen.getByRole('button', { name: 'alice operator' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(passwordField()).not.toBeInvalid();
    // The next try can be the right one.
    logIn('alice');
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('takes a name with a space around it, as a phone may write it', async () => {
    await open('/profile');
    logIn('alice ');
    openMenu('alice');
  });

  it('opens the page of the address once logged in, and focuses its heading', async () => {
    await open('/hosts/c017');
    logIn('jdoe');
    const heading = await screen.findByRole('heading', { level: 1, name: 'c017' });
    expect(window.location.pathname).toBe('/hosts/c017');
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('tells a viewer how to become an operator', async () => {
    await open('/logs');
    logIn('guest');
    expect(screen.getByText('Log out, then log in as an operator.')).toBeInTheDocument();
  });

  it('says in Profile that the role goes with the account', async () => {
    await open('/profile');
    logIn('guest');
    expect(screen.getByText('Each account of the demo has its own.')).toBeInTheDocument();
  });
});

describe('the portraits of the demo', () => {
  const PHOTO = 'data:image/png;base64,AAAA';
  const pictureIn = (element: HTMLElement) => element.querySelector('img')?.getAttribute('src');
  const trigger = (user: string) =>
    screen.getByRole('button', { name: new RegExp(`^User menu for *${user}$`) });
  /** The cells of Now that name `text`. */
  const whoCells = async (text: string) =>
    (await screen.findAllByRole('cell')).filter((cell) => cell.textContent === text);

  it('gives each account its own, on the login page and in the top bar', async () => {
    expect([...PORTRAITS.keys()]).toEqual(ACCOUNTS.map(({ user }) => user));
    expect(new Set(PORTRAITS.values()).size).toBe(ACCOUNTS.length);
    await open('/profile');
    for (const { user, role } of ACCOUNTS) {
      const button = screen.getByRole('button', { name: `${user} ${role}` });
      expect(pictureIn(button)).toBe(PORTRAITS.get(user));
    }
    logIn('alice');
    expect(pictureIn(trigger('alice'))).toBe(PORTRAITS.get('alice'));
    openMenu('alice');
    expect(pictureIn(screen.getByRole('menu'))).toBe(PORTRAITS.get('alice'));
  });

  it('shows them in the thread of an issue', async () => {
    await open('/operations?issue=c098');
    logIn('jdoe');
    const thread = await screen.findByRole('list', { name: 'Thread' });
    const entries = await within(thread).findAllByRole('listitem');
    const pictures = entries.map(pictureIn);
    expect(pictures).toContain(PORTRAITS.get('alice'));
    expect(pictures).not.toContain(undefined);
  });

  it('shows them where a name has an avatar', async () => {
    await open('/operations');
    logIn('jdoe');
    for (const [text, user] of [
      ['mlefevre', 'mlefevre'],
      ['alice', 'alice'],
      ['you', 'jdoe'],
    ] as const) {
      const cells = await whoCells(text);
      expect(cells).not.toHaveLength(0);
      for (const cell of cells) expect(pictureIn(cell)).toBe(PORTRAITS.get(user));
    }
  });

  it('leaves its place to the photo set in Profile, which can then be removed', async () => {
    await open('/profile');
    logIn('jdoe');
    // A portrait is no photo.
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    act(() => void saveAvatar(PHOTO));
    expect(pictureIn(trigger('jdoe'))).toBe(PHOTO);
    fireEvent.click(screen.getByRole('link', { name: 'Operations' }));
    const mine = await whoCells('you');
    expect(mine).not.toHaveLength(0);
    for (const cell of mine) expect(pictureIn(cell)).toBe(PHOTO);
    for (const cell of await whoCells('alice'))
      expect(pictureIn(cell)).toBe(PORTRAITS.get('alice'));
    fireEvent.click(openMenu('jdoe').getByRole('menuitem', { name: 'Profile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(pictureIn(trigger('jdoe'))).toBe(PORTRAITS.get('jdoe'));
  });
});

describe('Log out', () => {
  it('gives the page to the next one, with nothing of the one before', async () => {
    const started = await open('/profile');
    const { source } = started;
    logIn('jdoe');
    await act(() => source.store.claim(['c001'], 'jdoe', false));
    expect(source.getSnapshot().board.me.user).toBe('jdoe');
    logOut('jdoe');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveValue('');
    expect(passwordField()).toHaveValue('');

    // From the click on: no page may draw the board of the one before, not even once.
    fillIn('alice');
    const seen = readersOf(started);
    fireEvent.click(logInButton());
    openMenu('alice');
    expect(seen).toContain('alice');
    expect(seen).not.toContain('jdoe');
    expect(source.getSnapshot().board.me.user).toBe('alice');
    // The world goes on: what jdoe did is there, and is theirs.
    const claim = source.getSnapshot().board.claims.find(({ hosts }) => hosts.includes('c001'));
    expect(claim?.by).toBe('jdoe');
  });

  it('leaves the cluster running while nobody is logged in', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date', 'performance'] });
    try {
      const { source } = await open('/profile');
      logIn('jdoe');
      logOut('jdoe');
      const before = source.getSnapshot().now;
      act(() => void vi.advanceTimersByTime(10_000));
      expect(source.getSnapshot().now).toBeGreaterThanOrEqual(before + 9_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the messages of the one before with it', async () => {
    await open('/profile');
    logIn('jdoe');
    act(() => void toast.error('Drain c001: refused', { duration: Infinity }));
    expect(await screen.findByText('Drain c001: refused')).toBeInTheDocument();
    logOut('jdoe');
    logIn('guest');
    // One of guest's own shows that the messages are drawn.
    act(() => void toast.success('Saved'));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByText('Drain c001: refused')).toBeNull();
  });

  it('keeps the next one on their page when a scenario was under way', async () => {
    const { director } = await open('/profile');
    logIn('jdoe');
    act(() => {
      director!.select(director!.scenarios[0]!.id);
      director!.next();
    });
    expect(window.location.pathname).not.toBe('/profile');
    fireEvent.click(openMenu('jdoe').getByRole('menuitem', { name: 'Profile' }));
    logOut('jdoe');
    logIn('alice');
    openMenu('alice');
    expect(window.location.pathname).toBe('/profile');
  });

  it('asks first when Settings holds unsaved changes', async () => {
    await open('/settings');
    logIn('mlefevre');
    const field = screen.getByLabelText('Cluster name');
    fireEvent.change(field, { target: { value: 'orion' } });
    logOut('mlefevre');
    const answer = (name: string) => {
      const ask = screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
      fireEvent.click(within(ask).getByRole('button', { name }));
    };
    answer('Keep editing');
    expect(screen.getByLabelText('Cluster name')).toHaveValue('orion');
    logOut('mlefevre');
    answer('Discard');
    expect(nameField()).toBeInTheDocument();
  });
});

describe('a reload of the demo', () => {
  it('keeps who is logged in', async () => {
    await open('/profile');
    logIn('alice');
    let seen: string[] = [];
    const { source } = await reload('/profile', (started) => {
      seen = readersOf(started);
    });
    openMenu('alice');
    expect(seen).toContain('alice');
    expect(seen).not.toContain('jdoe');
    expect(source.getSnapshot().board.me.user).toBe('alice');
  });

  it('keeps nobody after a Log out', async () => {
    await open('/profile');
    logIn('alice');
    logOut('alice');
    await reload('/profile');
    expect(nameField()).toBeInTheDocument();
  });

  it('asks again when what the tab kept is no account', async () => {
    sessionStorage.setItem('bbui.demo.user', 'bob');
    await open('/profile');
    expect(nameField()).toBeInTheDocument();
  });

  it('logs in all the same in a browser that keeps nothing', async () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);
    await open('/profile');
    logIn('alice');
    logOut('alice');
    expect(nameField()).toBeInTheDocument();
  });
});
