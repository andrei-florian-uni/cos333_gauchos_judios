/**
 * The dialog for yahrzeit reminders (wireframe 3.7), opened from "Remind me"
 * or "✓ Reminder on" on a record.
 *
 * Not yet subscribed, it shows the next yahrzeit and the (masked) address the
 * emails go to, and "Send me reminders" turns them on; it then confirms when
 * the first one arrives. Already subscribed, it says so and offers "Stop
 * reminders", which turns them off at once. Each email comes the day before
 * the yahrzeit, which begins at sunset that evening.
 *
 * Its words come from the locale files under `reminderDialog.`.
 */

import { useState } from 'react';
import { Alert, Button, Modal, Spinner } from 'react-bootstrap';
import { Trans, useTranslation } from 'react-i18next';
import { describeYahrzeit, tributeErrorText } from './tributes.js';
import { useLanguage } from './useLanguage.js';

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
  const { t } = useTranslation();
  const language = useLanguage();
  // 'ask' before subscribing, 'set' once just subscribed, 'manage' when subscribed already.
  const [step, setStep] = useState(subscribed ? 'manage' : 'ask');
  const [busy, setBusy] = useState(false);
  // The API's refusal, written out in the language of the moment.
  const [error, setError] = useState(null);
  const when = describeYahrzeit(yahrzeit, t, language);

  /**
   * Runs an action of the dialog, showing a spinner and any error.
   *
   * @param {function(): Promise<void>} action onStart or onStop.
   * @param {?string} nextStep The step to show afterwards, or null to close.
   */
  const run = async (action, nextStep) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setBusy(false);
      if (nextStep) setStep(nextStep);
      else onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const titles = {
    ask: t('reminderDialog.titleAsk'),
    set: `✓ ${t('reminderDialog.titleSet')}`,
    manage: t('reminderDialog.titleManage'),
  };

  return (
    <Modal show={show} onHide={onClose} centered aria-labelledby="reminder-dialog-title">
      <Modal.Header closeButton closeLabel={t('common.close')}>
        <div>
          <Modal.Title id="reminder-dialog-title" className="h5">{titles[step]}</Modal.Title>
          <div className="small text-muted">
            {t('pebbleDialog.forPerson', { name: names.primary })}
            {names.secondary && <> · <span dir="rtl" lang="he">{names.secondary}</span></>}
          </div>
        </div>
      </Modal.Header>
      <Modal.Body>
        <div className="reminder-date mb-3">
          <div className="reminder-date-label">{t('reminderDialog.nextYahrzeit')}</div>
          <div className="fw-semibold">{when.day}</div>
          <div className="small">{t('reminderDialog.beginsOn', { hebrew: when.hebrew, eve: when.eve })}</div>
        </div>
        {step === 'ask' && (
          <p className="mb-0">
            <Trans i18nKey="reminderDialog.ask" t={t} values={{ email }} components={{ strong: <strong /> }} />
          </p>
        )}
        {step === 'set' && (
          <p className="mb-0">
            {t('reminderDialog.set', { eve: when.eve, button: `✓ ${t('remember.reminderOn')}` })}
          </p>
        )}
        {step === 'manage' && (
          <p className="mb-0">
            <Trans i18nKey="reminderDialog.manage" t={t} values={{ email }} components={{ strong: <strong /> }} />
          </p>
        )}
        {error && <Alert variant="warning" className="mt-3 mb-0">{tributeErrorText(error, t, language)}</Alert>}
      </Modal.Body>
      <Modal.Footer>
        {step === 'ask' && (
          <>
            <Button variant="outline-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
            <Button className="remember-primary" onClick={() => run(onStart, 'set')} disabled={busy}>
              {busy && <Spinner animation="border" size="sm" className="me-2" />}
              {t('reminderDialog.start')}
            </Button>
          </>
        )}
        {step === 'set' && (
          <Button className="remember-primary" onClick={onClose}>{t('reminderDialog.done')}</Button>
        )}
        {step === 'manage' && (
          <>
            <Button variant="outline-danger" onClick={() => run(onStop, null)} disabled={busy}>
              {busy && <Spinner animation="border" size="sm" className="me-2" />}
              {t('reminderDialog.stop')}
            </Button>
            <Button className="remember-primary" onClick={onClose} disabled={busy}>{t('reminderDialog.keep')}</Button>
          </>
        )}
      </Modal.Footer>
    </Modal>
  );
}

export default ReminderDialog;
