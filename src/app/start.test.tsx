import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { start } from './start';
import { startDemo } from './startDemo';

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
async function open(path: string, hasLogin = true) {
  window.history.replaceState(null, '', path);
  const started = startDemo(hasLogin);
  const place = document.createElement('div');
  document.body.append(place);
  root = createRoot(place);
  await act(() => start(root, '/', 'demo', { demo: () => Promise.resolve(started), live: noLive }));
  return started;
}
async function reload(path: string) {
  act(() => root.unmount());
  document.body.replaceChildren();
  return open(path);
}

const nameField = () => screen.getByLabelText<HTMLInputElement>('User name');
const passwordField = () => screen.getByLabelText<HTMLInputElement>('Password');
const logInButton = () => screen.getByRole('button', { name: 'Log in' });
function logIn(name: string, password = 'demo') {
  fireEvent.change(nameField(), { target: { value: name } });
  fireEvent.change(passwordField(), { target: { value: password } });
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

describe('Log out', () => {
  it('gives the page to the next one, with nothing of the one before', async () => {
    const { source } = await open('/profile');
    logIn('jdoe');
    await act(() => source.store.claim(['c001'], 'jdoe', false));
    expect(source.getSnapshot().board.me.user).toBe('jdoe');
    logOut('jdoe');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveValue('');
    expect(passwordField()).toHaveValue('');

    // Before the first render of the app: no page may draw the board of the one before.
    const seen: string[] = [];
    const read = source.getSnapshot;
    vi.spyOn(source, 'getSnapshot').mockImplementation(() => {
      const snapshot = read();
      seen.push(snapshot.board.me.user);
      return snapshot;
    });
    logIn('alice');
    openMenu('alice');
    // The last reads of the login page come first.
    expect(seen.slice(seen.indexOf('alice'))).not.toContain('jdoe');
    expect(source.getSnapshot().board.me.user).toBe('alice');
    // The world goes on: what jdoe did is there, and is theirs.
    const claim = source.getSnapshot().board.claims.find(({ hosts }) => hosts.includes('c001'));
    expect(claim?.by).toBe('jdoe');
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
    const { source } = await reload('/profile');
    openMenu('alice');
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
