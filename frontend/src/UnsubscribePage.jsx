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
 */

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Container, Spinner } from 'react-bootstrap';
import SiteNav from './SiteNav.jsx';
import { personNames } from './labels.js';
import { recordPath } from './recordLinks.js';
import { unsubscribeLink } from './tributes.js';

/**
 * Renders the page.
 *
 * @returns {JSX.Element} The page.
 */
function UnsubscribePage() {
  const { token } = useParams();
  // 'loading', 'ask', 'stopping', 'done' or 'invalid'
  const [step, setStep] = useState('loading');
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');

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
        setError(err.message);
        setStep('ask');
      });
    return () => { isCurrent = false; };
  }, [token]);

  /** Stops the reminders, the page's second step. */
  const handleStop = async () => {
    setStep('stopping');
    setError('');
    try {
      const data = await unsubscribeLink(token, true);
      setStep(data ? 'done' : 'invalid');
    } catch (err) {
      setError(err.message);
      setStep('ask');
    }
  };

  const person = details?.person ?? null;
  const name = person ? personNames(person).primary : 'this person';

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
            <h1 className="h3 mb-3">Stop yahrzeit reminders?</h1>
            {person && (
              <p className="mb-4">
                Reminders for <strong>{name}</strong>, emailed to {details.email} the day before
                each yahrzeit, will stop. Other reminders you set up are not affected.
              </p>
            )}
            {error && <Alert variant="warning">{error}</Alert>}
            <div className="d-flex justify-content-center gap-2">
              <Button className="remember-primary" onClick={handleStop} disabled={step === 'stopping'}>
                {step === 'stopping' && <Spinner animation="border" size="sm" className="me-2" />}
                Stop reminders
              </Button>
              {person && (
                <Button as={Link} to={recordPath(person.ref, person.person_id, true)} variant="outline-secondary">
                  Keep them
                </Button>
              )}
            </div>
          </>
        )}
        {step === 'done' && (
          <>
            <div className="unsubscribe-check" aria-hidden="true">✓</div>
            <h1 className="h3 mb-3">You’ve been unsubscribed</h1>
            <p className="mb-4">
              You won’t get yahrzeit reminders for {name} any more. Other reminders you set up
              are not affected.
            </p>
            {person && (
              <Button as={Link} to={recordPath(person.ref, person.person_id, true)} className="remember-primary">
                Visit the record
              </Button>
            )}
          </>
        )}
        {step === 'invalid' && (
          <>
            <h1 className="h3 mb-3">This link no longer works</h1>
            <p className="mb-4">
              The reminders it was for have been stopped already, or the link is not complete.
              Check that you copied the whole link from the email.
            </p>
            <Button as={Link} to="/explore" variant="outline-secondary">Explore the archive</Button>
          </>
        )}
      </Container>
    </div>
  );
}

export default UnsubscribePage;
