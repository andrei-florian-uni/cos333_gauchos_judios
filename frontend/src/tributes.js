/**
 * Pebbles, candles and yahrzeit reminders, on the browser's side: the
 * requests to the API's tribute routes (backend/tributes.py) and the helpers
 * that write their answers out for the record pane.
 *
 * Reading a record's tributes is public; a signed-in visitor's request also
 * carries their access token, so the answer says what they have done there.
 * Every write goes through `authorizedFetch` (auth.js), which renews an
 * expired access token and asks once more.
 */

import { API_URL } from './api.js';
import { authorizedFetch, getAuthState } from './auth.js';
import { formatHebrewDate } from './recordDates.js';

/**
 * The relations a pebble's author can choose, in the order offered, as the
 * API stores them (backend/tributes.py › RELATIONS, which must agree) with
 * the words the record shows.
 */
export const RELATIONS = [
  { key: 'child', label: 'Child' },
  { key: 'grandchild', label: 'Grandchild' },
  { key: 'great_grandchild', label: 'Great-grandchild' },
  { key: 'other_relative', label: 'Other relative' },
  { key: 'family_friend', label: 'Friend of the family' },
  { key: 'other', label: 'Other' },
];

/** The longest message a pebble can carry, in characters (as the API allows). */
export const MAX_MESSAGE_LENGTH = 500;

const LOAD_FAILED = 'Pebbles and candles could not be loaded.';
const SAVE_FAILED = 'That did not work. Please try again.';

/** An answer from the API that is not a success, with the API's own words and data. */
export class TributeError extends Error {
  /**
   * @param {string} message What to tell the visitor.
   * @param {number} status The HTTP status, or 0 when the API could not be reached.
   * @param {?object} data The answer's JSON, e.g. { next_pebble_at } for a 409.
   */
  constructor(message, status, data = null) {
    super(message);
    this.name = 'TributeError';
    this.status = status;
    this.data = data;
  }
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
 * @returns {Promise<?object>} The answer's JSON (null for 204).
 * @throws {TributeError} When the API cannot be reached or refuses the request;
 *   its message is the API's explanation when there is one.
 */
async function send(path, method, body = null) {
  const options = { method };
  if (body !== null) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await authorizedFetch(path, options);
  } catch {
    throw new TributeError(SAVE_FAILED, 0);
  }
  const data = await readJson(response);
  if (!response.ok) {
    const message = response.status === 401 ? 'Please sign in again.' : (data?.error || SAVE_FAILED);
    throw new TributeError(message, response.status, data);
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
  return send(`/api/persons/${encodeURIComponent(personId)}/pebbles`, 'POST', pebble);
}

/**
 * Changes the relation and message of one's own pebble.
 *
 * @param {string} pebbleId The pebble's id.
 * @param {{relation: string, message: string}} pebble The new relation and message.
 * @returns {Promise<object>} The pebble.
 */
export function editPebble(pebbleId, pebble) {
  return send(`/api/pebbles/${encodeURIComponent(pebbleId)}`, 'PATCH', pebble);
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
  return send(`/api/persons/${encodeURIComponent(personId)}/candles`, 'POST');
}

/**
 * Starts the reminder emails, the day before each yahrzeit of a person.
 *
 * @param {string} personId The person's id.
 * @returns {Promise<{subscribed: boolean, email: string}>} The masked address they go to.
 */
export function startReminders(personId) {
  return send(`/api/persons/${encodeURIComponent(personId)}/subscription`, 'POST');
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
    throw new TributeError(SAVE_FAILED, 0);
  }
  if (response.status === 404) return null;
  const data = await readJson(response);
  if (!response.ok || !data) throw new TributeError(data?.error || SAVE_FAILED, response.status);
  return data;
}

// ═════════════════════════════════════════════════════════════════════════════
// WRITING THINGS OUT
// ═════════════════════════════════════════════════════════════════════════════

/**
 * The words for a relation key.
 *
 * @param {?string} key A key of RELATIONS, or null.
 * @returns {?string} Its label in lower case, as in "placed a pebble · grandchild", or null.
 */
export function relationLabel(key) {
  const relation = RELATIONS.find((item) => item.key === key);
  return relation ? relation.label.toLowerCase() : null;
}

/**
 * Writes out a day, e.g. "21 May 2027", or with its weekday "Friday 21 May 2027".
 *
 * @param {Date} day The day.
 * @param {boolean} [withWeekday] Whether to start with the weekday.
 * @returns {string} The day in words.
 */
export function formatDay(day, withWeekday = false) {
  return day.toLocaleDateString('en-GB', {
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
 * @param {Date} [now] The present, for tests.
 * @returns {string} The date in words.
 */
export function describePlaced(timestamp, now = new Date()) {
  const placed = new Date(timestamp);
  const startOfDay = (moment) => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate());
  const days = Math.round((startOfDay(now) - startOfDay(placed)) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return placed.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: placed.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/**
 * Says who lit the candles burning, like a "like": "Ana", "Ana and Marcos",
 * "you, Ana and 22 others" (after "Lit by").
 *
 * @param {string[]} names The first names of those who lit them, newest first,
 *   without the visitor's own.
 * @param {number} count How many are burning, the visitor's own included.
 * @param {boolean} mine Whether one of them is the visitor's.
 * @returns {string} The sentence's subject, or '' when none burns.
 */
export function describeLighters(names, count, mine) {
  const shown = [...(mine ? ['you'] : []), ...names.filter(Boolean)].slice(0, 2);
  const others = count - shown.length;
  if (shown.length === 0) return count > 0 ? `${count} ${count === 1 ? 'visitor' : 'visitors'}` : '';
  if (others <= 0) return shown.join(' and ');
  return `${shown.join(', ')} and ${others} ${others === 1 ? 'other' : 'others'}`;
}

/**
 * Writes out a yahrzeit: its civil day, its Hebrew date and the evening before.
 *
 * @param {object} yahrzeit The API's yahrzeit: civil_date, hebrew_day, hebrew_month, hebrew_year.
 * @returns {{day: string, hebrew: string, eve: string}} The day with its
 *   weekday, the Hebrew date, and the day before (when the reminder comes and
 *   the yahrzeit begins at sunset).
 */
export function describeYahrzeit(yahrzeit) {
  const day = parseCalendarDate(yahrzeit.civil_date);
  const eve = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
  return {
    day: formatDay(day, true),
    hebrew: formatHebrewDate(yahrzeit.hebrew_day, yahrzeit.hebrew_month, yahrzeit.hebrew_year),
    eve: formatDay(eve, true),
  };
}
