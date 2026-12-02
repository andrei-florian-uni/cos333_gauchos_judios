/**
 * The privacy page (/privacy): what the site learns about its visitors and
 * what it does with it. The landing page's footer links to it (H5), and the
 * Google sign-in screen names its address.
 *
 * Every text comes from the locale files under `privacy.`, in the language of
 * the URL. The text states what the site does, so a change to what is
 * collected (auth.py, auth_db.py, tributes.py, admin.py, bot_check.py,
 * send_reminders.py, message_check.py, auth.js, turnstile.js) or to the
 * services used needs a change there, in both languages, and a new "last
 * updated" date.
 */

import { useEffect } from 'react';
import { Col, Container, Row } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import SiteNav from './SiteNav.jsx';
import { CONTACT_EMAIL } from './contact.js';

/**
 * The page's sections in order: each one's key in the locale files
 * (privacy.sections.<key>), and the keys of its paragraphs and of the items
 * of its list, if it has one. The list comes after the first paragraph,
 * which introduces it.
 */
const SECTIONS = [
  { key: 'visiting', paragraphs: ['p1', 'p2'] },
  { key: 'signIn', paragraphs: ['p1', 'p2'], items: ['id', 'email', 'name', 'admin'] },
  { key: 'use', paragraphs: ['p1', 'p2'] },
  { key: 'tributes', paragraphs: ['p1', 'p2', 'p3', 'p4'], items: ['pebbles', 'candles', 'reminders'] },
  { key: 'browser', paragraphs: ['p1', 'p2'] },
  { key: 'providers', paragraphs: ['p1'],
    items: ['google', 'render', 'neon', 'cloudinary', 'resend', 'anthropic', 'cloudflare'] },
  { key: 'choices', paragraphs: ['p1', 'p2'] },
  { key: 'archive', paragraphs: ['p1'] },
  { key: 'changes', paragraphs: ['p1'] },
];

/**
 * Renders one section: its heading, its paragraphs and its list.
 *
 * @param {object} props
 * @param {object} props.section An entry of SECTIONS.
 * @returns {JSX.Element} The section.
 */
function PrivacySection({ section }) {
  const { t } = useTranslation();
  const base = `privacy.sections.${section.key}`;
  const [introduction, ...others] = section.paragraphs;

  return (
    <section className="privacy-section">
      <h2 className="h4">{t(`${base}.heading`)}</h2>
      <p>{t(`${base}.${introduction}`)}</p>
      {section.items && (
        <ul>
          {section.items.map((item) => <li key={item}>{t(`${base}.items.${item}`)}</li>)}
        </ul>
      )}
      {others.map((paragraph) => <p key={paragraph}>{t(`${base}.${paragraph}`)}</p>)}
    </section>
  );
}

/**
 * Renders the privacy page.
 *
 * @returns {JSX.Element} The navigation bar and the page's text.
 */
function PrivacyPage() {
  const { t } = useTranslation();

  // The link is at the bottom of the landing page, and React Router keeps the
  // scroll position. "instant", because index.css makes scrolling smooth.
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, []);

  return (
    <>
      {/* Headed as the landing page is: with the language toggle, and no page marked current */}
      <SiteNav page="landing" />
      <main className="privacy-page">
        <Container>
          <Row className="justify-content-center">
            <Col lg={8}>
              <h1 className="fw-bold">{t('privacy.heading')}</h1>
              <p className="text-muted">{t('privacy.updated')}</p>
              <p className="lead">{t('privacy.intro')}</p>
              {SECTIONS.map((section) => <PrivacySection key={section.key} section={section} />)}
              <section className="privacy-section">
                <h2 className="h4">{t('privacy.contactHeading')}</h2>
                <p>
                  {t('privacy.contactLead')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
                </p>
              </section>
            </Col>
          </Row>
        </Container>
      </main>
    </>
  );
}

export default PrivacyPage;
