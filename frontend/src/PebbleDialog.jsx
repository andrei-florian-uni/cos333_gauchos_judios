/**
 * The dialog for placing a pebble, or editing one's own (wireframe 3.3).
 *
 * Both fields are optional, so a pebble can be placed with one click: the
 * relationship, chosen from a fixed list (tributes.js › RELATIONS), and a
 * message of up to 500 characters, with a counter. A line under the form
 * shows how the pebble will appear on the record. The API checks the tribute
 * rules, and the AI Comment Checker reads any message before it appears
 * (backend/message_check.py), which can take a few seconds: meanwhile the
 * fields are locked and the button reads "Checking your message…". When the
 * API refuses (the 30-day limit, a message the checker turns down, a checker
 * that cannot be reached), its reason shows in the dialog and the form stays
 * filled in.
 */

import { useState } from 'react';
import { Alert, Button, Form, Modal, Spinner } from 'react-bootstrap';
import { Trans, useTranslation } from 'react-i18next';
import { PebbleIcon } from './TributeIcons.jsx';
import {
  MAX_MESSAGE_LENGTH, RELATIONS, relationLabel, relationName, tributeErrorText,
} from './tributes.js';
import { useLanguage } from './useLanguage.js';

/**
 * Renders the dialog. Give it a new `key` each time it opens, so the form
 * starts from `pebble` again.
 *
 * @param {object} props
 * @param {boolean} props.show Whether the dialog is open.
 * @param {?object} props.pebble The pebble being edited, with relation and
 *   message; null to place a new one.
 * @param {string} props.authorName The visitor's first name, for the preview line.
 * @param {{primary: string, secondary: ?string}} props.names The person's names (labels.js › personNames).
 * @param {function({relation: string, message: string}): Promise<void>} props.onSave
 *   Saves the pebble; rejects with the API's refusal (a TributeError) to show.
 * @param {function(): void} props.onClose Closes the dialog without saving.
 * @returns {JSX.Element} The dialog.
 */
function PebbleDialog({ show, pebble, authorName, names, onSave, onClose }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const [relation, setRelation] = useState(pebble?.relation ?? '');
  const [message, setMessage] = useState(pebble?.message ?? '');
  const [saving, setSaving] = useState(false);
  // The API's refusal, written out in the language of the moment.
  const [error, setError] = useState(null);
  const editing = pebble !== null;
  const label = relationLabel(relation, t, language);
  // A message is read by the checker before the pebble is saved, so the
  // button says so while it waits; a pebble without one is saved at once.
  const checking = saving && message.trim() !== '';
  let buttonText = editing ? t('pebbleDialog.saveChanges') : t('pebbleDialog.place');
  if (checking) buttonText = t('pebbleDialog.checking');

  /**
   * Hands the pebble to the record pane, which sends it to the API.
   *
   * @param {Event} e The form's submit event.
   */
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave({ relation, message: message.trim() });
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  };

  return (
    <Modal
      show={show}
      onHide={() => { if (!saving) onClose(); }}
      centered
      aria-labelledby="pebble-dialog-title"
    >
      <Form onSubmit={handleSubmit}>
        <Modal.Header closeButton closeLabel={t('common.close')}>
          <div>
            <Modal.Title id="pebble-dialog-title" className="h5 d-flex align-items-center gap-2">
              <PebbleIcon size={26} /> {editing ? t('pebbleDialog.editTitle') : t('pebbleDialog.placeTitle')}
            </Modal.Title>
            <div className="small text-muted">
              {t('pebbleDialog.forPerson', { name: names.primary })}
              {names.secondary && <> · <span dir="rtl" lang="he">{names.secondary}</span></>}
            </div>
          </div>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3" controlId="pebble-relation">
            <Form.Label className="fw-semibold mb-1">
              {t('pebbleDialog.relationship')} <span className="fw-normal text-muted">({t('pebbleDialog.optional')})</span>
            </Form.Label>
            <Form.Select
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              disabled={saving}
            >
              <option value="">{t('pebbleDialog.notGiven')}</option>
              {RELATIONS.map((key) => (
                <option key={key} value={key}>{relationName(key, t)}</option>
              ))}
            </Form.Select>
          </Form.Group>

          <Form.Group className="mb-2" controlId="pebble-message">
            <Form.Label className="fw-semibold mb-1">
              {t('pebbleDialog.message')} <span className="fw-normal text-muted">({t('pebbleDialog.optional')})</span>
            </Form.Label>
            <Form.Control
              as="textarea"
              rows={4}
              value={message}
              maxLength={MAX_MESSAGE_LENGTH}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('pebbleDialog.messagePlaceholder')}
              disabled={saving}
            />
            <div className="d-flex justify-content-between gap-3 small text-muted mt-1">
              <span>{t('pebbleDialog.checkedNote')}</span>
              <span className="text-nowrap" aria-live="polite">
                {message.length} / {MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </Form.Group>

          {/* How the pebble will appear on the record */}
          <div className="pebble-preview small">
            <span className="fw-semibold">{t('pebbleDialog.preview')}</span>{' '}
            {/* As others will read it; "You placed" and "Ana placed" differ in Spanish */}
            {authorName ? (
              <Trans i18nKey="remember.pebbleBy" t={t} values={{ name: authorName }} components={{ strong: <span /> }} />
            ) : (
              <Trans i18nKey="remember.pebbleByMe" t={t} components={{ strong: <span /> }} />
            )}
            {label && ` · ${label}`}
          </div>

          {error && <Alert variant="warning" className="mt-3 mb-0">{tributeErrorText(error, t, language)}</Alert>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" className="remember-primary" disabled={saving}>
            {saving && <Spinner animation="border" size="sm" className="me-2" />}
            {buttonText}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}

export default PebbleDialog;
