/**
 * The page for an address the site does not have (any path the router does
 * not know): a short note under the navigation bar, with a link to the
 * archive, in the language of the URL. Its words come from the locale files
 * under `notFound.`.
 */

import { Link } from 'react-router-dom';
import { Container } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import SiteNav from './SiteNav.jsx';
import { pageLink } from './language.js';
import { useLanguage } from './useLanguage.js';

/**
 * Renders the page.
 *
 * @returns {JSX.Element} The page.
 */
function NotFoundPage() {
  const { t } = useTranslation();
  const language = useLanguage();

  return (
    <>
      <SiteNav page="other" />
      <Container className="py-5">
        <h1 className="h3">{t('notFound.title')}</h1>
        <p className="text-muted">{t('notFound.text')}</p>
        <Link to={pageLink('/explore', language)}>{t('nav.explore')}</Link>
      </Container>
    </>
  );
}

export default NotFoundPage;
