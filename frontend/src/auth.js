/**
 * Google sign-in, on the browser's side (see backend/auth.py for the flow),
 * after Bob Dondero's PennyReactViteGoogle example.
 *
 * The access token, the refresh token and what the site shows of the user are
 * kept in sessionStorage, so each browser tab signs in on its own and closing
 * it signs out. Every component reads them through this module:
 *
 * - main.jsx calls `completeSignIn` before the first render, which exchanges
 *   the nonce that the API put in the URL for tokens.
 * - `signIn` and `signOut` leave the page for the API's /login and /logoutapp.
 * - `authorizedFetch` sends a request that needs a signed-in user.
 * - `useAuth.js` gives a component the session and follows its changes.
 */

import { API_URL } from './api.js';
import { readLanguage, withLanguage } from './language.js';

const STORAGE_KEY = 'session';

/**
 * The `signin_error` codes the API puts in the URL that the site has words
 * for (SignInButton.jsx shows them as signIn.messages.<code>); any other is
 * shown as 'failed'. The notice 'expired' comes from the site itself.
 */
const SIGN_IN_ERRORS = ['cancelled', 'unverified', 'failed'];

/**
 * Reads the session kept in this tab, if there is one.
 *
 * @returns {?object} The session, or null when nobody is signed in or the
 *   browser does not allow storage.
 */
function readStoredSession() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    return stored?.user && stored.accessToken && stored.refreshToken ? stored : null;
  } catch {
    return null;
  }
}

/**
 * The state components see, replaced (never changed in place) on every change:
 * `session` is { user: {name, email, is_admin}, accessToken, refreshToken } or
 * null, and `message` the code of a notice about signing in ('cancelled',
 * 'unverified', 'failed' or 'expired'; see SIGN_IN_ERRORS), or ''.
 */
let state = { session: readStoredSession(), message: '' };
const listeners = new Set();

/**
 * Replaces part of the state, keeps the session in sessionStorage and tells
 * the components.
 *
 * @param {object} changes The parts to replace: session, message or both.
 */
function setState(changes) {
  state = { ...state, ...changes };
  try {
    if (state.session) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state.session));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the session lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

/**
 * Returns the current state, for useSyncExternalStore.
 *
 * @returns {{session: ?object, message: string}} The state.
 */
export function getAuthState() {
  return state;
}

/**
 * Calls a function after every change of the state, for useSyncExternalStore.
 *
 * @param {function(): void} listener The function to call.
 * @returns {function(): void} Stops the calls.
 */
export function subscribeToAuth(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forgets the tokens, which signs this tab out. */
export function clearSession() {
  setState({ session: null });
}

/** Puts away the notice about signing in. */
export function dismissMessage() {
  setState({ message: '' });
}

/** Leaves for Google's sign-in page, to come back to the page being viewed. */
export function signIn() {
  const page = window.location.pathname + window.location.search;
  window.location.assign(`${API_URL}/login?originalurl=${encodeURIComponent(page)}`);
}

/**
 * Signs out. The tokens are forgotten first, so this works even when the API
 * cannot be reached; the API then sends the browser to /logout, in the
 * language of the page being viewed (?lang=, see language.js).
 */
export function signOut() {
  clearSession();
  const language = readLanguage(new URLSearchParams(window.location.search));
  window.location.assign(withLanguage(`${API_URL}/logoutapp`, language));
}

/**
 * Asks the API whether sign-in is set up.
 *
 * Only a clear answer that it is off hides the Sign in button. Any other
 * outcome counts as on: some ad blockers block the request to /health, and
 * the API can fail it while it wakes up, and in both cases sign-in itself
 * still works, so hiding the button would lock the visitor out for nothing.
 *
 * @returns {Promise<boolean>} False only when the API answers that sign-in
 *   is off.
 */
export async function isSignInAvailable() {
  try {
    const response = await fetch(`${API_URL}/health`);
    if (!response.ok) {
      return true;
    }
    const health = await response.json();
    return health.sign_in !== false;
  } catch {
    return true;
  }
}

/**
 * Finishes a sign-in when the URL says the visitor is coming back from one:
 * exchanges its `nonce` for tokens, or turns its `signin_error` into a notice.
 * Both are taken out of the URL, whose other parameters stay.
 *
 * @returns {Promise<void>} Resolves when done; it never rejects, so the page
 *   always renders.
 */
export async function completeSignIn() {
  const url = new URL(window.location.href);
  const nonce = url.searchParams.get('nonce');
  const error = url.searchParams.get('signin_error');
  if (nonce === null && error === null) return;

  url.searchParams.delete('nonce');
  url.searchParams.delete('signin_error');
  window.history.replaceState(window.history.state, '', url);

  if (nonce === null) {
    setState({ message: SIGN_IN_ERRORS.includes(error) ? error : 'failed' });
    return;
  }
  try {
    const response = await fetch(`${API_URL}/api/gettokens?nonce=${encodeURIComponent(nonce)}`);
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const data = await response.json();
    setState({
      session: {
        user: data.user, accessToken: data.access_token, refreshToken: data.refresh_token,
      },
      message: '',
    });
  } catch {
    setState({ message: 'failed' });
  }
}

/** The refresh under way, shared by everyone who asks for one meanwhile. */
let refreshUnderWay = null;

/**
 * Asks the API for a new access token and keeps it.
 *
 * @returns {Promise<boolean>} Whether there is a new access token.
 */
async function requestAccessToken() {
  const { session } = state;
  if (!session) return false;
  let response;
  let data = null;
  try {
    response = await fetch(`${API_URL}/api/refreshaccesstoken`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.refreshToken}` },
    });
    if (response.ok) data = await response.json();
  } catch {
    return false; // The API could not be reached: stay signed in and try again later.
  }
  // The visitor signed out meanwhile: do not sign them back in.
  if (state.session !== session) return false;
  if (response.status === 401) {
    setState({ session: null, message: 'expired' });
    return false;
  }
  if (!data?.access_token) return false;
  setState({ session: { ...session, accessToken: data.access_token } });
  return true;
}

/**
 * Renews the access token of a signed-in visitor. A refresh token that is no
 * longer accepted signs the visitor out, with a notice.
 *
 * @returns {Promise<boolean>} Whether there is a new access token.
 */
export function refreshAccessToken() {
  if (!refreshUnderWay) {
    refreshUnderWay = requestAccessToken().finally(() => { refreshUnderWay = null; });
  }
  return refreshUnderWay;
}

/**
 * Sends a request to the API as the signed-in user. If the access token has
 * expired, it is renewed and the request sent once more.
 *
 * @param {string} path The API path, e.g. "/api/getuserinfo".
 * @param {object} [options] Options for fetch; its headers must be a plain object.
 * @returns {Promise<Response>} The response; its status is 401 when the
 *   visitor has to sign in.
 */
export async function authorizedFetch(path, options = {}) {
  const send = () => fetch(`${API_URL}${path}`, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${state.session?.accessToken ?? ''}` },
  });
  const response = await send();
  if (response.status !== 401 || !(await refreshAccessToken())) return response;
  return send();
}
