/**
 * Pebbles, candles and yahrzeit reminders, on the browser's side: the
 * requests to the API's tribute routes (backend/tributes.py) and the helpers
 * that write their answers out for the record pane.
 *
 * Reading a record's tributes is public; a signed-in visitor's request also
 * carries their access token, so the answer says what they have done there.
 * Every write goes through `authorizedFetch` (auth.js), which renews an
 * expired access token and asks once more. The writes that add or change
 * content also carry a one-time Cloudflare Turnstile token (turnstile.js),
 * which the API checks for bots; the API checks the access token first, so
 * the retry after a renewal can reuse it.
 *
 * Failures are TributeErrors named by a code (the API's `code`, e.g.
 * 'pebble_limit', or one of this module's), which `tributeErrorText` writes
 * out in the visitor's language. The helpers that write things out take
 * i18next's `t`, and the language for dates (locale files, `remember.`).
 */

import { API_URL, errorText } from './api.js';
import { authorizedFetch, getAuthState } from './auth.js';
import { dateLocale } from './language.js';
import { formatHebrewDate } from './recordDates.js';
import { TOKEN_HEADER, getBotToken } from './turnstile.js';

/**
 * The relations a pebble's author can choose, in the order offered, as the
 * API stores them (backend/tributes.py › RELATIONS, which must agree). The
 * locale files hold their words (remember.relations.<key>).
 */
export const RELATIONS = [
  'child', 'grandchild', 'great_grandchild', 'other_relative', 'family_friend', 'other',
];

/** The longest message a pebble can carry, in characters (as the API allows). */
export const MAX_MESSAGE_LENGTH = 500;

const LOAD_FAILED = 'tributes_load_failed';
const REQUEST_FAILED = 'request_failed';
const SIGN_IN_AGAIN = 'sign_in_again';
// No Turnstile token could be had; the API's own refusal has the same code.
const BOT_CHECK_FAILED = 'bot_check_failed';

/** An answer from the API that is not a success, with its code and data. */
export class TributeError extends Error {
  /**
   * @param {string} code What went wrong: the API's code (e.g. 'pebble_limit')
   *   or one of this module's ('tributes_load_failed', 'request_failed',
   *   'sign_in_again').
   * @param {number} status The HTTP status, or 0 when the API could not be reached.
   * @param {?object} data The answer's JSON, e.g. { next_pebble_at } for a 409.
   */
  constructor(code, status, data = null) {
    super(code);
    this.name = 'TributeError';
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

/**
 * Writes out what went wrong with a request, in the visitor's language,
 * with the date the answer gives where the message names one (the next
 * pebble, the candle going out, the end of a block on messages).
 *
 * @param {Error} error A TributeError, or any other error.
 * @param {function} t i18next's translation function.
 * @param {string} language The language code, for the date.
 * @returns {string} The message.
 */
export function tributeErrorText(error, t, language) {
  const data = error?.data ?? {};
  const moment = data.next_pebble_at || data.burns_until || data.blocked_until;
  const date = moment ? formatDay(new Date(moment), language) : '';
  return errorText(t, error?.code ?? REQUEST_FAILED, { date });
}

/**
 * Reads an answer's JSON, or null when it has none.
 *
 * @param {Response} response The answer.
 * @returns {Promise<?object>} Its JSON, or null.
 */
async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Sends a request that needs a signed-in visitor and reads its answer.
 *
 * @param {string} path The API path, e.g. "/api/persons/<id>/candles".
 * @param {string} method 'POST', 'PATCH' or 'DELETE'.
 * @param {?object} [body] The JSON body, if any.
 * @param {?string} [botAction] For a write the API checks for bots, what it
 *   is ('pebble', 'candle', 'reminder'); a Turnstile token is then sent with it.
 * @returns {Promise<?object>} The answer's JSON (null for 204).
 * @throws {TributeError} When no Turnstile token can be had, or the API cannot
 *   be reached or refuses the request; its code is the API's when there is one.
 */
async function send(path, method, body = null, botAction = null) {
  const options = { method, headers: {} };
  if (body !== null) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  if (botAction) {
    let token;
    try {
      token = await getBotToken(botAction);
    } catch {
      throw new TributeError(BOT_CHECK_FAILED, 0);
    }
    if (token) options.headers[TOKEN_HEADER] = token;
  }
  let response;
  try {
    response = await authorizedFetch(path, options);
  } catch {
    throw new TributeError(REQUEST_FAILED, 0);
  }
  const data = await readJson(response);
  if (!response.ok) {
    const code = response.status === 401 ? SIGN_IN_AGAIN : (data?.code || REQUEST_FAILED);
    throw new TributeError(code, response.status, data);
  }
  return data;
}

/**
 * Fetches what a person's record shows beside its photos.
 *
 * @param {string} personId The person's id.
 * @param {AbortSignal} [signal] Cancels the request.
 * @returns {Promise<?object>} The answer of GET /api/persons/<id>/tributes:
 *   sign_in, candles { count, names }, pebbles [...], yahrzeit and me (see
 *   backend/tributes.py › get_tributes), or null when the API has no tribute
 *   tables (503), in which case the record shows nothing of them.
 * @throws {TributeError} When the API cannot be reached or answers with another error.
 */
export async function getTributes(personId, signal) {
  const path = `/api/persons/${encodeURIComponent(personId)}/tributes`;
  let response;
  try {
    response = getAuthState().session
      ? await authorizedFetch(path, { signal })
      : await fetch(`${API_URL}${path}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new TributeError(LOAD_FAILED, 0);
  }
  if (response.status === 503) return null;
  const data = await readJson(response);
  if (!response.ok || !data) throw new TributeError(LOAD_FAILED, response.status, data);
  return data;
}

/**
 * Places a pebble on a person's record.
 *
 * @param {string} personId The person's id.
 * @param {{relation: string, message: string}} pebble The relation key ('' for none)
 *   and the message ('' for none).
 * @returns {Promise<object>} The pebble.
 * @throws {TributeError} 409 with data.next_pebble_at when the 30-day limit applies;
 *   422 when the message is refused.
 */
export function placePebble(personId, pebble) {
  return send(`/api/persons/${encodeURIComponent(personId)}/pebbles`, 'POST', pebble, 'pebble');
}

/**
 * Changes the relation and message of one's own pebble.
 *
 * @param {string} pebbleId The pebble's id.
 * @param {{relation: string, message: string}} pebble The new relation and message.
 * @returns {Promise<object>} The pebble.
 */
export function editPebble(pebbleId, pebble) {
  return send(`/api/pebbles/${encodeURIComponent(pebbleId)}`, 'PATCH', pebble, 'pebble');
}

/**
 * Deletes one's own pebble.
 *
 * @param {string} pebbleId The pebble's id.
 * @returns {Promise<null>} Nothing.
 */
export function deletePebble(pebbleId) {
  return send(`/api/pebbles/${encodeURIComponent(pebbleId)}`, 'DELETE');
}

/**
 * Takes anyone's pebble, with its message, off its record, as an admin (A5).
 * The API keeps it with the status "removed", so it still counts towards its
 * author's 30 days.
 *
 * @param {string} pebbleId The pebble's id.
 * @returns {Promise<null>} Nothing.
 * @throws {TributeError} 403 when the visitor is not an admin; 404 when the
 *   pebble is already gone.
 */
export function removePebbleAsAdmin(pebbleId) {
  return send(`/admin/pebbles/${encodeURIComponent(pebbleId)}`, 'DELETE');
}

/**
 * Lights a candle on a person's record. It burns for 30 days and cannot be put out.
 *
 * @param {string} personId The person's id.
 * @returns {Promise<{burns_until: string}>} When it goes out.
 * @throws {TributeError} 409 with data.burns_until while one is burning.
 */
export function lightCandle(personId) {
  return send(`/api/persons/${encodeURIComponent(personId)}/candles`, 'POST', null, 'candle');
}

/**
 * Starts the reminder emails, the day before each yahrzeit of a person.
 *
 * @param {string} personId The person's id.
 * @returns {Promise<{subscribed: boolean, email: string}>} The masked address they go to.
 */
export function startReminders(personId) {
  return send(`/api/persons/${encodeURIComponent(personId)}/subscription`, 'POST', null, 'reminder');
}

/**
 * Stops the reminder emails for a person.
 *
 * @param {string} personId The person's id.
 * @returns {Promise<null>} Nothing.
 */
export function stopReminders(personId) {
  return send(`/api/persons/${encodeURIComponent(personId)}/subscription`, 'DELETE');
}

/**
 * Asks the API whose reminders an email's unsubscribe link stops, or stops them.
 * The link's token identifies the subscription, so no sign-in is needed.
 *
 * @param {string} token The token in the link.
 * @param {boolean} confirm False to ask, true to stop the reminders.
 * @returns {Promise<?object>} { person, email } (or { unsubscribed, person }),
 *   or null when the link is not valid or its reminders were already stopped.
 * @throws {TributeError} When the API cannot be reached or answers with another error.
 */
export async function unsubscribeLink(token, confirm) {
  let response;
  try {
    response = await fetch(`${API_URL}/api/unsubscribe/${encodeURIComponent(token)}`,
      { method: confirm ? 'POST' : 'GET' });
  } catch {
    throw new TributeError(REQUEST_FAILED, 0);
  }
  if (response.status === 404) return null;
  const data = await readJson(response);
  if (!response.ok || !data) throw new TributeError(data?.code || REQUEST_FAILED, response.status);
  return data;
}

// ═════════════════════════════════════════════════════════════════════════════
// WRITING THINGS OUT
// ═════════════════════════════════════════════════════════════════════════════

/**
 * The words for a relation key, as the pebble dialog offers them ("Grandchild").
 *
 * @param {?string} key A key of RELATIONS, or null.
 * @param {function} t i18next's translation function.
 * @returns {?string} Its label, or null for no relation or an unknown one.
 */
export function relationName(key, t) {
  return RELATIONS.includes(key) ? t(`remember.relations.${key}`) : null;
}

/**
 * The words for a relation key, as a pebble on the record shows them.
 *
 * @param {?string} key A key of RELATIONS, or null.
 * @param {function} t i18next's translation function.
 * @param {string} language The language code, for the lower case.
 * @returns {?string} Its label in lower case, as in "placed a pebble · grandchild", or null.
 */
export function relationLabel(key, t, language) {
  const name = relationName(key, t);
  return name ? name.toLocaleLowerCase(dateLocale(language)) : null;
}

/**
 * Writes out a day, e.g. "21 May 2027", or with its weekday "Friday 21 May
 * 2027" ("21 de mayo de 2027", "viernes, 21 de mayo de 2027" in Spanish).
 *
 * @param {Date} day The day.
 * @param {string} language The language code, e.g. "es".
 * @param {boolean} [withWeekday] Whether to start with the weekday.
 * @returns {string} The day in words.
 */
export function formatDay(day, language, withWeekday = false) {
  return day.toLocaleDateString(dateLocale(language), {
    weekday: withWeekday ? 'long' : undefined, day: 'numeric', month: 'long', year: 'numeric',
  });
}

/**
 * Reads a calendar date the API writes as "2027-05-21" as that day where the
 * visitor is (new Date("2027-05-21") would be midnight in London, and the day
 * before in Argentina).
 *
 * @param {string} text The date.
 * @returns {Date} Midnight at the start of that day, in the visitor's time zone.
 */
export function parseCalendarDate(text) {
  const [year, month, day] = text.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Writes when a pebble was placed, as the feed shows it: "today", "yesterday",
 * "3 Oct" this year, "3 Oct 2025" before.
 *
 * @param {string} timestamp An ISO 8601 time from the API.
 * @param {function} t i18next's translation function.
 * @param {string} language The language code, for the date.
 * @param {Date} [now] The present, for tests.
 * @returns {string} The date in words.
 */
export function describePlaced(timestamp, t, language, now = new Date()) {
  const placed = new Date(timestamp);
  const startOfDay = (moment) => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate());
  const days = Math.round((startOfDay(now) - startOfDay(placed)) / 86400000);
  if (days === 0) return t('remember.today');
  if (days === 1) return t('remember.yesterday');
  return placed.toLocaleDateString(dateLocale(language), {
    day: 'numeric', month: 'short', year: placed.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/**
 * Says who lit the candles burning, like a "like": "Ana", "Ana and Marcos",
 * "you, Ana and 22 others" (after "Lit by"); in Spanish "Ana y Marcos",
 * "vos, Ana y 22 personas más".
 *
 * @param {string[]} names The first names of those who lit them, newest first,
 *   without the visitor's own.
 * @param {number} count How many are burning, the visitor's own included.
 * @param {boolean} mine Whether one of them is the visitor's.
 * @param {function} t i18next's translation function.
 * @returns {string} The sentence's subject, or '' when none burns.
 */
export function describeLighters(names, count, mine, t) {
  const shown = [...(mine ? [t('remember.lighters.you')] : []), ...names.filter(Boolean)].slice(0, 2);
  const others = count - shown.length;
  if (shown.length === 0) return count > 0 ? t('remember.lighters.visitors', { count }) : '';
  if (others <= 0) {
    return shown.length === 1 ? shown[0] : t('remember.lighters.pair', { first: shown[0], second: shown[1] });
  }
  return t('remember.lighters.withOthers', { names: shown.join(', '), count: others });
}

/**
 * Writes out a yahrzeit: its civil day, its Hebrew date and the evening before.
 *
 * @param {object} yahrzeit The API's yahrzeit: civil_date, hebrew_day, hebrew_month, hebrew_year.
 * @param {function} t i18next's translation function.
 * @param {string} language The language code, for the civil dates.
 * @returns {{day: string, hebrew: string, eve: string}} The day with its
 *   weekday, the Hebrew date, and the day before (when the reminder comes and
 *   the yahrzeit begins at sunset).
 */
export function describeYahrzeit(yahrzeit, t, language) {
  const day = parseCalendarDate(yahrzeit.civil_date);
  const eve = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
  return {
    day: formatDay(day, language, true),
    hebrew: formatHebrewDate(yahrzeit.hebrew_day, yahrzeit.hebrew_month, yahrzeit.hebrew_year, t),
    eve: formatDay(eve, language, true),
  };
}
