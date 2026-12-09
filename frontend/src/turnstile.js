/**
 * Cloudflare Turnstile tokens for the writes the API checks for bots
 * (backend/bot_check.py): placing and editing a pebble, lighting a candle
 * and starting yahrzeit reminders.
 *
 * Cloudflare's script is loaded the first time a token is needed, so
 * visitors who only read the archive never load it. A token works once, so
 * every write asks for a new one: getBotToken draws a widget, waits for its
 * token and removes the widget again. The widget is set to Invisible in
 * Cloudflare's dashboard, so normally nothing shows. Should Cloudflare ever
 * want the visitor to tick a box (a Managed widget, or the test key that
 * forces a challenge), the widget appears, in the open dialog if there is
 * one and otherwise at the bottom of the screen, until they do.
 *
 * The widget and its caption follow the site's language. This module reads
 * it, and the caption, from the shared i18next instance rather than taking
 * `t` as an argument like the other plain modules, since it is called deep
 * inside a request (tributes.js › send), far from any component.
 *
 * The site key comes from VITE_TURNSTILE_SITE_KEY when the site is built.
 * Without it no token is asked for, which suits an API without
 * TURNSTILE_SECRET_KEY, whose check is then off too.
 */

import i18n from './i18n.js';

const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim();
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** The request header the API reads the token from. */
export const TOKEN_HEADER = 'X-Turnstile-Token';

/** How long to wait for a token, in milliseconds; long enough to tick a box. */
const TIME_LIMIT = 60000;

/** The script being loaded or loaded already, or null before the first token. */
let scriptLoading = null;

/** Whether the site asks for tokens at all (a site key was set at build time). */
export const botCheckOn = SITE_KEY !== '';

/**
 * Loads Cloudflare's script once. A failed load is forgotten, so the next
 * write tries again.
 *
 * @returns {Promise<object>} window.turnstile.
 */
function loadScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptLoading) {
    scriptLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('Turnstile did not start.'));
      };
      script.onerror = () => {
        scriptLoading = null;
        script.remove();
        reject(new Error('Turnstile could not be loaded.'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptLoading;
}

/**
 * Makes the element the widget is drawn in: inside the open dialog, where
 * the dialog would otherwise keep the visitor from clicking it, or else
 * fixed at the bottom of the screen.
 *
 * @returns {HTMLElement} The element, already in the page.
 */
function makeHolder() {
  const holder = document.createElement('div');
  holder.className = 'bot-check';
  const caption = document.createElement('p');
  caption.className = 'bot-check-caption';
  caption.textContent = i18n.t('botCheck.caption');
  holder.appendChild(caption);
  const dialog = document.querySelector('.modal.show .modal-content');
  if (dialog) holder.classList.add('in-dialog');
  (dialog ?? document.body).appendChild(holder);
  return holder;
}

/**
 * Gets a new one-time Turnstile token for a write.
 *
 * @param {string} action What the write is ('pebble', 'candle', 'reminder'),
 *   which Cloudflare's dashboard counts separately.
 * @returns {Promise<?string>} The token, or null when the site has no site key.
 * @throws {Error} When Cloudflare cannot be loaded, refuses the browser, or
 *   no token comes within TIME_LIMIT.
 */
export async function getBotToken(action) {
  if (!botCheckOn) return null;
  const turnstile = await loadScript();
  const holder = makeHolder();

  return new Promise((resolve, reject) => {
    let widgetId = null;
    let done = false;
    let timer = null;

    /** Settles once: removes the widget and its holder, then resolves or rejects. */
    const finish = (settle, value) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      // Removed after Turnstile's own callback has returned, not during it.
      window.setTimeout(() => {
        try {
          if (widgetId !== null) turnstile.remove(widgetId);
        } catch {
          // The widget is gone already.
        }
        holder.remove();
      }, 0);
      settle(value);
    };
    const fail = (why) => () => {
      finish(reject, new Error(why));
      return true; // tells Turnstile the error is handled, so it logs nothing
    };

    timer = window.setTimeout(fail('No token came in time.'), TIME_LIMIT);
    try {
      widgetId = turnstile.render(holder, {
        sitekey: SITE_KEY,
        action,
        language: i18n.language,          // Cloudflare's own words in the site's language
        appearance: 'interaction-only',  // shown only if the visitor must tick a box
        retry: 'never',                  // a failure is reported, and the visitor tries again
        callback: (token) => finish(resolve, token),
        'error-callback': fail('Turnstile refused the browser.'),
        'timeout-callback': fail('The box was not ticked in time.'),
        'unsupported-callback': fail('This browser is not supported by Turnstile.'),
        'before-interactive-callback': () => holder.classList.add('is-visible'),
      });
    } catch (err) {
      finish(reject, err);
    }
  });
}
