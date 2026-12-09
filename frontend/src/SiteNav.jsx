/**
 * The site's navigation bar: a solid dark bar at the top of both pages, which
 * stays in view as the landing page scrolls (Bootstrap's `sticky-top`).
 *
 * It holds the site name and five buttons. "Home", "History", "Princeton
 * Delegation" and "Timeline" lead to the landing page's hero (#home) and its
 * three parts (#history, #princeton, #timeline); the landing page scrolls to
 * the part named after the # (see LandingPage.jsx), whether the visitor is on
 * it already or comes from the explore page. "Explore the archive" opens the
 * explore page, where it is shown as the current page. On a screen narrower
 * than 1,200 pixels (phones, tablets and small laptops) the buttons fold into
 * a menu behind a button at the right of the bar: in Spanish, on the explore
 * page in admin mode, the full bar needs about 1,250 pixels, and a bar that
 * wrapped onto a second line would cover the top of the page.
 *
 * On the explore page the bar also holds the sign-in control (N9,
 * SignInButton.jsx) at its far right. It stays outside the phone menu, so the
 * visitor can always see whether they are signed in; when the buttons are
 * folded it sits just left of the menu's button.
 *
 * The language toggle (LanguageToggle.jsx) sits at the right of the bar on
 * every page, inside the phone menu. The texts come from the locale files
 * under `nav.`, and every link keeps the language of the URL (?lang=es).
 */

import { Link } from 'react-router-dom';
import { Container, Nav, Navbar } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import LanguageToggle from './LanguageToggle.jsx';
import SignInButton from './SignInButton.jsx';
import { landingLink, pageLink } from './language.js';
import { useLanguage } from './useLanguage.js';

/**
 * The buttons that lead to the landing page, in the order shown: each one's
 * key in the locale files (nav.<key>) and the id of the part it leads to.
 */
const LANDING_LINKS = [
  { key: 'home', id: 'home' },
  { key: 'history', id: 'history' },
  { key: 'princeton', id: 'princeton' },
  { key: 'timeline', id: 'timeline' },
];

/**
 * Renders the navigation bar.
 *
 * @param {object} props
 * @param {'landing'|'explore'|'other'} props.page The page the bar heads:
 *   the explore page marks "Explore the archive" as the current page and
 *   shows the sign-in control; the others show neither.
 * @param {boolean} [props.adminMode] Whether an admin is in admin mode (A1),
 *   which the bar shows with a badge beside the site name.
 * @param {?function(): void} [props.onToggleAdminMode] Switches between admin
 *   mode and the visitor's view, from the sign-in control's menu.
 * @returns {JSX.Element} The bar.
 */
function SiteNav({ page, adminMode = false, onToggleAdminMode = null }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const onExplore = page === 'explore';

  return (
    // collapseOnSelect closes the phone menu once a button is chosen.
    <Navbar expand="xl" sticky="top" data-bs-theme="dark" collapseOnSelect className="site-nav">
      <Container fluid className="px-3 px-md-4">
        {/* The site's own name, the same in every language */}
        <div className="d-flex align-items-center gap-2 min-w-0">
          <Navbar.Brand as={Link} to={landingLink('home', language)} className="site-nav-brand" lang="es">
            Los Gauchos Judíos
          </Navbar.Brand>
          {onExplore && adminMode && (
            <span className="admin-mode-badge" aria-label={t('nav.adminModeActive')}>
              {t('nav.adminMode')}
            </span>
          )}
        </div>
        {/* The phone menu's button; react-bootstrap reads its spoken name from `label` */}
        <Navbar.Toggle aria-controls="site-nav-links" label={t('nav.menu')} />
        <Navbar.Collapse id="site-nav-links">
          {/* activeKey is set, because Nav would otherwise mark the last
              button clicked as current, and keep it marked after scrolling */}
          <Nav className="ms-auto align-items-xl-center" activeKey={onExplore ? 'explore' : null}>
            {LANDING_LINKS.map((link) => (
              <Nav.Link key={link.key} as={Link} to={landingLink(link.id, language)} eventKey={link.key}>
                {t(`nav.${link.key}`)}
              </Nav.Link>
            ))}
            <Nav.Link
              as={Link}
              to={pageLink('/explore', language)}
              eventKey="explore"
              aria-current={onExplore ? 'page' : undefined}
              className="site-nav-explore"
            >
              {t('nav.explore')}
            </Nav.Link>
          </Nav>
          <div className="site-nav-language">
            <LanguageToggle onDark />
          </div>
        </Navbar.Collapse>
        {/* After the menu, so that a wide screen shows it at the far right;
            index.css moves it before the menu's button on a phone */}
        {onExplore && (
          <div className="site-nav-sign-in">
            <SignInButton adminMode={adminMode} onToggleAdminMode={onToggleAdminMode} />
          </div>
        )}
      </Container>
    </Navbar>
  );
}

export default SiteNav;
