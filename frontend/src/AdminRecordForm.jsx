/**
 * Editable person form for Admin Mode (A3, A4).
 *
 * Every person field is editable; section, row and stone are fixed and shown
 * read-only. Derived birth/death dates start blank so editing another field
 * never overwrites an auto-derived range as a carved date. Edited fields show
 * an ochre border and dot, integer fields are validated on blur and on Save
 * against schema.sql bounds. On a photo-only grave (no `person_id`), the form
 * starts blank and creates a new person row via POST
 * /admin/graves/<ref>/persons (requiring at least one name field); otherwise
 * saving calls PUT /admin/persons/<id>.
 *
 * Its words come from the locale files under `admin.`: each field's name is
 * `admin.fields.<field>`, and a field's problem, found here or by the API
 * (`field_codes`), is `admin.fieldErrors.<code>` with its bounds. Problems and
 * the save error are kept as codes, so they change with the language.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import { createPerson, errorText, updatePerson } from './api.js';
import { describeLocation } from './labels.js';
import { isDerivedDate } from './recordDates.js';

/** The editable fields, in the order of the form (admin.fields.<field>). */
const FIELDS = [
  'name_es', 'surname_es', 'name_he', 'surname_he',
  'maiden_name_es', 'maiden_name_he', 'father_name_es', 'father_name_he',
  'husband_name_es', 'husband_name_he',
  'birth_day', 'birth_month', 'birth_year',
  'death_day', 'death_month', 'death_year',
  'death_day_he', 'death_month_he', 'death_year_he',
  'age_of_death', 'epitaph',
];

/** The name fields, of which a new person needs at least one. */
const NAME_FIELDS = ['name_es', 'surname_es', 'name_he', 'surname_he'];

const INT_BOUNDS = {
  birth_day: [1, 31],
  birth_month: [1, 12],
  birth_year: [1800, 2100],
  death_day: [1, 31],
  death_month: [1, 12],
  death_year: [1850, 2100],
  death_day_he: [1, 30],
  death_month_he: [1, 13],
  death_year_he: [5600, 5799],
  age_of_death: [0, 130],
};

/**
 * Extracts editable form values from a person record as strings.
 * Derived civil dates start blank so they remain auto-derived unless the
 * admin explicitly types a carved date.
 *
 * @param {object} record The merged grave + person record.
 * @returns {object} Map of field name to string value.
 */
function initialValues(record) {
  const birthDerived = isDerivedDate(record, 'birth');
  const deathDerived = isDerivedDate(record, 'death');
  const values = {};
  FIELDS.forEach((key) => {
    if (birthDerived && (key === 'birth_day' || key === 'birth_month' || key === 'birth_year')) {
      values[key] = '';
    } else if (deathDerived && (key === 'death_day' || key === 'death_month' || key === 'death_year')) {
      values[key] = '';
    } else {
      const raw = record[key];
      values[key] = raw === null || raw === undefined ? '' : String(raw);
    }
  });
  return values;
}

/**
 * Lists the fields whose trimmed values differ from the baseline. The values
 * are kept as typed ('' for an empty field), and the explore page names each
 * field in the current language when it shows them.
 *
 * @param {object} values Current form values.
 * @param {object} baseline Saved baseline values.
 * @returns {Array<{field: string, before: string, after: string}>}
 */
function computeChanges(values, baseline) {
  return FIELDS
    .filter((key) => values[key].trim() !== baseline[key].trim())
    .map((key) => ({
      field: key,
      before: baseline[key].trim(),
      after: values[key].trim(),
    }));
}

/**
 * Validates one integer field string against its [min, max] bounds.
 *
 * @param {string} field The field key.
 * @param {string} value The current input string.
 * @returns {?{code: string, low: number, high: number}} The problem, in the
 *   form the API gives it (e.g. { code: 'whole_number', low: 1, high: 31 }),
 *   or null when valid.
 */
function validateField(field, value) {
  if (!Object.hasOwn(INT_BOUNDS, field)) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const [low, high] = INT_BOUNDS[field];
  if (!/^\d+$/.test(trimmed)) return { code: 'whole_number', low, high };
  const num = Number(trimmed);
  if (num < low || num > high) return { code: 'out_of_range', low, high };
  return null;
}

/**
 * Renders the editable admin form for one person (or a blank form to add a
 * person to a photo-only grave). Mount with a `key` that changes on grave/person
 * switch or after a save so initial state stays in sync.
 *
 * @param {object} props
 * @param {object} props.record The selected grave + person record.
 * @param {function(object, Array<object>, boolean): void} props.onSaved Called
 *   with the saved person row, the list of changes, and whether it was newly created.
 * @param {function(Array<object>): void} props.onChangesUpdate Reports the
 *   current list of unsaved field changes to the parent.
 * @param {object} props.saveActionRef Ref populated with `{ save }` so the
 *   unsaved-changes modal can trigger "Save and continue".
 * @returns {JSX.Element} The admin form.
 */
function AdminRecordForm({ record, onSaved, onChangesUpdate, saveActionRef }) {
  const { t } = useTranslation();
  const isNew = !record.person_id;
  const baseline = useMemo(() => initialValues(record), [record]);
  const [values, setValues] = useState(baseline);
  // Each field's problem ({ code, low, high }), or null.
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // The code of the last save's failure, or '' (see api.js › errorText).
  const [saveError, setSaveError] = useState('');

  const changes = useMemo(() => computeChanges(values, baseline), [values, baseline]);
  const isDirty = changes.length > 0;
  const errorCount = Object.values(errors).filter(Boolean).length;

  const birthDerived = isDerivedDate(record, 'birth');
  const deathDerived = isDerivedDate(record, 'death');
  const derivedNote = t('admin.derivedNote');

  /**
   * Writes a field's problem in the current language.
   *
   * @param {{code: string}} problem The problem, with any bounds.
   * @returns {string} e.g. "Enter a whole number between 1 and 31."
   */
  const problemText = (problem) => t(`admin.fieldErrors.${problem.code}`, {
    ...problem,
    defaultValue: t('admin.fieldErrors.invalid'),
  });

  const handleChange = (field, nextValue) => {
    const nextValues = { ...values, [field]: nextValue };
    setValues(nextValues);
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: validateField(field, nextValue) }));
    }
    if (isNew && errors.name_es && NAME_FIELDS.includes(field) && nextValue.trim()) {
      setErrors((prev) => ({ ...prev, name_es: null }));
    }
    onChangesUpdate?.(computeChanges(nextValues, baseline));
  };

  const handleBlur = (field) => {
    const err = validateField(field, values[field]);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleDiscard = () => {
    setValues(baseline);
    setErrors({});
    setSaveError('');
    onChangesUpdate?.([]);
  };

  const handleSave = async () => {
    const nextErrors = {};
    Object.keys(INT_BOUNDS).forEach((field) => {
      const err = validateField(field, values[field]);
      if (err) nextErrors[field] = err;
    });
    if (isNew && !NAME_FIELDS.some((field) => values[field].trim())) {
      nextErrors.name_es = { code: 'name_required' };
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return false;

    setSaving(true);
    setSaveError('');
    try {
      const saved = isNew
        ? await createPerson(record.ref, values)
        : await updatePerson(record.person_id, values);
      onSaved(saved, changes, isNew);
      return true;
    } catch (err) {
      if (err.fieldCodes) setErrors((prev) => ({ ...prev, ...err.fieldCodes }));
      setSaveError(err.code || 'save_failed');
      return false;
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (saveActionRef) {
      saveActionRef.current = { save: handleSave };
    }
  });

  const fieldClass = (field) => {
    const edited = values[field].trim() !== baseline[field].trim();
    if (errors[field]) return 'is-invalid';
    return edited ? 'admin-field-edited' : '';
  };

  const renderTextInput = (field, { isHebrew = false } = {}) => (
    <Form.Group className="mb-2" controlId={`admin-${field}`}>
      <Form.Label className="small fw-semibold text-muted mb-1 d-flex align-items-center gap-1">
        {t(`admin.fields.${field}`)}
        {values[field].trim() !== baseline[field].trim() && (
          <span className="admin-edited-dot" aria-label={t('admin.edited')} />
        )}
      </Form.Label>
      <Form.Control
        size="sm"
        type="text"
        dir={isHebrew ? 'rtl' : 'ltr'}
        lang={isHebrew ? 'he' : 'es'}
        placeholder={t('admin.empty')}
        value={values[field]}
        className={fieldClass(field)}
        onChange={(e) => handleChange(field, e.target.value)}
      />
      {errors[field] && <div className="text-danger small mt-1">{problemText(errors[field])}</div>}
    </Form.Group>
  );

  const renderDateGroup = (label, dayKey, monthKey, yearKey, helperNote = '') => {
    const groupError = errors[dayKey] || errors[monthKey] || errors[yearKey];
    return (
      <div className="mb-2">
        <div className="small fw-semibold text-muted mb-1">{label}</div>
        <div className="d-flex gap-1">
          <Form.Control
            size="sm"
            inputMode="numeric"
            placeholder={t('admin.day')}
            aria-label={t('admin.datePart', { date: label, part: t('admin.day') })}
            value={values[dayKey]}
            className={fieldClass(dayKey)}
            onChange={(e) => handleChange(dayKey, e.target.value)}
            onBlur={() => handleBlur(dayKey)}
          />
          <Form.Control
            size="sm"
            inputMode="numeric"
            placeholder={t('admin.month')}
            aria-label={t('admin.datePart', { date: label, part: t('admin.month') })}
            value={values[monthKey]}
            className={fieldClass(monthKey)}
            onChange={(e) => handleChange(monthKey, e.target.value)}
            onBlur={() => handleBlur(monthKey)}
          />
          <Form.Control
            size="sm"
            inputMode="numeric"
            placeholder={t('admin.year')}
            aria-label={t('admin.datePart', { date: label, part: t('admin.year') })}
            value={values[yearKey]}
            className={fieldClass(yearKey)}
            onChange={(e) => handleChange(yearKey, e.target.value)}
            onBlur={() => handleBlur(yearKey)}
          />
        </div>
        {helperNote && !groupError && <div className="text-muted small mt-1">{helperNote}</div>}
        {groupError && <div className="text-danger small mt-1">{problemText(groupError)}</div>}
      </div>
    );
  };

  return (
    <div className="admin-record-form pt-2 border-top">
      {isNew && (
        <p className="small text-muted mb-2">{t('admin.photoOnlyNote')}</p>
      )}

      <div className="admin-form-grid">
        {renderTextInput('name_es')}
        {renderTextInput('surname_es')}
        {renderTextInput('name_he', { isHebrew: true })}
        {renderTextInput('surname_he', { isHebrew: true })}
        {renderTextInput('maiden_name_es')}
        {renderTextInput('maiden_name_he', { isHebrew: true })}
        {renderTextInput('father_name_es')}
        {renderTextInput('father_name_he', { isHebrew: true })}
        {renderTextInput('husband_name_es')}
        {renderTextInput('husband_name_he', { isHebrew: true })}
      </div>

      <div className="admin-date-grid mt-2">
        {renderDateGroup(
          t('admin.birthDate'),
          'birth_day',
          'birth_month',
          'birth_year',
          birthDerived ? derivedNote : '',
        )}
        {renderDateGroup(
          t('admin.deathDate'),
          'death_day',
          'death_month',
          'death_year',
          deathDerived ? derivedNote : '',
        )}
        {renderDateGroup(
          t('admin.hebrewDeathDate'),
          'death_day_he',
          'death_month_he',
          'death_year_he',
        )}
      </div>

      <div className="admin-form-grid mt-2">
        <Form.Group className="mb-2" controlId="admin-age_of_death">
          <Form.Label className="small fw-semibold text-muted mb-1 d-flex align-items-center gap-1">
            {t('admin.fields.age_of_death')}
            {values.age_of_death.trim() !== baseline.age_of_death.trim() && (
              <span className="admin-edited-dot" aria-label={t('admin.edited')} />
            )}
          </Form.Label>
          <Form.Control
            size="sm"
            inputMode="numeric"
            placeholder={t('admin.age')}
            value={values.age_of_death}
            className={fieldClass('age_of_death')}
            onChange={(e) => handleChange('age_of_death', e.target.value)}
            onBlur={() => handleBlur('age_of_death')}
          />
          {errors.age_of_death && (
            <div className="text-danger small mt-1">{problemText(errors.age_of_death)}</div>
          )}
        </Form.Group>

        <div className="mb-2">
          <div className="small fw-semibold text-muted mb-1">{t('admin.locationFixed')}</div>
          <div className="small py-1">{describeLocation(record, t)}</div>
        </div>
      </div>

      <Form.Group className="mb-3" controlId="admin-epitaph">
        <Form.Label className="small fw-semibold text-muted mb-1 d-flex align-items-center gap-1">
          {t('admin.epitaphLabel')}
          {values.epitaph.trim() !== baseline.epitaph.trim() && (
            <span className="admin-edited-dot" aria-label={t('admin.edited')} />
          )}
        </Form.Label>
        <Form.Control
          as="textarea"
          rows={3}
          size="sm"
          placeholder={t('admin.empty')}
          value={values.epitaph}
          className={fieldClass('epitaph')}
          onChange={(e) => handleChange('epitaph', e.target.value)}
        />
      </Form.Group>

      {saveError && (
        <Alert variant="danger" className="py-2 small">
          <div className="fw-semibold">{t('admin.saveFailed')}</div>
          <div>{errorText(t, saveError)}</div>
        </Alert>
      )}

      <div className="d-flex align-items-center gap-2 pt-2 border-top">
        <Button
          variant="success"
          size="sm"
          className="filters-apply"
          disabled={!isDirty || errorCount > 0 || saving}
          onClick={handleSave}
        >
          {saving ? (
            <>
              <Spinner animation="border" size="sm" className="me-1" />
              {t('admin.saving')}
            </>
          ) : t(isNew ? 'admin.addPerson' : 'admin.saveChanges')}
        </Button>
        <Button
          variant="outline-secondary"
          size="sm"
          disabled={!isDirty || saving}
          onClick={handleDiscard}
        >
          {t('admin.discard')}
        </Button>
        {errorCount > 0 && (
          <span className="text-danger small fw-semibold ms-1">
            {t('admin.fixFields', { count: errorCount })}
          </span>
        )}
      </div>
    </div>
  );
}

export default AdminRecordForm;
