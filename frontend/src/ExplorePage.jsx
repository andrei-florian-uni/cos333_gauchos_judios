/**
 * Explore page (/explore): the cemetery map (N4) filling the page under the
 * site's navigation bar (SiteNav.jsx), with the search panel (N2, N3) and the
 * record pane (N8) floating over its left side, so the map stays visible on
 * the right.
 *
 * When a signed-in admin opens the page, Admin Mode (A1, A3, A4) turns on
 * automatically, with a "View as a visitor" toggle in the account menu, an
 * unsaved-changes confirmation modal before navigating away, and a 6-second
 * confirmation toast after saving.
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Spinner, Alert, Form, Button, Modal } from 'react-bootstrap';
import { getMapGraves, getRecord, searchArchive } from './api.js';
import CemeteryMap from './CemeteryMap.jsx';
import FiltersMenu from './FiltersMenu.jsx';
import RecordPane from './RecordPane.jsx';
import SiteNav from './SiteNav.jsx';
import { useAuth } from './useAuth.js';
import { describeYears } from './recordDates.js';
import { matchQuality, personNames } from './labels.js';
import {
  NO_FILTERS, clearFilters, describeFilters, hasFilters, passesFilters, readFilters,
  searchParamsFor,
} from './searchFilters.js';

/** How many people a list shows at first, and how many more each "Show more" adds. */
const PAGE_SIZE = 50;

/** No graves to highlight; one Set for good, so the map is not told of a change. */
const NO_MATCHES = new Set();

/**
 * Describes where a grave is, e.g. "Women · Row 12 · Stone 4".
 *
 * @param {object} person A search result with section, row and stone.
 * @returns {string} The grave's location in words.
 */
function describeGrave(person) {
  const section = person.section.charAt(0).toUpperCase() + person.section.slice(1);
  return `${section} · Row ${person.row} · Stone ${person.stone}`;
}

/**
 * Lists the people of every grave, in the graves' order, each as a row of the
 * results list. Photo-only stones hold no people, so they add no rows.
 *
 * @param {Array<object>} graves The graves from /api/map/graves.
 * @returns {Array<object>} One row per person, in cemetery order.
 */
function listPeople(graves) {
  return graves.flatMap((grave) => grave.persons.map((person) => ({
    ...person,
    ref: grave.ref,
    section: grave.section,
    row: grave.row,
    stone: grave.stone,
    photo: grave.photo,
  })));
}

/**
 * The filters in use, as chips, each with a × that removes it.
 *
 * @param {object} props
 * @param {object} props.filters The filters in the URL.
 * @param {function(string[]): void} props.onRemove Called with the filter keys
 *   that a chip's × clears.
 * @returns {JSX.Element[]} One chip per filter in use; none when no filter is set.
 */
function FilterChips({ filters, onRemove }) {
  return describeFilters(filters).map((chip) => (
    <span key={chip.keys.join()} className="filter-chip">
      {chip.label}
      <button
        type="button"
        className="filter-chip-remove"
        aria-label={`Remove filter: ${chip.label}`}
        onClick={() => onRemove(chip.keys)}
      >
        ×
      </button>
    </span>
  ));
}

/**
 * The search box, with the Filters button and the chips of the filters in use
 * underneath.
 *
 * @param {object} props
 * @param {string} props.initialQuery The query in the URL.
 * @param {object} props.filters The filters in the URL.
 * @param {function(string, object): void} props.onSearch Called with the
 *   trimmed query and the filters to search with.
 * @returns {JSX.Element} The search form and its filters.
 */
function SearchForm({ initialQuery, filters, onSearch }) {
  const [text, setText] = useState(initialQuery);

  const handleSubmit = (e) => {
    e.preventDefault();
    onSearch(text.trim(), filters);
  };

  return (
    <div className="mt-2">
      <Form onSubmit={handleSubmit} className="d-flex gap-2" role="search">
        <Form.Control
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search for a name..."
          aria-label="Name to search for"
        />
        <Button variant="success" type="submit" style={{ backgroundColor: '#3e5a4d', borderColor: '#3e5a4d' }}>
          Search
        </Button>
      </Form>
      <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
        <FiltersMenu filters={filters} onApply={(chosen) => onSearch(text.trim(), chosen)} />
        <FilterChips filters={filters} onRemove={(keys) => onSearch(text.trim(), clearFilters(filters, keys))} />
      </div>
    </div>
  );
}

/**
 * Renders the search box, the list and, once a row or a grave is clicked, the
 * record pane beside it.
 *
 * @returns {JSX.Element} The explore page.
 */
function ExplorePage() {
  const { session } = useAuth();
  const isAdmin = Boolean(session?.user?.is_admin);
  const [visitorPreview, setVisitorPreview] = useState(false);
  const adminMode = isAdmin && !visitorPreview;

  // Unsaved admin edits: list of { field, label, before, after } from AdminRecordForm.
  const [unsavedChanges, setUnsavedChanges] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [saveNotice, setSaveNotice] = useState('');
  const [editVersion, setEditVersion] = useState(0);
  const saveActionRef = useRef(null);
  const hasUnsaved = adminMode && unsavedChanges.length > 0;

  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') || '';
  const urlParams = searchParams.toString();
  const filters = useMemo(() => readFilters(new URLSearchParams(urlParams)), [urlParams]);
  const filtersSet = hasFilters(filters);
  const searchString = searchParamsFor(urlQuery, filters).toString();

  const [archiveAttempt, setArchiveAttempt] = useState(0);
  const [archive, setArchive] = useState({ attempt: -1, people: [], mapData: null, error: null });
  const archiveLoading = archive.attempt !== archiveAttempt;

  const [attempt, setAttempt] = useState(0);
  const [finished, setFinished] = useState({ key: '', results: [], error: null });

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordError, setRecordError] = useState(null);
  const [selectedRef, setSelectedRef] = useState(null);
  const requestedRecord = useRef(null);
  const paneOpen = Boolean(selectedRecord || recordLoading || recordError);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const panelsRef = useRef(null);

  const searchKey = urlQuery ? `${attempt}:${searchString}` : '';
  const isLoading = searchKey !== '' && finished.key !== searchKey;
  const shown = !isLoading && searchKey !== '' ? finished : { results: [], error: null };

  // Load everyone when the page opens, on "Try again", and after an admin save.
  useEffect(() => {
    const controller = new AbortController();
    getMapGraves(controller.signal)
      .then((mapData) => setArchive({
        attempt: archiveAttempt, people: listPeople(mapData.graves), mapData, error: null,
      }))
      .catch((err) => {
        if (!controller.signal.aborted) {
          setArchive({ attempt: archiveAttempt, people: [], mapData: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [archiveAttempt]);

  // Run the search whenever the query, the filters or the attempt change.
  useEffect(() => {
    if (!urlQuery) return undefined;
    const controller = new AbortController();
    searchArchive(urlQuery, filters, controller.signal)
      .then((results) => setFinished({ key: searchKey, results, error: null }))
      .catch((err) => {
        if (err.name !== 'AbortError') setFinished({ key: searchKey, results: [], error: err.message });
      });
    return () => controller.abort();
  }, [urlQuery, filters, searchKey]);

  // Warn before closing the browser tab when there are unsaved admin edits.
  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsaved]);

  // Clear the save confirmation toast after 6 seconds.
  useEffect(() => {
    if (!saveNotice) return undefined;
    const timer = setTimeout(() => setSaveNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [saveNotice]);

  const forceCloseRecord = useCallback(() => {
    requestedRecord.current = null;
    setSelectedRecord(null);
    setSelectedRef(null);
    setRecordLoading(false);
    setRecordError(null);
    setUnsavedChanges([]);
  }, []);

  const guardAction = useCallback((action) => {
    if (hasUnsaved) {
      setPendingAction(() => action);
    } else {
      action();
    }
  }, [hasUnsaved]);

  const closeRecord = useCallback(() => {
    guardAction(forceCloseRecord);
  }, [guardAction, forceCloseRecord]);

  const handleToggleAdminMode = useCallback(() => {
    guardAction(() => {
      setUnsavedChanges([]);
      setVisitorPreview((prev) => !prev);
    });
  }, [guardAction]);

  const handlePersonSaved = useCallback((updatedPerson, changes) => {
    setSelectedRecord((prev) => (prev ? { ...prev, ...updatedPerson, person_id: prev.person_id } : prev));
    setUnsavedChanges([]);
    setEditVersion((v) => v + 1);
    setArchiveAttempt((n) => n + 1);
    if (urlQuery) setAttempt((n) => n + 1);
    const summary = changes.slice(0, 2).map((c) => `${c.label}: ${c.before} → ${c.after}`).join(', ');
    setSaveNotice(summary ? `Saved · ${summary}` : 'Saved');
  }, [urlQuery]);

  const handleSearch = (query, newFilters) => {
    guardAction(() => {
      const next = searchParamsFor(query, newFilters);
      if (next.toString() === searchString) {
        setAttempt((count) => count + 1);
      } else {
        setSearchParams(next);
      }
      forceCloseRecord();
    });
  };

  const loadRecord = useCallback((ref, personId) => {
    const key = `${ref}|${personId ?? ''}`;
    if (requestedRecord.current === key) return;
    requestedRecord.current = key;
    setSelectedRef(ref);
    setRecordLoading(true);
    setRecordError(null);
    setUnsavedChanges([]);
    getRecord(ref)
      .then((graveData) => {
        if (requestedRecord.current !== key) return;
        const fullPersonData = graveData.persons.find((p) => p.id === personId) || {};
        setSelectedRecord({ ...graveData, ...fullPersonData, person_id: personId });
        setRecordLoading(false);
      })
      .catch((err) => {
        if (requestedRecord.current !== key) return;
        requestedRecord.current = null;
        setSelectedRecord(null);
        setRecordError(err.message);
        setRecordLoading(false);
      });
  }, []);

  const openRecord = useCallback((ref, personId) => {
    guardAction(() => loadRecord(ref, personId));
  }, [guardAction, loadRecord]);

  const isNameSearch = urlQuery !== '';
  const listOpen = isNameSearch || filtersSet;
  const everyoneFiltered = useMemo(
    () => archive.people.filter((person) => passesFilters(person, filters)),
    [archive.people, filters],
  );
  let rows = [];
  if (isNameSearch) rows = shown.results;
  else if (filtersSet) rows = everyoneFiltered;
  const listLoading = listOpen && (isNameSearch ? isLoading : archiveLoading);
  const listError = isNameSearch ? shown.error : archive.error;
  const count = rows.length;

  const listKey = isNameSearch ? searchKey : `everyone:${searchString}`;
  const [visible, setVisible] = useState({ key: '', count: PAGE_SIZE });
  const visibleCount = visible.key === listKey ? visible.count : PAGE_SIZE;

  const highlight = (isNameSearch || filtersSet) && !listLoading && !listError;
  const highlightedRows = isNameSearch ? rows.slice(0, visibleCount) : rows;
  const highlightKey = highlightedRows.map((person) => person.ref).join(',');
  const matchRefs = useMemo(
    () => (highlight && highlightKey ? new Set(highlightKey.split(',')) : NO_MATCHES),
    [highlight, highlightKey],
  );

  return (
    <div className="explore-page">
      <SiteNav page="explore" adminMode={adminMode} onToggleAdminMode={handleToggleAdminMode} />

      <div className="explore-body">
        <CemeteryMap
          mapData={archive.mapData}
          loadError={archive.error}
          matchRefs={matchRefs}
          selectedRef={selectedRef}
          onOpenRecord={openRecord}
          coveredRef={panelsRef}
        />

        <div className={`explore-panels${paneOpen ? ' record-open' : ''}`} ref={panelsRef}>
          {/* Search panel (N2, N3) */}
          <section className="explore-panel" aria-label="Search">
            <h2 className="h5 mb-0">Archive search</h2>
            <SearchForm key={urlQuery} initialQuery={urlQuery} filters={filters} onSearch={handleSearch} />

            <div className="explore-panel-scroll mt-3">
              {!listOpen && (
                <p className="explore-help mb-0">
                  Type your relative's name (first name, surname or both, in Spanish or
                  Hebrew letters) and press Search. Use Filters to narrow the list by year of
                  birth, year of death, or where the grave lies in the cemetery (section and row).
                </p>
              )}

              {listLoading && (
                <div className="text-center py-4" role="status">
                  <Spinner animation="border" variant="success" />
                  <p className="mt-2 text-muted">{isNameSearch ? 'Searching archive...' : 'Loading the archive...'}</p>
                </div>
              )}

              {!listLoading && listError && (
                <Alert variant="danger" className={listOpen ? undefined : 'mt-3 mb-0'}>
                  {listError}
                  {!isNameSearch && (
                    <Button variant="link" className="p-0 ms-2 align-baseline" onClick={() => setArchiveAttempt((n) => n + 1)}>
                      Try again
                    </Button>
                  )}
                </Alert>
              )}

              {!listLoading && !listError && count === 0 && (isNameSearch || filtersSet) && (
                <Alert variant="info" role="status">
                  {isNameSearch
                    ? `No people found matching "${urlQuery}"${filtersSet ? ' with these filters' : ''}.`
                    : 'No people match these filters.'}
                  {filtersSet && (
                    <Button variant="link" className="p-0 ms-2 align-baseline" onClick={() => handleSearch(urlQuery, NO_FILTERS)}>
                      Clear filters
                    </Button>
                  )}
                </Alert>
              )}

              {!listLoading && count > 0 && (
                <>
                  <p className="text-muted small mb-2" role="status">
                    {isNameSearch
                      ? `${count} ${count === 1 ? 'result' : 'results'} · best match first · highlighted on the map`
                      : `${count} ${count === 1 ? 'person' : 'people'} · in cemetery order${filtersSet ? ' · highlighted on the map' : ''}`}
                  </p>
                  <ul className="result-list">
                    {rows.slice(0, visibleCount).map((person) => {
                      const names = personNames(person);
                      const quality = isNameSearch ? matchQuality(person.score, urlQuery) : null;
                      const isSelected = selectedRecord?.person_id === person.person_id;
                      return (
                        <li key={person.person_id}>
                          <button
                            type="button"
                            className={`result-item${isSelected ? ' result-item-selected' : ''}`}
                            aria-current={isSelected ? 'true' : undefined}
                            onClick={() => openRecord(person.ref, person.person_id)}
                          >
                            <span className="d-flex justify-content-between gap-2">
                              <span
                                className="fw-bold"
                                dir={names.primaryIsHebrew ? 'rtl' : undefined}
                                lang={names.primaryIsHebrew ? 'he' : undefined}
                              >
                                {names.primary}
                              </span>
                              {names.secondary && <span dir="rtl" lang="he">{names.secondary}</span>}
                            </span>
                            <span className="d-flex justify-content-between gap-2 small text-muted">
                              <span>{describeGrave(person)} · {describeYears(person)}</span>
                              {quality && (
                                <span
                                  className={`match-badge match-${quality.tone} align-self-center`}
                                  title={`Search score ${person.score.toFixed(2)}`}
                                >
                                  {quality.label}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {count > visibleCount && (
                    <div className="d-flex justify-content-between align-items-center mt-2 mb-1">
                      <span className="text-muted small">Showing {visibleCount} of {count}</span>
                      <Button
                        variant="outline-secondary"
                        size="sm"
                        onClick={() => setVisible({ key: listKey, count: visibleCount + PAGE_SIZE })}
                      >
                        Show more
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Record pane (N8 / A3–A4) */}
          {paneOpen && (
            <section className="explore-panel explore-record" aria-label="Record">
              {recordLoading && (
                <div className="text-center py-5" role="status">
                  <Spinner animation="border" variant="success" />
                  <p className="mt-2 text-muted">Loading record...</p>
                </div>
              )}
              {!recordLoading && recordError && (
                <Alert variant="danger" dismissible onClose={closeRecord}>
                  {recordError}
                </Alert>
              )}
              {!recordLoading && selectedRecord && (
                <div className="explore-panel-scroll">
                  <RecordPane
                    record={selectedRecord}
                    onClose={closeRecord}
                    detailsOpen={detailsOpen}
                    onToggleDetails={() => setDetailsOpen((open) => !open)}
                    adminMode={adminMode}
                    editVersion={editVersion}
                    onPersonSaved={handlePersonSaved}
                    onChangesUpdate={setUnsavedChanges}
                    saveActionRef={saveActionRef}
                  />
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Unsaved-changes confirmation modal (wireframe 4.2) */}
      <Modal show={Boolean(pendingAction)} onHide={() => setPendingAction(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title className="h5">You have unsaved changes</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2">On this record you changed:</p>
          <ul className="small bg-light border rounded p-2 ps-4 mb-2">
            {unsavedChanges.map((change) => (
              <li key={change.field}>
                <strong>{change.label}:</strong> {change.before} → {change.after}
              </li>
            ))}
          </ul>
          <p className="small text-muted mb-0">Save before leaving, or discard your changes.</p>
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="link"
            className="text-danger text-decoration-none me-auto"
            onClick={() => {
              const next = pendingAction;
              setPendingAction(null);
              setUnsavedChanges([]);
              next();
            }}
          >
            Discard changes
          </Button>
          <Button variant="outline-secondary" size="sm" onClick={() => setPendingAction(null)}>
            Keep editing
          </Button>
          <Button
            variant="success"
            size="sm"
            className="filters-apply"
            onClick={async () => {
              const next = pendingAction;
              const ok = await saveActionRef.current?.save();
              setPendingAction(null);
              if (ok && next) next();
            }}
          >
            Save and continue
          </Button>
        </Modal.Footer>
      </Modal>

      {/* 6-second save confirmation notice (wireframe 4.3) */}
      {saveNotice && (
        <div className="admin-save-toast" role="status">
          ✓ {saveNotice}
        </div>
      )}
    </div>
  );
}

export default ExplorePage;
