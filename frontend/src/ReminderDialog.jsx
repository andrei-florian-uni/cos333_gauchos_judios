/**
 * The dialog for yahrzeit reminders (wireframe 3.7), opened from "Remind me"
 * or "✓ Reminder on" on a record.
 *
 * Not yet subscribed, it shows the next yahrzeit and the (masked) address the
 * emails go to, and "Send me reminders" turns them on; it then confirms when
 * the first one arrives. Already subscribed, it says so and offers "Stop
 * reminders", which turns them off at once. Each email comes the day before
 * the yahrzeit, which begins at sunset that evening.
 */

import { useState } from 'react';
import { Alert, Button, Modal, Spinner } from 'react-bootstrap';
import { describeYahrzeit } from './tributes.js';

/**
 * Renders the dialog. Give it a new `key` each time it opens.
 *
 * @param {object} props
 * @param {boolean} props.show Whether the dialog is open.
 * @param {boolean} props.subscribed Whether the visitor gets the reminders already.
 * @param {string} props.email The visitor's masked email address.
 * @param {object} props.yahrzeit The next yahrzeit (see describeYahrzeit).
 * @param {{primary: string, secondary: ?string}} props.names The person's names.
 * @param {function(): Promise<void>} props.onStart Turns the reminders on.
 * @param {function(): Promise<void>} props.onStop Turns them off.
 * @param {function(): void} props.onClose Closes the dialog.
 * @returns {JSX.Element} The dialog.
 */
function ReminderDialog({ show, subscribed, email, yahrzeit, names, onStart, onStop, onClose }) {
  // 'ask' before subscribing, 'set' once just subscribed, 'manage' when subscribed already.
  const [step, setStep] = useState(subscribed ? 'manage' : 'ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const when = describeYahrzeit(yahrzeit);

  /**
   * Runs an action of the dialog, showing a spinner and any error.
   *
   * @param {function(): Promise<void>} action onStart or onStop.
   * @param {?string} nextStep The step to show afterwards, or null to close.
   */
  const run = async (action, nextStep) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setBusy(false);
      if (nextStep) setStep(nextStep);
      else onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const titles = {
    ask: 'Get a yahrzeit reminder', set: '✓ Reminder set', manage: 'You’re getting reminders',
  };

  return (
    <Modal show={show} onHide={onClose} centered aria-labelledby="reminder-dialog-title">
      <Modal.Header closeButton>
        <div>
          <Modal.Title id="reminder-dialog-title" className="h5">{titles[step]}</Modal.Title>
          <div className="small text-muted">
            for {names.primary}
            {names.secondary && <> · <span dir="rtl" lang="he">{names.secondary}</span></>}
          </div>
        </div>
      </Modal.Header>
      <Modal.Body>
        <div className="reminder-date mb-3">
          <div className="reminder-date-label">Next yahrzeit</div>
          <div className="fw-semibold">{when.day}</div>
          <div className="small">{when.hebrew} · begins at sunset on {when.eve}</div>
        </div>
        {step === 'ask' && (
          <p className="mb-0">
            We’ll email <strong>{email}</strong> the day before, every year, inviting you to
            light a candle. You can stop at any time from this record or from the link in
            each email.
          </p>
        )}
        {step === 'set' && (
          <p className="mb-0">
            Your first reminder arrives on {when.eve}. The button on the record now
            reads “✓ Reminder on”.
          </p>
        )}
        {step === 'manage' && (
          <p className="mb-0">
            Emailed to <strong>{email}</strong> the day before each yahrzeit.
          </p>
        )}
        {error && <Alert variant="warning" className="mt-3 mb-0">{error}</Alert>}
      </Modal.Body>
      <Modal.Footer>
        {step === 'ask' && (
          <>
            <Button variant="outline-secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button className="remember-primary" onClick={() => run(onStart, 'set')} disabled={busy}>
              {busy && <Spinner animation="border" size="sm" className="me-2" />}
              Send me reminders
            </Button>
          </>
        )}
        {step === 'set' && (
          <Button className="remember-primary" onClick={onClose}>Done</Button>
        )}
        {step === 'manage' && (
          <>
            <Button variant="outline-danger" onClick={() => run(onStop, null)} disabled={busy}>
              {busy && <Spinner animation="border" size="sm" className="me-2" />}
              Stop reminders
            </Button>
            <Button className="remember-primary" onClick={onClose} disabled={busy}>Keep</Button>
          </>
        )}
      </Modal.Footer>
    </Modal>
  );
}

export default ReminderDialog;
