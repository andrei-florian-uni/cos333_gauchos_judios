/**
 * Explore page (/explore): the cemetery map (N4) filling the page under the
 * site's navigation bar (SiteNav.jsx), with the search panel (N2, N3) and the
 * record pane (N8) floating over its left side, so the map stays visible on
 * the right.
 *
 * On arrival the page loads every grave once from /api/map/graves, which
 * draws the map and holds everyone the filters can list. Until a name or a
 * filter is entered, the search panel stays collapsed: the search box, the
 * Filters button and a short note on how to search. Filters alone list
 * everyone who passes them, in cemetery order (sections women, children,
 * men; rows in natural order; stones by number), here in the browser. A name
 * search asks /api/search for every match, best first, filtered by the API.
 * Either list shows PAGE_SIZE people at first, and "Show more" adds PAGE_SIZE
 * at a time.
 *
 * The search lives in the URL (?q=…, plus any filters, such as
 * &death_from=1920&section=women), so a search from the landing page, a shared
 * link and the browser's Back button all show the right list; clearing the
 * name and the filters collapses the panel again.
 *
 * The map and the panels share one selection. Clicking a row, or a grave on
 * the map, loads the grave from /api/graves/<ref> and opens the record pane;
 * the map highlights the graves of a name search's results (or of everyone
 * who passes the filters) and flies to the grave that is open.
 *
 * The record that is open is in the URL too (N5): the page is also served at
 * /record/<ref> (see recordLinks.js), with the person in ?person= on a shared
 * stone and the search in the rest of the query. Opening a record replaces
 * the address with its own, and closing it goes back to /explore, without
 * adding to the browser's history; arriving at a record's address (a shared
 * link, a reminder email, a return from signing in) opens that record.
 *
 * A signed-in admin sees the page in admin mode (A1, A3, A4), with "View as a
 * visitor" in the account menu. Anything that would leave a record with
 * unsaved changes, the browser's Back button included, first asks whether to
 * save or discard them; after a save a notice shows for NOTICE_TIME.
 *
 * The page's words come from the locale files (`explore.`, `admin.`), in the
 * language of the URL's ?lang=, which every address the page sets keeps.
 * Changing the language changes only the words: the search is not run again.
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Spinner, Alert, Form, Button, Modal } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import { errorText, getMapGraves, getRecord, searchArchive } from './api.js';
import CemeteryMap from './CemeteryMap.jsx';
import FiltersMenu from './FiltersMenu.jsx';
import RecordPane from './RecordPane.jsx';
import SiteNav from './SiteNav.jsx';
import { useAuth } from './useAuth.js';
import { describeYears } from './recordDates.js';
import { PERSON_PARAM, recordPath } from './recordLinks.js';
import { describeLocation, matchQuality, personNames } from './labels.js';
import { LANGUAGE_PARAM, withLanguage } from './language.js';
import { useLanguage } from './useLanguage.js';
import {
  NO_FILTERS, clearFilters, describeFilters, hasFilters, passesFilters, readFilters,
  searchParamsFor,
} from './searchFilters.js';

/** How many people a list shows at first, and how many more each "Show more" adds. */
const PAGE_SIZE = 50;

/** How long the notice after an admin's save shows, in milliseconds. */
const NOTICE_TIME = 6000;

/** No graves to highlight; one Set for good, so the map is not told of a change. */
const NO_MATCHES = new Set();

/**
 * Lists the people of every grave, in the graves' order, each as a row of the
 * results list: the person's names and years with the grave's reference,
 * section, row, stone and photo. Photo-only stones hold no people, so they
 * add no rows.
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
 * Writes one of an admin's changes to a record in the current language, for
 * the question about unsaved changes and the notice after a save.
 *
 * @param {{field: string, before: string, after: string}} change The change,
 *   as AdminRecordForm reports it ('' for an empty value).
 * @param {function} t The translation function.
 * @returns {{label: string, before: string, after: string}} The field's name
 *   and its two values, an empty one written as such.
 */
function describeChange(change, t) {
  const empty = t('admin.empty');
  return {
    label: t(`admin.fields.${change.field}`),
    before: change.before || empty,
    after: change.after || empty,
  };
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
  const { t } = useTranslation();
  return describeFilters(filters, t).map((chip) => (
    <span key={chip.keys.join()} className="filter-chip">
      {chip.label}
      <button
        type="button"
        className="filter-chip-remove"
        aria-label={t('explore.removeFilter', { label: chip.label })}
        onClick={() => onRemove(chip.keys)}
      >
        ×
      </button>
    </span>
  ));
}

/**
 * The search box, with the Filters button and the chips of the filters in use
 * underneath. It starts from the URL's query; the page gives it a new `key`
 * whenever that query changes (Back, Forward, a new search), so the box always
 * shows the query whose results are listed.
 *
 * Every action here searches for the name currently in the box: pressing
 * Search, applying filters or removing a chip.
 *
 * @param {object} props
 * @param {string} props.initialQuery The query in the URL.
 * @param {object} props.filters The filters in the URL.
 * @param {function(string, object): void} props.onSearch Called with the
 *   trimmed query and the filters to search with.
 * @returns {JSX.Element} The search form and its filters.
 */
function SearchForm({ initialQuery, filters, onSearch }) {
  const { t } = useTranslation();
  const [text, setText] = useState(initialQuery);

  /**
   * Hands the typed query to the page, with the filters unchanged.
   *
   * @param {Event} e The form's submit event.
   */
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
          placeholder={t('common.searchPlaceholder')}
          aria-label={t('explore.searchLabel')}
        />
        <Button variant="success" type="submit" style={{ backgroundColor: '#3e5a4d', borderColor: '#3e5a4d' }}>
          {t('common.searchButton')}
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
 * Renders the search box, the list (the results of the name in the URL, or
 * everyone who passes its filters; none before either is entered) and, once
 * a row or a grave is clicked, the record pane beside it.
 *
 * @returns {JSX.Element} The explore page.
 */
function ExplorePage() {
  const { t } = useTranslation();
  const language = useLanguage();
  // Admin mode (A1): on for a signed-in admin, until they view as a visitor.
  const { session } = useAuth();
  const [visitorPreview, setVisitorPreview] = useState(false);
  const adminMode = Boolean(session?.user?.is_admin) && !visitorPreview;
  // The open form's unsaved changes ({ field, before, after }), and what
  // the admin was about to do when asked about them.
  const [unsavedChanges, setUnsavedChanges] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const hasUnsaved = adminMode && unsavedChanges.length > 0;
  // After a save, the first changes saved ({ changes }), for the notice.
  const [saveNotice, setSaveNotice] = useState(null);
  // Goes up after each save, so that the form starts from the saved record.
  const [editVersion, setEditVersion] = useState(0);
  // Filled by the form with { save }, for the question's "Save and continue".
  const saveActionRef = useRef(null);

  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // The record in the URL (/record/<ref>?person=<id>), if any.
  const { ref: urlRef = null } = useParams();
  const urlPerson = searchParams.get(PERSON_PARAM);
  const urlQuery = searchParams.get('q') || '';
  // A new filters object only when the URL's search changes (the person and
  // the language are not part of it), so the search effect below does not run
  // again on every render, when a record opens or when the language changes.
  const searchOnly = new URLSearchParams(searchParams);
  searchOnly.delete(PERSON_PARAM);
  searchOnly.delete(LANGUAGE_PARAM);
  const urlParams = searchOnly.toString();
  const filters = useMemo(() => readFilters(new URLSearchParams(urlParams)), [urlParams]);
  const filtersSet = hasFilters(filters);
  // The whole search (name and filters) as one string, e.g. "q=Eva&section=women".
  const searchString = searchParamsFor(urlQuery, filters).toString();

  // Everyone in the archive, loaded once from /api/map/graves, as the list's
  // people and as the map's data. `archiveAttempt` counts the loads asked for,
  // so "Try again" after a failure loads again; `archive.attempt` is the load
  // whose outcome it holds.
  const [archiveAttempt, setArchiveAttempt] = useState(0);
  const [archive, setArchive] = useState({ attempt: -1, people: [], mapData: null, error: null });
  const archiveLoading = archive.attempt !== archiveAttempt;

  // `attempt` counts submissions, so that submitting the same search again
  // (after an error, say) runs the search again.
  const [attempt, setAttempt] = useState(0);
  // The outcome of the last search that finished, and which search it was.
  const [finished, setFinished] = useState({ key: '', results: [], error: null });

  // The record pane: the selected person merged with their grave, whether it
  // is loading, and why it could not be loaded (an error code, see api.js).
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordError, setRecordError] = useState(null);
  // The grave selected on the map; set at once on a click, before its record loads.
  const [selectedRef, setSelectedRef] = useState(null);
  // The record asked for last, as "<ref>|<person id>". A response for any
  // other record arrived late (the visitor clicked again, or closed the pane)
  // and is dropped.
  const requestedRecord = useRef(null);
  const paneOpen = Boolean(selectedRecord || recordLoading || recordError);
  // Whether the record pane shows its additional details (N8). They are shown
  // at first; a visitor who folds them away with "Show less" keeps them folded
  // on the next record they open, until they leave the page.
  const [detailsOpen, setDetailsOpen] = useState(true);
  // The panels floating over the map, so the map can keep clear of them.
  const panelsRef = useRef(null);
  // The address of the record shown, to go back to it when the admin leaves it
  // with the Back button and has unsaved changes.
  const recordAddress = useRef('/explore');
  // Values of the latest render, for loadRecord and the effect that follows
  // the address, which must not run again when only these change.
  const latest = useRef({ searchString, navigate, hasUnsaved, language });
  useEffect(() => {
    latest.current = { searchString, navigate, hasUnsaved, language };
  }, [searchString, navigate, hasUnsaved, language]);

  // Only a search with a name runs: the API finds no one without one.
  const searchKey = urlQuery ? `${attempt}:${searchString}` : '';
  const isLoading = searchKey !== '' && finished.key !== searchKey;
  const shown = !isLoading && searchKey !== '' ? finished : { results: [], error: null };

  // Load everyone when the page opens, on "Try again" and after an admin's
  // save, which may change the names and years listed. A load still
  // running when the page closes is cancelled.
  useEffect(() => {
    const controller = new AbortController();
    getMapGraves(controller.signal)
      .then((mapData) => setArchive({
        attempt: archiveAttempt, people: listPeople(mapData.graves), mapData, error: null,
      }))
      .catch((err) => {
        if (!controller.signal.aborted) {
          setArchive({ attempt: archiveAttempt, people: [], mapData: null, error: err.code ?? 'archive_failed' });
        }
      });
    return () => controller.abort();
  }, [archiveAttempt]);

  // Run the search whenever the query, the filters or the attempt change. A
  // search that a newer one overtakes is cancelled, so stale results never show.
  useEffect(() => {
    if (!urlQuery) return undefined;
    const controller = new AbortController();
    searchArchive(urlQuery, filters, controller.signal)
      .then((results) => setFinished({ key: searchKey, results, error: null }))
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setFinished({ key: searchKey, results: [], error: err.code ?? 'search_failed' });
        }
      });
    return () => controller.abort();
  }, [urlQuery, filters, searchKey]);

  // The browser itself asks before the tab is closed with unsaved changes.
  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const askFirst = (event) => event.preventDefault();
    window.addEventListener('beforeunload', askFirst);
    return () => window.removeEventListener('beforeunload', askFirst);
  }, [hasUnsaved]);

  // Put the notice of a save away after a while.
  useEffect(() => {
    if (!saveNotice) return undefined;
    const timer = window.setTimeout(() => setSaveNotice(null), NOTICE_TIME);
    return () => window.clearTimeout(timer);
  }, [saveNotice]);

  /**
   * Does something that leaves the open record: at once or, while it has
   * unsaved changes, once the admin has saved or discarded them.
   *
   * @param {function(): void} action What to do.
   */
  const guardAction = useCallback((action) => {
    if (hasUnsaved) setPendingAction(() => action);
    else action();
  }, [hasUnsaved]);

  /**
   * Empties the record pane and forgets any record still loading, leaving
   * the URL alone. It only uses state setters and a ref, so it can stay the
   * same function between renders.
   */
  const forgetRecord = useCallback(() => {
    requestedRecord.current = null;
    setSelectedRecord(null);
    setSelectedRef(null);
    setRecordLoading(false);
    setRecordError(null);
    setUnsavedChanges([]);
  }, []);

  /**
   * Closes the record pane; the address goes back from the record's to
   * /explore with the same search, replacing the history entry.
   *
   * @param {boolean} [updateUrl] False when the caller sets the address itself.
   */
  const leaveRecord = (updateUrl = true) => {
    forgetRecord();
    if (updateUrl && urlRef) {
      navigate(withLanguage(searchString ? `/explore?${searchString}` : '/explore', language), { replace: true });
    }
  };

  /** Closes the record pane, for its close buttons. */
  const closeRecord = () => guardAction(() => leaveRecord());

  /** Switches between admin mode and the visitor's view. */
  const toggleAdminMode = () => guardAction(() => {
    setUnsavedChanges([]);
    setVisitorPreview((preview) => !preview);
  });

  /**
   * Shows a record as just saved (or newly added on a photo-only stone), and
   * reloads the map and search lists so the grave's state and names update.
   *
   * @param {object} person The saved person row.
   * @param {Array<object>} changes What was changed ({ field, before, after }).
   * @param {boolean} [isNew] True when a new person was added to a photo-only grave.
   */
  const handlePersonSaved = (person, changes, isNew = false) => {
    const savedId = person.id ?? selectedRecord?.person_id ?? null;
    if (isNew && selectedRecord?.ref && savedId) {
      requestedRecord.current = `${selectedRecord.ref}|${savedId}`;
    }
    setSelectedRecord((record) => {
      if (!record) return record;
      const nextPersons = record.person_id
        ? record.persons.map((p) => (p.id === savedId ? person : p))
        : [...record.persons, person];
      return { ...record, ...person, persons: nextPersons, person_id: savedId };
    });
    setUnsavedChanges([]);
    setEditVersion((version) => version + 1);
    setArchiveAttempt((count) => count + 1);
    if (urlQuery) setAttempt((count) => count + 1);
    setSaveNotice({ changes: changes.slice(0, 2), added: isNew });
  };

  // The notice's words, written at each render so that they follow the language.
  const saveSummary = (saveNotice?.changes ?? []).map((change) => {
    const { label, before, after } = describeChange(change, t);
    return saveNotice.added ? `${label}: ${after}` : `${label}: ${before} → ${after}`;
  }).join(', ');

  /**
   * Starts a search. A new search goes into the URL, which runs it; the same
   * search again leaves the URL alone and counts a new attempt instead.
   * (Doing both for a new search would run the old one once more first.)
   * Either way the record pane closes, since its person may not be listed.
   *
   * @param {string} query The trimmed query; empty clears the results.
   * @param {object} newFilters The filters to search with.
   */
  const handleSearch = (query, newFilters) => guardAction(() => {
    const next = searchParamsFor(query, newFilters).toString();
    if (next === searchString) {
      setAttempt((count) => count + 1);
      leaveRecord();
    } else {
      leaveRecord(false);
      navigate(withLanguage(next ? `/explore?${next}` : '/explore', language));
    }
  });

  /**
   * Opens the record pane for a grave, without asking about unsaved changes:
   * loads the grave and picks the person out of it, since a shared stone holds
   * several people. It only uses state setters and refs, so it can stay the
   * same function between renders.
   *
   * Once loaded, the address becomes the record's (see recordLinks.js).
   *
   * @param {string} ref The grave's reference, e.g. "W-12-4".
   * @param {?string} personId The person to show; null (or someone not on
   *   the stone) shows the stone's first person, or nobody on a photo-only
   *   record.
   */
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
        const person = graveData.persons.find((p) => p.id === personId) ?? graveData.persons[0] ?? null;
        const shownId = person?.id ?? null;
        // The key of what is shown, which the URL will name.
        requestedRecord.current = `${ref}|${shownId ?? ''}`;
        setSelectedRecord({ ...graveData, ...(person ?? {}), person_id: shownId });
        setRecordLoading(false);
        const { searchString: search, navigate: go, language: shownLanguage } = latest.current;
        recordAddress.current = recordPath(ref, shownId, graveData.persons.length > 1, search, shownLanguage);
        go(recordAddress.current, { replace: true });
      })
      .catch((err) => {
        if (requestedRecord.current !== key) return;
        // Clear the request too, so that clicking the same grave again retries.
        requestedRecord.current = null;
        setSelectedRecord(null);
        setRecordError(err.code ?? 'record_failed');
        setRecordLoading(false);
      });
  }, []);

  /**
   * Opens a record from a click on a row or on the map. It stays the same
   * function while the unsaved changes stay none or some, which lets the map
   * skip redrawing graves. Clicking the record already open does nothing.
   *
   * @param {string} ref The grave's reference.
   * @param {?string} personId The person to show (see loadRecord).
   */
  const openRecord = useCallback((ref, personId) => {
    if (requestedRecord.current === `${ref}|${personId ?? ''}`) return;
    guardAction(() => loadRecord(ref, personId));
  }, [guardAction, loadRecord]);

  // Follow the address: a record's address that is not the record asked for
  // (on arrival, or after Back or Forward) opens it, and an address without a
  // record closes the pane. Opening a record sets the address to the record
  // asked for, so this does nothing then. When Back or Forward leave a record
  // with unsaved changes, its address is put back until the admin answers.
  useEffect(() => {
    const [ref, person] = (requestedRecord.current ?? '|').split('|');
    const isShown = urlRef
      ? ref === urlRef && (!urlPerson || urlPerson === person)
      : requestedRecord.current === null;
    if (isShown) return;
    const { hasUnsaved: mustAsk, navigate: go } = latest.current;
    if (mustAsk) {
      const target = window.location.pathname + window.location.search;
      go(recordAddress.current, { replace: true });
      setPendingAction(() => () => go(target, { replace: true }));
    } else if (urlRef) {
      loadRecord(urlRef, urlPerson);
    } else {
      forgetRecord();
    }
  }, [urlRef, urlPerson, loadRecord, forgetRecord]);

  // The list: the name search's results, best first, or everyone who passes
  // the filters, in cemetery order. It opens only once a name or a filter is
  // entered (N2, N3); until then the panel is collapsed to the search box,
  // the Filters button and a note on how to search. The archive still loads
  // at once, for the map. If it fails, the error shows in the collapsed panel
  // too, with "Try again", since the map has no way to load it again.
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

  // How many rows are shown: PAGE_SIZE for each new list, PAGE_SIZE more after
  // each "Show more". The count belongs to the list it was raised for, so a
  // new search or a change of filters starts again from PAGE_SIZE.
  const listKey = isNameSearch ? searchKey : `everyone:${searchString}`;
  const [visible, setVisible] = useState({ key: '', count: PAGE_SIZE });
  const visibleCount = visible.key === listKey ? visible.count : PAGE_SIZE;

  // The graves the map highlights, once a name or a filter narrows the list:
  // • a name search: the rows shown so far, best first. It returns every
  //   match, weak ones too, and lighting them all would cover most of the
  //   cemetery; "Show more" lights up the next rows with the list.
  // • filters alone: everyone who passes, to show where they lie.
  // With neither, the panel is collapsed and no grave is highlighted.
  const highlight = (isNameSearch || filtersSet) && !listLoading && !listError;
  const highlightedRows = isNameSearch ? rows.slice(0, visibleCount) : rows;
  const highlightKey = highlightedRows.map((person) => person.ref).join(',');
  const matchRefs = useMemo(
    () => (highlight && highlightKey ? new Set(highlightKey.split(',')) : NO_MATCHES),
    [highlight, highlightKey],
  );

  return (
    <div className="explore-page">
      <SiteNav page="explore" adminMode={adminMode} onToggleAdminMode={toggleAdminMode} />

      <div className="explore-body">
        <CemeteryMap
          mapData={archive.mapData}
          loadError={archive.error}
          matchRefs={matchRefs}
          selectedRef={selectedRef}
          onOpenRecord={openRecord}
          coveredRef={panelsRef}
        />

        {/* `record-open` lets a phone show the record in place of the search */}
        <div className={`explore-panels${paneOpen ? ' record-open' : ''}`} ref={panelsRef}>
          {/* Search panel (N2, N3) */}
          <section className="explore-panel" aria-label={t('explore.searchPanel')}>
            <h2 className="h5 mb-0">{t('explore.heading')}</h2>
            <SearchForm key={urlQuery} initialQuery={urlQuery} filters={filters} onSearch={handleSearch} />

            <div className="explore-panel-scroll mt-3">
              {/* The collapsed panel's note on how to search (N2) */}
              {!listOpen && (
                <p className="explore-help mb-0">{t('explore.help')}</p>
              )}

              {listLoading && (
                <div className="text-center py-4" role="status">
                  <Spinner animation="border" variant="success" />
                  <p className="mt-2 text-muted">{isNameSearch ? t('explore.searching') : t('explore.loadingArchive')}</p>
                </div>
              )}

              {/* Error; the full list can be loaded again */}
              {!listLoading && listError && (
                <Alert variant="danger" className={listOpen ? undefined : 'mt-3 mb-0'}>
                  {errorText(t, listError)}
                  {!isNameSearch && (
                    <Button variant="link" className="p-0 ms-2 align-baseline" onClick={() => setArchiveAttempt((n) => n + 1)}>
                      {t('common.tryAgain')}
                    </Button>
                  )}
                </Alert>
              )}

              {/* Nobody to list */}
              {!listLoading && !listError && count === 0 && (isNameSearch || filtersSet) && (
                <Alert variant="info" role="status">
                  {!isNameSearch && t('explore.noneMatchFilters')}
                  {isNameSearch && !filtersSet && t('explore.noResults', { query: urlQuery })}
                  {isNameSearch && filtersSet && t('explore.noResultsFiltered', { query: urlQuery })}
                  {filtersSet && (
                    <Button variant="link" className="p-0 ms-2 align-baseline" onClick={() => handleSearch(urlQuery, NO_FILTERS)}>
                      {t('explore.clearFilters')}
                    </Button>
                  )}
                </Alert>
              )}

              {!listLoading && count > 0 && (
                <>
                  {/* Without a name the list is there only because a filter is set */}
                  <p className="text-muted small mb-2" role="status">
                    {isNameSearch ? t('explore.resultCount', { count }) : t('explore.peopleCount', { count })}
                  </p>
                  <ul className="result-list">
                    {rows.slice(0, visibleCount).map((person) => {
                      const names = personNames(person, t);
                      const quality = isNameSearch ? matchQuality(person.score, urlQuery, t) : null;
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
                              {/* A stone with only a Hebrew name shows it as the name, right to left */}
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
                              <span>{describeLocation(person, t, true)} · {describeYears(person, t)}</span>
                              {quality && (
                                <span
                                  className={`match-badge match-${quality.tone} align-self-center`}
                                  title={t('explore.scoreTitle', { score: person.score.toFixed(2) })}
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

                  {/* Show more: the next PAGE_SIZE rows of the same list */}
                  {count > visibleCount && (
                    <div className="d-flex justify-content-between align-items-center mt-2 mb-1">
                      <span className="text-muted small">{t('explore.showing', { shown: visibleCount, total: count })}</span>
                      <Button
                        variant="outline-secondary"
                        size="sm"
                        onClick={() => setVisible({ key: listKey, count: visibleCount + PAGE_SIZE })}
                      >
                        {t('explore.showMore')}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Record pane (N8): loading, an error, or the selected record */}
          {paneOpen && (
            <section className="explore-panel explore-record" aria-label={t('explore.recordPanel')}>
              {recordLoading && (
                <div className="text-center py-5" role="status">
                  <Spinner animation="border" variant="success" />
                  <p className="mt-2 text-muted">{t('explore.loadingRecord')}</p>
                </div>
              )}
              {!recordLoading && recordError && (
                <Alert variant="danger" dismissible closeLabel={t('common.closeAlert')} onClose={() => closeRecord()}>
                  {errorText(t, recordError)}
                </Alert>
              )}
              {!recordLoading && selectedRecord && (
                <div className="explore-panel-scroll">
                  <RecordPane
                    record={selectedRecord}
                    onClose={() => closeRecord()}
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

      {/* The question before leaving unsaved changes (wireframe 4.2) */}
      <Modal show={Boolean(pendingAction)} onHide={() => setPendingAction(null)} centered>
        <Modal.Header closeButton closeLabel={t('common.close')}>
          <Modal.Title className="h5">{t('admin.unsaved.title')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2">{t('admin.unsaved.intro')}</p>
          <ul className="small bg-light border rounded p-2 ps-4 mb-2">
            {unsavedChanges.map((change) => {
              const { label, before, after } = describeChange(change, t);
              return (
                <li key={change.field}>
                  <strong>{label}:</strong> {before} → {after}
                </li>
              );
            })}
          </ul>
          <p className="small text-muted mb-0">{t('admin.unsaved.advice')}</p>
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="link"
            className="text-danger text-decoration-none me-auto"
            onClick={() => {
              setPendingAction(null);
              setUnsavedChanges([]);
              pendingAction();
            }}
          >
            {t('admin.unsaved.discard')}
          </Button>
          <Button variant="outline-secondary" size="sm" onClick={() => setPendingAction(null)}>
            {t('admin.unsaved.keepEditing')}
          </Button>
          <Button
            variant="success"
            size="sm"
            className="filters-apply"
            onClick={async () => {
              const saved = await saveActionRef.current?.save();
              setPendingAction(null);
              if (saved) pendingAction();
            }}
          >
            {t('admin.unsaved.saveAndContinue')}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* The notice after a save (wireframe 4.3) */}
      {saveNotice && (
        <div className="admin-save-toast" role="status">
          ✓ {saveNotice.added
            ? (saveSummary ? t('admin.addedWith', { summary: saveSummary }) : t('admin.added'))
            : (saveSummary ? t('admin.savedWith', { summary: saveSummary }) : t('admin.saved'))}
        </div>
      )}
    </div>
  );
}

export default ExplorePage;
