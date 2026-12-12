/**
 * Root application router for the Gauchos Judíos frontend.
 * Connects the public landing page (/), the cemetery explorer (/explore, and
 * /record/:ref for a link to a record, which opens the explorer with that
 * record open; see recordLinks.js), the page of a reminder email's
 * unsubscribe link (/unsubscribe/:token), the signed-out page (/logout) and,
 * for any other address, a page that says it was not found,
 * and keeps the interface language in step with the URL's ?lang= parameter
 * (see language.js) and a signed-in visitor's access token renewed (see auth.js).
 *
 * The explorer, which brings Leaflet and the map with it, is loaded only when
 * a visitor opens it, so the landing page does not wait for code it does not
 * use; a spinner shows meanwhile.
 */

import { Suspense, lazy, useEffect } from 'react';
import { Spinner } from 'react-bootstrap';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import LandingPage from './LandingPage.jsx';
import PrivacyPage from './PrivacyPage.jsx';
import LogoutPage from './LogoutPage.jsx';
import NotFoundPage from './NotFoundPage.jsx';
import UnsubscribePage from './UnsubscribePage.jsx';
import { refreshAccessToken } from './auth.js';
import { useLanguage } from './useLanguage.js';

/** How often the access token, which lasts an hour, is renewed (ms). */
const REFRESH_INTERVAL = 30 * 60 * 1000;

// Loaded on demand (see the module comment).
const ExplorePage = lazy(() => import('./ExplorePage.jsx'));

/**
 * What shows while a page loaded on demand arrives: a spinner, with its
 * meaning for screen readers.
 *
 * @returns {JSX.Element} The spinner.
 */
function PageLoading() {
  const { t } = useTranslation();
  return (
    <div className="d-flex justify-content-center py-5" role="status">
      <Spinner animation="border" variant="success" />
      <span className="visually-hidden">{t('common.loading')}</span>
    </div>
  );
}

/**
 * Makes i18next, the page's `lang` attribute and the browser tab's title
 * follow the language in the URL. It renders nothing.
 *
 * @returns {null} Nothing.
 */
function LanguageSync() {
  const language = useLanguage();
  const { i18n } = useTranslation();

  useEffect(() => {
    i18n.changeLanguage(language);
    // Screen readers and the browser's spelling and hyphenation read this.
    document.documentElement.lang = language;
    document.title = i18n.t('common.siteTitle', { lng: language });
  }, [i18n, language]);

  return null;
}

/**
 * Renders the top-level Single Page Application router.
 *
 * @returns {JSX.Element} The router hierarchy.
 */
function App() {
  useEffect(() => {
    // Does nothing while nobody is signed in.
    const interval = window.setInterval(refreshAccessToken, REFRESH_INTERVAL);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <BrowserRouter>
      <LanguageSync />
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/explore" element={<ExplorePage />} />
          {/* The same element on both paths, so opening a record keeps the page (and its map) */}
          <Route path="/record/:ref" element={<ExplorePage />} />
          <Route path="/unsubscribe/:token" element={<UnsubscribePage />} />
          <Route path="/logout" element={<LogoutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
