/**
 * Links to a record (N5): `/record/W-12-4` opens the explore page with that
 * grave's record open, as a shared link, a reminder email or a return from
 * signing in does.
 *
 * A stone with one person needs nothing more. A shared stone adds the person,
 * `/record/W-12-4?person=<id>`, so the link opens the right one; without it
 * the record of the stone's first person opens. The explore page also keeps
 * its search in the same query (?q=…, filters), so the list stays as it was.
 * A language other than English comes last (&lang=es, see language.js), so a
 * shared link opens in the sender's language.
 */

import { DEFAULT_LANGUAGE, setLanguageParam } from './language.js';

/** The query parameter naming the person on a shared stone. */
export const PERSON_PARAM = 'person';

/**
 * Builds the path of a record.
 *
 * @param {string} ref The grave's reference, e.g. "W-12-4".
 * @param {?string} personId The person shown, or null for a photo-only grave.
 * @param {boolean} sharedStone Whether the grave holds more than one person.
 * @param {string} [search] The explore page's search, as a query string
 *   without "?" (e.g. "q=Eva&section=women"); '' for none.
 * @param {string} [language] The language of the page, e.g. "es".
 * @returns {string} The path, e.g. "/record/W-12-4?q=Eva&lang=es".
 */
export function recordPath(ref, personId, sharedStone, search = '', language = DEFAULT_LANGUAGE) {
  const params = new URLSearchParams(search);
  if (sharedStone && personId) params.set(PERSON_PARAM, personId);
  const query = setLanguageParam(params, language).toString();
  return `/record/${encodeURIComponent(ref)}${query ? `?${query}` : ''}`;
}

/**
 * Builds the full address to share, for the Share button.
 *
 * @param {object} record The record pane's record: ref, persons and person_id.
 * @param {string} [language] The language the link opens in, e.g. "es".
 * @returns {string} e.g. "https://…/record/W-12-4?lang=es".
 */
export function shareLink(record, language = DEFAULT_LANGUAGE) {
  const path = recordPath(record.ref, record.person_id, record.persons.length > 1, '', language);
  return `${window.location.origin}${path}`;
}
