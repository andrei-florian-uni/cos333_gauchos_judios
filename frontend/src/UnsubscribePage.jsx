/**
 * The page a reminder email's unsubscribe link opens (/unsubscribe/:token;
 * wireframe 3.10). The link's token identifies the subscription, so it works
 * without signing in.
 *
 * It takes two steps: the page first says whose reminders the link stops and
 * where they go, and only the "Stop reminders" button stops them. Mail
 * scanners open the links in emails, and a link that stopped the reminders by
 * itself would stop them before anyone clicked. Afterwards the page links to
 * the record. A link that is not valid, or whose reminders were stopped
 * already, says so.
 *
 * The emails are in English and Spanish together, so the link names no
 * language; the page opens in English, with the language toggle in its
 * navigation bar, and its links keep the language chosen. Its words come
 * from the locale files under `unsubscribe.`.
 */

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Container, Spinner } from 'react-bootstrap';
import { Trans, useTranslation } from 'react-i18next';
import SiteNav from './SiteNav.jsx';
import { personNames } from './labels.js';
import { pageLink } from './language.js';
import { recordPath } from './recordLinks.js';
import { tributeErrorText, unsubscribeLink } from './tributes.js';
import { useLanguage } from './useLanguage.js';

/**
 * Renders the page.
 *
 * @returns {JSX.Element} The page.
 */
function UnsubscribePage() {
  const { t } = useTranslation();
  const language = useLanguage();
  const { token } = useParams();
  // 'loading', 'ask', 'stopping', 'done' or 'invalid'
  const [step, setStep] = useState('loading');
  const [details, setDetails] = useState(null);
  // The failed request's error, written out in the language of the moment.
  const [error, setError] = useState(null);

  useEffect(() => {
    let isCurrent = true;
    unsubscribeLink(token, false)
      .then((data) => {
        if (!isCurrent) return;
        setDetails(data);
        setStep(data ? 'ask' : 'invalid');
      })
      .catch((err) => {
        if (!isCurrent) return;
        setError(err);
        setStep('ask');
      });
    return () => { isCurrent = false; };
  }, [token]);

  /** Stops the reminders, the page's second step. */
  const handleStop = async () => {
    setStep('stopping');
    setError(null);
    try {
      const data = await unsubscribeLink(token, true);
      setStep(data ? 'done' : 'invalid');
    } catch (err) {
      setError(err);
      setStep('ask');
    }
  };

  const person = details?.person ?? null;
  const name = person ? personNames(person, t).primary : t('unsubscribe.thisPerson');
  const recordLink = person ? recordPath(person.ref, person.person_id, true, '', language) : null;

  return (
    <div className="unsubscribe-page">
      <SiteNav page="other" />
      <Container className="py-5 text-center unsubscribe-body">
        {step === 'loading' && (
          <div role="status">
            <Spinner animation="border" variant="success" />
          </div>
        )}
        {(step === 'ask' || step === 'stopping') && (
          <>
            <h1 className="h3 mb-3">{t('unsubscribe.askTitle')}</h1>
            {person && (
              <p className="mb-4">
                <Trans
                  i18nKey="unsubscribe.askText"
                  t={t}
                  values={{ name, email: details.email }}
                  components={{ strong: <strong /> }}
                />
              </p>
            )}
            {error && <Alert variant="warning">{tributeErrorText(error, t, language)}</Alert>}
            <div className="d-flex justify-content-center gap-2">
              <Button className="remember-primary" onClick={handleStop} disabled={step === 'stopping'}>
                {step === 'stopping' && <Spinner animation="border" size="sm" className="me-2" />}
                {t('reminderDialog.stop')}
              </Button>
              {person && (
                <Button as={Link} to={recordLink} variant="outline-secondary">
                  {t('unsubscribe.keep')}
                </Button>
              )}
            </div>
          </>
        )}
        {step === 'done' && (
          <>
            <div className="unsubscribe-check" aria-hidden="true">✓</div>
            <h1 className="h3 mb-3">{t('unsubscribe.doneTitle')}</h1>
            <p className="mb-4">{t('unsubscribe.doneText', { name })}</p>
            {person && (
              <Button as={Link} to={recordLink} className="remember-primary">
                {t('unsubscribe.visitRecord')}
              </Button>
            )}
          </>
        )}
        {step === 'invalid' && (
          <>
            <h1 className="h3 mb-3">{t('unsubscribe.invalidTitle')}</h1>
            <p className="mb-4">{t('unsubscribe.invalidText')}</p>
            <Button as={Link} to={pageLink('/explore', language)} variant="outline-secondary">
              {t('nav.explore')}
            </Button>
          </>
        )}
      </Container>
    </div>
  );
}

export default UnsubscribePage;
