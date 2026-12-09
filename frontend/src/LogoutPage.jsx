/**
 * The page at /logout, where the API sends a visitor who signs out: it
 * discards the tokens and says so, in the language the visitor was reading
 * (the API passes ?lang= on; see auth.js › signOut). It is headed by the
 * site's navigation bar, with its language toggle, and its words come from
 * the locale files under `logout.`.
 */

import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Container } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import SiteNav from './SiteNav.jsx';
import { clearSession } from './auth.js';
import { pageLink } from './language.js';
import { useLanguage } from './useLanguage.js';

/**
 * Renders the page.
 *
 * @returns {JSX.Element} The page.
 */
function LogoutPage() {
  const { t } = useTranslation();
  const language = useLanguage();
  // signOut has discarded the tokens already; a visitor who opens the address
  // directly is signed out here.
  useEffect(() => { clearSession(); }, []);

  return (
    <>
      <SiteNav page="other" />
      <Container className="py-5">
        <h1 className="h3">{t('logout.title')}</h1>
        <p className="text-muted">{t('logout.stillGoogle')}</p>
        <Link to={pageLink('/explore', language)}>{t('logout.back')}</Link>
      </Container>
    </>
  );
}

export default LogoutPage;
