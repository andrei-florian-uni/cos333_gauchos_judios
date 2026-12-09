/**
 * Requests to the Gauchos Judíos API.
 *
 * Every component fetches through this module, so the API's address is set in
 * one place: the VITE_API_URL build variable. `.env.development` points it at
 * the local Flask server; the deployed site gets the Render web service's
 * HTTPS address from Render's environment settings.
 *
 * A request that fails throws an ApiError, which names what went wrong by a
 * code rather than in English: one of this module's own (e.g.
 * 'search_failed') or the `code` of the API's answer (e.g.
 * 'person_not_found'). The page that shows it writes it in the visitor's
 * language with `errorText` (locale files, `errors.<code>`).
 */

import { authorizedFetch } from './auth.js';
import { searchParamsFor } from './searchFilters.js';

// The API's address without a trailing slash; empty means the site's own origin.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

const SEARCH_FAILED = 'search_failed';
const ARCHIVE_FAILED = 'archive_failed';
const RECORD_FAILED = 'record_failed';
const RECORD_NOT_FOUND = 'grave_not_found';
const NO_RESPONSE = 'no_response';
const SAVE_FAILED = 'save_failed';

/** A request that failed, named by the code of what went wrong (see errorText). */
export class ApiError extends Error {
  /**
   * @param {string} code What went wrong, e.g. 'search_failed' or the API's
   *   own code, such as 'person_not_found'.
   * @param {object} [details]
   * @param {*} [details.cause] The error that caused it, if any.
   * @param {?object} [details.fieldCodes] For a form, each field's problem as
   *   the API gives it, e.g. { birth_day: { code: 'whole_number', low: 1, high: 31 } }.
   */
  constructor(code, { cause = undefined, fieldCodes = null } = {}) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = 'ApiError';
    this.code = code;
    this.fieldCodes = fieldCodes;
  }
}

/**
 * Writes an error code out in the visitor's language: the locale files'
 * `errors.<code>`, or a general message for a code they do not know.
 *
 * @param {function} t i18next's translation function.
 * @param {?string} code The code, e.g. 'search_failed'; null for none.
 * @param {object} [values] Values the message names, e.g. { date: '21 May 2027' }.
 * @returns {string} The message.
 */
export function errorText(t, code, values = {}) {
  return t(`errors.${code || 'unknown'}`, { ...values, defaultValue: t('errors.unknown') });
}

// The most results a search asks for: the API's largest limit, more than the
// archive's people, so that every match comes back and the page shows them
// a few at a time.
const SEARCH_LIMIT = 1000;

/**
 * Searches the archive by name, keeping only the people who pass the filters.
 *
 * @param {string} query The name typed, in either script and in any order.
 * @param {object} filters The filters (see searchFilters.js); those set to ''
 *   are not sent. The API applies them before it picks the best matches.
 * @param {AbortSignal} [signal] Cancels the request, e.g. when a newer search starts.
 * @returns {Promise<Array<object>>} Every matching person, best first. Each
 *   holds person_id, ref, section, row, stone, name_es, surname_es, name_he,
 *   surname_he, birth_year, birth_year_upper, death_year, death_year_upper,
 *   photo and score.
 * @throws {ApiError} When the API cannot be reached, answers with an error or
 *   does not answer with JSON; an AbortError when `signal` cancels the request.
 */
export async function searchArchive(query, filters, signal) {
  // e.g. /api/search?q=Eva&death_from=1920&section=women&limit=1000;
  // URLSearchParams encodes each value.
  const params = searchParamsFor(query, filters);
  params.set('limit', String(SEARCH_LIMIT));
  let response;
  try {
    response = await fetch(`${API_URL}/api/search?${params}`, { signal });
  } catch (err) {
    // A cancelled request is passed on as it is; a network failure gets a plain message.
    if (err.name === 'AbortError') throw err;
    throw new ApiError(SEARCH_FAILED, { cause: err });
  }
  if (!response.ok) {
    throw new ApiError(SEARCH_FAILED);
  }
  // A missing VITE_API_URL sends the request to the website itself, which
  // answers with its HTML page rather than JSON; report that plainly too.
  try {
    const data = await response.json();
    return data.results || [];
  } catch (err) {
    throw new ApiError(SEARCH_FAILED, { cause: err });
  }
}

/**
 * Fetches every grave of the cemetery, in cemetery order (sections women,
 * children, men; rows in natural order; stones by number), with its people,
 * and the size of the aerial image the map lays the graves out on. The one
 * request serves both the full list of people and the cemetery map.
 *
 * @param {AbortSignal} [signal] Cancels the request, e.g. when the page closes.
 * @returns {Promise<{image: ?object, graves: Array<object>}>} `image` holds
 *   the aerial image's width, height and tiles_path (null when no cemetery
 *   row exists; each part null until loaded). Each grave holds ref, section, row,
 *   stone, state ('documented', 'incomplete' or 'missing'), centroid and
 *   outline (null until the grave is placed on the map), photo, and persons:
 *   the people on the stone, ordered by name, each with person_id, the four
 *   name columns, birth_year, birth_year_upper, death_year and death_year_upper.
 * @throws {ApiError} When the API cannot be reached, answers with an error or
 *   does not answer with JSON; an AbortError when `signal` cancels the request.
 */
export async function getMapGraves(signal) {
  let response;
  try {
    response = await fetch(`${API_URL}/api/map/graves`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(ARCHIVE_FAILED, { cause: err });
  }
  if (!response.ok) throw new ApiError(ARCHIVE_FAILED);
  try {
    const data = await response.json();
    return { image: data.image || null, graves: data.graves || [] };
  } catch (err) {
    throw new ApiError(ARCHIVE_FAILED, { cause: err });
  }
}

/**
 * Fetches one grave, with its people and photos, by its reference.
 *
 * @param {string} ref The grave's reference, e.g. "W-12-4".
 * @returns {Promise<object>} The grave: ref, section, row, stone, persons
 *   (every column of each person on the stone) and photos (main photo first).
 * @throws {ApiError} When the API cannot be reached, knows no such grave or does
 *   not answer with JSON.
 */
export async function getRecord(ref) {
  let response;
  try {
    response = await fetch(`${API_URL}/api/graves/${encodeURIComponent(ref)}`);
  } catch (err) {
    throw new ApiError(RECORD_FAILED, { cause: err });
  }
  if (response.status === 404) throw new ApiError(RECORD_NOT_FOUND);
  if (!response.ok) throw new ApiError(RECORD_FAILED);
  try {
    return await response.json();
  } catch (err) {
    throw new ApiError(RECORD_FAILED, { cause: err });
  }
}

/**
 * Sends an admin person write (PUT or POST) and unwraps the saved person row.
 *
 * @param {string} path The admin endpoint path.
 * @param {'PUT'|'POST'} method The HTTP method.
 * @param {object} payload The person fields from the admin form.
 * @returns {Promise<object>} The saved person row from the server.
 * @throws {ApiError} When the server cannot be reached ('no_response') or
 *   refuses the write: the API's code (e.g. 'invalid_fields', with each field's
 *   problem in `fieldCodes`), else 'save_failed'.
 */
async function savePersonRequest(path, method, payload) {
  let response;
  try {
    response = await authorizedFetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    throw new ApiError(NO_RESPONSE, { cause: err });
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    // Non-JSON error response; handled below.
  }
  if (!response.ok) {
    throw new ApiError(data.code || SAVE_FAILED, { fieldCodes: data.field_codes || null });
  }
  return data.person;
}

/**
 * Updates a person's fields as a signed-in admin (A3, A4).
 *
 * @param {string} personId The person's UUID.
 * @param {object} payload The edited person fields.
 * @returns {Promise<object>} The updated person row from the server.
 * @throws {ApiError} As savePersonRequest.
 */
export function updatePerson(personId, payload) {
  return savePersonRequest(`/admin/persons/${encodeURIComponent(personId)}`, 'PUT', payload);
}

/**
 * Creates a new person on a grave (e.g. a photo-only stone) as a signed-in admin.
 *
 * @param {string} ref The grave's reference, e.g. "W-12-4".
 * @param {object} payload The new person fields.
 * @returns {Promise<object>} The created person row from the server.
 * @throws {ApiError} As savePersonRequest.
 */
export function createPerson(ref, payload) {
  return savePersonRequest(`/admin/graves/${encodeURIComponent(ref)}/persons`, 'POST', payload);
}
