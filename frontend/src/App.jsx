/**
 * Root application router for the Gauchos Judíos frontend.
 * Connects the public landing page (/), the cemetery explorer (/explore, and
 * /record/:ref for a link to a record, which opens the explorer with that
 * record open; see recordLinks.js), the page of a reminder email's
 * unsubscribe link (/unsubscribe/:token) and the signed-out page (/logout),
 * and keeps the interface language in step with the URL's ?lang= parameter
 * (see language.js) and a signed-in visitor's access token renewed (see auth.js).
 */

import { useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import LandingPage from './LandingPage.jsx';
import PrivacyPage from './PrivacyPage.jsx';
import ExplorePage from './ExplorePage.jsx';
import LogoutPage from './LogoutPage.jsx';
import UnsubscribePage from './UnsubscribePage.jsx';
import { refreshAccessToken } from './auth.js';
import { useLanguage } from './useLanguage.js';

/** How often the access token, which lasts an hour, is renewed (ms). */
const REFRESH_INTERVAL = 30 * 60 * 1000;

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
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/explore" element={<ExplorePage />} />
        {/* The same element on both paths, so opening a record keeps the page (and its map) */}
        <Route path="/record/:ref" element={<ExplorePage />} />
        <Route path="/unsubscribe/:token" element={<UnsubscribePage />} />
        <Route path="/logout" element={<LogoutPage />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
