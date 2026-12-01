/**
 * The site's navigation bar: a solid dark bar at the top of both pages, which
 * stays in view as the landing page scrolls (Bootstrap's `sticky-top`).
 *
 * On the explore page the bar also holds the sign-in control (N9) and, when
 * an admin is in admin mode, the "ADMIN MODE" badge (A1).
 */

import { Link } from 'react-router-dom';
import { Container, Nav, Navbar } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import LanguageToggle from './LanguageToggle.jsx';
import SignInButton from './SignInButton.jsx';
import { landingLink } from './language.js';
import { useLanguage } from './useLanguage.js';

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
 * @param {'landing'|'explore'} props.page The page the bar heads.
 * @param {boolean} [props.adminMode] Whether admin editing mode is active.
 * @param {function(): void} [props.onToggleAdminMode] Switches admin/visitor view.
 * @returns {JSX.Element} The bar.
 */
function SiteNav({ page, adminMode = false, onToggleAdminMode = null }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const onExplore = page === 'explore';

  return (
    <Navbar expand="md" sticky="top" data-bs-theme="dark" collapseOnSelect className="site-nav">
      <Container fluid className="px-3 px-md-4">
        <div className="d-flex align-items-center gap-2 min-w-0">
          <Navbar.Brand as={Link} to={landingLink('home', language)} className="site-nav-brand" lang="es">
            Los Gauchos Judíos
          </Navbar.Brand>
          {onExplore && adminMode && (
            <span className="admin-mode-badge" aria-label="Admin mode active">
              ADMIN MODE
            </span>
          )}
        </div>
        <Navbar.Toggle aria-controls="site-nav-links" label={t('nav.menu')} />
        <Navbar.Collapse id="site-nav-links">
          <Nav className="ms-auto align-items-md-center" activeKey={onExplore ? 'explore' : null}>
            {LANDING_LINKS.map((link) => (
              <Nav.Link key={link.key} as={Link} to={landingLink(link.id, language)} eventKey={link.key}>
                {t(`nav.${link.key}`)}
              </Nav.Link>
            ))}
            <Nav.Link
              as={Link}
              to="/explore"
              eventKey="explore"
              aria-current={onExplore ? 'page' : undefined}
              className="site-nav-explore"
            >
              {t('nav.explore')}
            </Nav.Link>
          </Nav>
          {!onExplore && (
            <div className="site-nav-language">
              <LanguageToggle onDark />
            </div>
          )}
        </Navbar.Collapse>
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
