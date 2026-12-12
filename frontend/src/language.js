/**
 * The languages of the interface, and how the visitor's choice is kept in the
 * page's URL.
 *
 * The design keeps the language in the URL (?lang=es) so that a shared link
 * opens in the sender's language (Project Design › Application Interface).
 * English is the default and is left out of the URL; any other language is
 * written as ?lang=<code>. Nothing is stored in the browser, so an address
 * typed without ?lang opens in English.
 *
 * This module only reads and writes query parameters; it has no React code,
 * so that it can be tested on its own. `useLanguage.js` reads the language
 * from the current URL inside a component.
 *
 * Every page is in English and Spanish. Every link and address change inside
 * the site keeps the language (pageLink, landingLink, withLanguage), and so
 * do links to a record (recordLinks.js) and signing in and out (auth.js).
 * Hebrew is not an interface language (the team's decision of 11 December
 * 2026): Hebrew names and dates are part of the archive and show in both.
 */

/** The query parameter that holds the language. */
export const LANGUAGE_PARAM = 'lang';

/** The language used when the URL names none, or names one the site lacks. */
export const DEFAULT_LANGUAGE = 'en';

/**
 * The languages of the toggle, in the order shown (the wireframes put ES
 * first). Windows draws flag emoji as two letters ("AR", "US"), which is why
 * the toggle always shows the short label beside the flag. `locale` is the
 * one the browser writes dates in (Intl), e.g. "21 May 2027" in en-GB and
 * "21 de mayo de 2027" in es-AR.
 */
export const LANGUAGES = [
  { code: 'es', flag: '🇦🇷', label: 'ES', name: 'Español', locale: 'es-AR' },
  { code: 'en', flag: '🇺🇸', label: 'EN', name: 'English', locale: 'en-GB' },
];

/**
 * Tells whether the site has a language.
 *
 * @param {string} code A language code, e.g. "es".
 * @returns {boolean} True if LANGUAGES lists the code.
 */
export function isSupportedLanguage(code) {
  return LANGUAGES.some((language) => language.code === code);
}

/**
 * Gives the locale the browser writes dates in for a language.
 *
 * @param {string} code A language code, e.g. "es".
 * @returns {string} Its locale, e.g. "es-AR"; English's for an unknown code.
 */
export function dateLocale(code) {
  const language = LANGUAGES.find((item) => item.code === code)
    ?? LANGUAGES.find((item) => item.code === DEFAULT_LANGUAGE);
  return language.locale;
}

/**
 * Reads the language from a URL's query parameters. A missing or unknown
 * code gives the default language, so a mistyped link still opens.
 *
 * @param {URLSearchParams} searchParams The URL's query parameters.
 * @returns {string} The language code, e.g. "es".
 */
export function readLanguage(searchParams) {
  const code = (searchParams.get(LANGUAGE_PARAM) || '').trim().toLowerCase();
  return isSupportedLanguage(code) ? code : DEFAULT_LANGUAGE;
}

/**
 * Returns a copy of some query parameters with the language set. The default
 * language is written by leaving the parameter out.
 *
 * @param {URLSearchParams} searchParams The parameters to start from; left unchanged.
 * @param {string} language The language code to set.
 * @returns {URLSearchParams} The new parameters, with `lang` last when it is set.
 */
export function setLanguageParam(searchParams, language) {
  const params = new URLSearchParams(searchParams);
  params.delete(LANGUAGE_PARAM);
  if (language !== DEFAULT_LANGUAGE) params.set(LANGUAGE_PARAM, language);
  return params;
}

/**
 * Builds a link to a page of the site in a language, in the form React
 * Router's `Link` takes.
 *
 * @param {string} pathname The page's path, e.g. "/privacy".
 * @param {string} language The language code, e.g. "es".
 * @returns {{pathname: string, search: string}} The link's target, e.g.
 *   { pathname: '/privacy', search: '?lang=es' }; the search is empty for the
 *   default language.
 */
export function pageLink(pathname, language) {
  const query = setLanguageParam(new URLSearchParams(), language).toString();
  return { pathname, search: query ? `?${query}` : '' };
}

/**
 * Builds a link to one part of the landing page in a language, for the
 * navigation bar (SiteNav.jsx), in the form React Router's `Link` takes.
 *
 * @param {string} id The id of the part, e.g. "history".
 * @param {string} language The language code, e.g. "es".
 * @returns {{pathname: string, search: string, hash: string}} The link's
 *   target, e.g. { pathname: '/', search: '?lang=es', hash: '#history' };
 *   the search is empty for the default language.
 */
export function landingLink(id, language) {
  return { ...pageLink('/', language), hash: `#${id}` };
}

/**
 * Adds the language to a path of the site that may already have a query,
 * for `navigate` and links built as strings. Any `lang` the path holds is
 * replaced.
 *
 * @param {string} path The path, e.g. "/explore?q=Eva".
 * @param {string} language The language code, e.g. "es".
 * @returns {string} The path in that language, e.g. "/explore?q=Eva&lang=es";
 *   for the default language, the path without `lang`.
 */
export function withLanguage(path, language) {
  const [pathname, query = ''] = path.split('?');
  const search = setLanguageParam(new URLSearchParams(query), language).toString();
  return search ? `${pathname}?${search}` : pathname;
}
