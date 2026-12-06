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
import { PebbleIcon } from './TributeIcons.jsx';
import { MAX_MESSAGE_LENGTH, RELATIONS, relationLabel } from './tributes.js';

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
 *   Saves the pebble; rejects with the reason to show when the API refuses.
 * @param {function(): void} props.onClose Closes the dialog without saving.
 * @returns {JSX.Element} The dialog.
 */
function PebbleDialog({ show, pebble, authorName, names, onSave, onClose }) {
  const [relation, setRelation] = useState(pebble?.relation ?? '');
  const [message, setMessage] = useState(pebble?.message ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const editing = pebble !== null;
  const label = relationLabel(relation);
  // A message is read by the checker before the pebble is saved, so the
  // button says so while it waits; a pebble without one is saved at once.
  const checking = saving && message.trim() !== '';
  let buttonText = editing ? 'Save changes' : 'Place pebble';
  if (checking) buttonText = 'Checking your message…';

  /**
   * Hands the pebble to the record pane, which sends it to the API.
   *
   * @param {Event} e The form's submit event.
   */
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave({ relation, message: message.trim() });
    } catch (err) {
      setError(err.message);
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
        <Modal.Header closeButton>
          <div>
            <Modal.Title id="pebble-dialog-title" className="h5 d-flex align-items-center gap-2">
              <PebbleIcon size={26} /> {editing ? 'Edit your pebble' : 'Place a pebble'}
            </Modal.Title>
            <div className="small text-muted">
              for {names.primary}
              {names.secondary && <> · <span dir="rtl" lang="he">{names.secondary}</span></>}
            </div>
          </div>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3" controlId="pebble-relation">
            <Form.Label className="fw-semibold mb-1">
              Your relationship <span className="fw-normal text-muted">(optional)</span>
            </Form.Label>
            <Form.Select
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              disabled={saving}
            >
              <option value="">Not given</option>
              {RELATIONS.map((item) => (
                <option key={item.key} value={item.key}>{item.label}</option>
              ))}
            </Form.Select>
          </Form.Group>

          <Form.Group className="mb-2" controlId="pebble-message">
            <Form.Label className="fw-semibold mb-1">
              Message <span className="fw-normal text-muted">(optional)</span>
            </Form.Label>
            <Form.Control
              as="textarea"
              rows={4}
              value={message}
              maxLength={MAX_MESSAGE_LENGTH}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="A memory, a prayer, or a few words for the family"
              disabled={saving}
            />
            <div className="d-flex justify-content-between gap-3 small text-muted mt-1">
              <span>Messages are checked automatically before they appear.</span>
              <span className="text-nowrap" aria-live="polite">
                {message.length} / {MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </Form.Group>

          {/* How the pebble will appear on the record */}
          <div className="pebble-preview small">
            <span className="fw-semibold">It will appear as:</span> {authorName || 'You'} placed a pebble
            {label && ` · ${label}`}
          </div>

          {error && <Alert variant="warning" className="mt-3 mb-0">{error}</Alert>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={onClose} disabled={saving}>Cancel</Button>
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
