/**
 * Gravestone Record View (N8): a detail panel showing a person's names, dates,
 * age at death, relatives, and epitaph in Spanish and Hebrew, alongside photos.
 *
 * A band at the top holds the pane's controls (back to the results, Share,
 * close) and the name (the Hebrew one first when the stone carries no Latin
 * name); it stays in view as the record scrolls, so it is always clear whose
 * record is open. Under it come the portrait, the years and the Hebrew date
 * of death, and where the grave is. Every grave uses the same layout, and a
 * field with no value on record reads "Not on record" on a quiet coloured
 * bar. A date worked out rather than carved is shown as a range, with a note
 * saying where it comes from. The additional details are shown at first;
 * "Show less" folds them away and "Show more" brings them back. The grave's
 * photos, from Cloudinary, show as a strip of thumbnails, with the portrait
 * (if any) beside the dates; clicking one opens PhotoLightbox, a full-screen
 * carousel with zoom. A grave with no photos shows a note in their place.
 *
 * Between the header and the photos, a person's record holds the Remember
 * block (RememberBlock.jsx): candles, pebbles and the next yahrzeit. A
 * photo-only record, with nobody named, has none. The Share button copies a
 * link to the record (N5, recordLinks.js).
 *
 * In admin mode (A3, A4) a person's additional details become the editable
 * AdminRecordForm; on a photo-only record it opens a blank form to add a
 * person, while the rest of the record stays as it is.
 *
 * Its words come from the locale files under `record.`; carved names, dates'
 * numbers and the epitaph are shown as they are.
 */

import { Suspense, lazy, useEffect, useState } from 'react';
import { Button, Collapse, Spinner } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import { describeYears, formatHebrewDate, formatPersonDate, hasValue, isDerivedDate } from './recordDates.js';
import { describeLocation, displayLatinName, personNames } from './labels.js';
import { thumbnailUrl } from './cloudinary.js';
import PhotoLightbox from './PhotoLightbox.jsx';
import RememberBlock from './RememberBlock.jsx';
import { shareLink } from './recordLinks.js';
import { useLanguage } from './useLanguage.js';

// Only admins use the editing form, so it is loaded the first time one opens a record.
const AdminRecordForm = lazy(() => import('./AdminRecordForm.jsx'));

/** How long the Share button says "Link copied", in milliseconds. */
const COPIED_TIME = 2500;

/**
 * One labelled field of the Additional details section. A missing value
 * reads "Not on record" on a coloured bar; zero is a value and is shown.
 *
 * @param {object} props
 * @param {string} props.label The field's name.
 * @param {?(string|number)} props.value The field's value, or null.
 * @param {boolean} [props.isHebrew] Whether the value is Hebrew, set right to left.
 * @param {?string} [props.note] A remark shown in small type under the value,
 *   e.g. where a derived date comes from.
 * @param {boolean} [props.wide] Whether it takes a whole row of the grid.
 * @returns {JSX.Element} The label and its value.
 */
function DetailField({ label, value, isHebrew = false, note = null, wide = false }) {
  const { t } = useTranslation();
  return (
    <div className={wide ? 'detail-field detail-wide' : 'detail-field'}>
      <div className="fw-semibold small text-muted mb-1">{label}</div>
      {hasValue(value) ? (
        <>
          <div dir={isHebrew ? 'rtl' : 'ltr'} lang={isHebrew ? 'he' : 'es'}>
            {value}
          </div>
          {note && <div className="small text-muted">{note}</div>}
        </>
      ) : (
        <span className="redacted">{t('common.notOnRecord')}</span>
      )}
    </div>
  );
}

/**
 * The Share button (N5). Where the browser has a share sheet, as phones do,
 * it opens it with the person's name and a link to the record, to send by
 * message or email in one step. Elsewhere it copies the link and says so for
 * a moment, or, where copying is not allowed, shows the link in a prompt to
 * copy by hand.
 *
 * @param {object} props
 * @param {object} props.record The record pane's record (ref, persons, person_id).
 * @returns {JSX.Element} The button.
 */
function ShareButton({ record }) {
  const { t } = useTranslation();
  // The link opens in the language of the page (N5).
  const language = useLanguage();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), COPIED_TIME);
    return () => window.clearTimeout(timer);
  }, [copied]);

  /** Shares the link, or copies it, or shows it (see ShareButton). */
  const handleClick = async () => {
    const link = shareLink(record, language);
    if (navigator.share) {
      try {
        await navigator.share({ title: personNames(record, t).primary, url: link });
        return;
      } catch (error) {
        // Closing the share sheet is a change of mind, not a failure.
        if (error?.name === 'AbortError') return;
        // Any other refusal falls back to copying the link.
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt(t('record.copyLinkPrompt'), link);
    }
  };

  return (
    <Button variant="outline-secondary" size="sm" className="me-2" onClick={handleClick} aria-live="polite">
      {copied ? `✓ ${t('record.linkCopied')}` : t('record.share')}
    </Button>
  );
}

/**
 * The record pane beside the results list.
 *
 * @param {object} props
 * @param {object} props.record The grave from /api/graves/<ref> (ref, section,
 *   row, stone, photos), merged with the columns of the person selected on it.
 * @param {function(): void} props.onClose Closes the pane and clears the selection.
 * @param {boolean} props.detailsOpen Whether the additional details are shown.
 *   The explore page keeps this, so that the choice carries over from one
 *   record to the next.
 * @param {function(): void} props.onToggleDetails Shows or folds away the details.
 * @param {boolean} [props.adminMode] Whether an admin is editing records.
 * @param {number} [props.editVersion] Goes up after each save, so that the form
 *   and the Remember block (whose yahrzeit may have moved) start afresh.
 * @param {?function(object, Array<object>, boolean): void} [props.onPersonSaved] Called after a save.
 * @param {?function(Array<object>): void} [props.onChangesUpdate] Told of the unsaved changes.
 * @param {?object} [props.saveActionRef] Ref the form fills with `{ save }`.
 * @returns {JSX.Element} The record pane.
 */
function RecordPane({
  record,
  onClose,
  detailsOpen,
  onToggleDetails,
  adminMode = false,
  editVersion = 0,
  onPersonSaved = null,
  onChangesUpdate = null,
  saveActionRef = null,
}) {
  const { t } = useTranslation();
  // The photo open in the lightbox, as an index into lightboxPhotos, or null when it is shut.
  const [lightboxIndex, setLightboxIndex] = useState(null);

  const names = personNames(record, t);
  const location = describeLocation(record, t);
  const years = describeYears(record, t);
  const birthDate = formatPersonDate(record, 'birth', t);
  const deathDate = formatPersonDate(record, 'death', t);
  // The note under a derived date, saying where it comes from.
  const birthNote = isDerivedDate(record, 'birth') ? t('record.derivedBirth') : null;
  const deathNote = isDerivedDate(record, 'death') ? t('record.derivedDeath') : null;
  const hebrewDeathDate = formatHebrewDate(
    record.death_day_he, record.death_month_he, record.death_year_he, t,
  );

  // A photo whose public ID names it a portrait (photo names describe the
  // view: front, text, portrait, ...) fills the portrait slot in the header.
  const portraitPhoto = record.photos.find(
    (photo) => photo.cloudinary_public_id.toLowerCase().includes('portrait'),
  ) ?? null;

  // The strip leaves the portrait out, as it is already in the header; the
  // lightbox shows every photo, the portrait first.
  const stripPhotos = record.photos.filter((photo) => photo !== portraitPhoto);
  const lightboxPhotos = portraitPhoto ? [portraitPhoto, ...stripPhotos] : stripPhotos;

  return (
    <div className="record-pane shadow rounded bg-white p-3 d-flex flex-column">
      {/* The band that stays at the top as the record scrolls (N8): the
          controls, then the name and the Hebrew name */}
      <div className="record-sticky-head">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <Button variant="link" className="tap-target p-0 text-decoration-none text-secondary fw-semibold" onClick={onClose}>
            ← {t('record.backToResults')}
          </Button>
          <div>
            <ShareButton record={record} />
            <Button variant="light" size="sm" className="tap-target" onClick={onClose} aria-label={t('common.close')}>
              ×
            </Button>
          </div>
        </div>
        <div className="d-flex justify-content-between align-items-baseline gap-3 flex-wrap">
          <h3
            className="record-name h4 mb-0"
            dir={names.primaryIsHebrew ? 'rtl' : undefined}
            lang={names.primaryIsHebrew ? 'he' : undefined}
          >
            {names.primary}
          </h3>
          {names.secondary && (
            <div className="record-name-hebrew h5 mb-0" dir="rtl" lang="he">{names.secondary}</div>
          )}
        </div>
      </div>

      {/* Under the band: portrait, dates and location */}
      <div className="d-flex align-items-start gap-3 mt-3 mb-3">
        {portraitPhoto ? (
          <button
            type="button"
            className="record-portrait p-0 border rounded flex-shrink-0"
            onClick={() => setLightboxIndex(0)}
            aria-label={t('record.openPortrait')}
          >
            <img src={thumbnailUrl(portraitPhoto.cloudinary_public_id, 80)} alt="" />
          </button>
        ) : (
          <div className="record-portrait bg-light border rounded flex-shrink-0" aria-hidden="true"></div>
        )}
        <div className="flex-grow-1 min-w-0">
          <div className="record-dates">
            {years !== '—' && <span>{years}</span>}
            {years !== '—' && hebrewDeathDate && <span className="mx-2 text-muted">&middot;</span>}
            {hebrewDeathDate && <span>{hebrewDeathDate}</span>}
          </div>
          <hr className="my-2" style={{ borderColor: '#d4cbb8' }} />
          <div className="text-muted small">{location}</div>
        </div>
      </div>

      {/* Candles, pebbles and the next yahrzeit (N6, N7), for a named person */}
      {record.person_id && <RememberBlock key={editVersion} personId={record.person_id} names={names} adminMode={adminMode} />}

      {/* Photos: a strip of thumbnails; clicking one opens it in the lightbox */}
      {stripPhotos.length > 0 ? (
        <div className="record-photo-strip d-flex gap-2 mb-4 overflow-auto pb-2">
          {stripPhotos.map((photo) => {
            // The lightbox shows the portrait first, so a photo's place there
            // can be one ahead of its place in the strip.
            const lightboxPosition = lightboxPhotos.indexOf(photo);
            return (
              <button
                type="button"
                key={photo.cloudinary_public_id}
                className="record-photo-tile p-0 border rounded flex-shrink-0"
                onClick={() => setLightboxIndex(lightboxPosition)}
                aria-label={t('record.openPhoto', { number: lightboxPosition + 1, total: lightboxPhotos.length })}
              >
                <img src={thumbnailUrl(photo.cloudinary_public_id, 120)} alt="" loading="lazy" />
              </button>
            );
          })}
        </div>
      ) : (
        <p className="record-photos-note small text-muted mb-4">
          {portraitPhoto ? t('record.onlyPortrait') : t('record.photosSoon')}
        </p>
      )}

      <PhotoLightbox
        photos={lightboxPhotos}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
        title={names.primary}
      />

      {/* The admin's form (A3, A4), or the additional details (N8): shown at
          first, folded away by "Show less" */}
      {adminMode ? (
        <Suspense fallback={<Spinner animation="border" variant="success" role="status" className="mx-auto my-4" />}>
          <AdminRecordForm
            key={`${record.ref}:${record.person_id ?? 'new'}:${editVersion}`}
            record={record}
            onSaved={onPersonSaved}
            onChangesUpdate={onChangesUpdate}
            saveActionRef={saveActionRef}
          />
        </Suspense>
      ) : (
        <div className="mt-auto">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h4 className="h6 fw-semibold mb-0">{t('record.additionalDetails')}</h4>
            <Button
              variant="link"
              size="sm"
              className="record-details-toggle tap-target p-0 text-decoration-none fw-semibold"
              onClick={onToggleDetails}
              aria-controls="additional-details-collapse"
              aria-expanded={detailsOpen}
            >
              {detailsOpen ? t('record.showLess') : t('record.showMore')} <span aria-hidden="true">{detailsOpen ? '▴' : '▾'}</span>
            </Button>
          </div>

          <Collapse in={detailsOpen}>
            <div id="additional-details-collapse" className="pt-3 border-top">
              {/* Dates and place, then relatives (Latin beside Hebrew), then the epitaph */}
              <div className="detail-grid mb-3">
                <DetailField label={t('record.fields.birthDate')} value={birthDate} note={birthNote} />
                <DetailField label={t('record.fields.deathDate')} value={deathDate} note={deathNote} />
                <DetailField label={t('record.fields.hebrewDeathDate')} value={hebrewDeathDate} />
                <DetailField label={t('record.fields.ageAtDeath')} value={record.age_of_death} />
                <DetailField label={t('record.fields.location')} value={location} wide />
              </div>

              <div className="detail-grid detail-grid-pairs mb-3">
                <DetailField label={t('record.fields.fatherName')} value={displayLatinName(record.father_name_es)} />
                <DetailField label={t('record.fields.fatherNameHebrew')} value={record.father_name_he} isHebrew={true} />
                <DetailField label={t('record.fields.husbandName')} value={displayLatinName(record.husband_name_es)} />
                <DetailField label={t('record.fields.husbandNameHebrew')} value={record.husband_name_he} isHebrew={true} />
                <DetailField label={t('record.fields.maidenName')} value={displayLatinName(record.maiden_name_es)} />
                <DetailField label={t('record.fields.maidenNameHebrew')} value={record.maiden_name_he} isHebrew={true} />
              </div>

              <DetailField label={t('record.fields.epitaph')} value={record.epitaph} />
            </div>
          </Collapse>
        </div>
      )}
    </div>
  );
}

export default RecordPane;
