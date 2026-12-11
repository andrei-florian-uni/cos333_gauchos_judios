/**
 * The "Remember" block of a person's record (N6, N7; wireframes 3.5 and 3.6):
 * candles, pebbles and the next yahrzeit, between the record's header and
 * its photos.
 *
 * Everyone sees how many candles are burning and who lit them ("lit by Ana,
 * Marcos and 22 others"), the next yahrzeit, and the pebbles, newest first,
 * like comments: four at first, then "Show all". A signed-in visitor also gets
 * the buttons:
 *
 * - "+ Pebble" opens PebbleDialog. After placing one it reads "✓ Pebble
 *   placed" and stays disabled for 30 days, saying when another can be
 *   placed. The visitor's own pebbles say "You" and can be edited or deleted;
 *   a deleted one can be placed again at once. One a moderator removed still
 *   counts towards the 30 days, so the button then reads "Pebble removed" and
 *   the note says a moderator removed it.
 * - "Light a candle" lights one with a click. While it burns (30 days) the
 *   button reads "Your candle is lit" and says until when; it cannot be put
 *   out early.
 * - "Remind me" opens ReminderDialog, for an email the day before each
 *   yahrzeit; once on, it reads "✓ Reminder on".
 *
 * In admin mode (A5) every pebble but the admin's own also has "Remove",
 * which asks once more and then takes the pebble, with its message, off the
 * record for everyone.
 *
 * A signed-out visitor sees, in place of the buttons, the note "To place a
 * pebble, light a candle, or set a yahrzeit reminder, sign in / sign up",
 * whose link starts the Google sign-in (auth.js › signIn) and comes back to
 * this record. While the API has no tribute tables the block shows nothing.
 * The pebble and the candle are drawn as small pictures (TributeIcons.jsx).
 *
 * Its words come from the locale files under `remember.`, and a failure is
 * written out by tributes.js › tributeErrorText. Notices and errors are kept
 * as keys and errors, not words, so they follow a change of language.
 */

import { useEffect, useState } from 'react';
import { Button } from 'react-bootstrap';
import { Trans, useTranslation } from 'react-i18next';
import PebbleDialog from './PebbleDialog.jsx';
import ReminderDialog from './ReminderDialog.jsx';
import { CandleIcon, PebbleIcon } from './TributeIcons.jsx';
import { signIn } from './auth.js';
import { useAuth } from './useAuth.js';
import { useLanguage } from './useLanguage.js';
import { dateLocale } from './language.js';
import {
  TributeError, deletePebble, describeLighters, describePlaced, describeYahrzeit, editPebble,
  formatDay, getTributes, lightCandle, placePebble, relationLabel, removePebbleAsAdmin,
  startReminders, stopReminders, tributeErrorText,
} from './tributes.js';

/** How many pebbles the feed shows before "Show all". */
const FEED_SIZE = 4;

/** How long a notice ("You lit a candle …") stays, in milliseconds. */
const NOTICE_TIME = 4000;

/**
 * One pebble of the feed. The visitor's own pebble says "You" and has Edit
 * and Delete; in admin mode anyone else's has Remove. Delete and Remove ask
 * once more before acting.
 *
 * @param {object} props
 * @param {object} props.pebble The pebble: id, name, relation, message, created_at, edited_at, mine.
 * @param {function(object): void} props.onEdit Opens the dialog to edit it.
 * @param {function(object): Promise<void>} props.onDelete Deletes it (its author only).
 * @param {?function(object): Promise<void>} props.onRemove Removes it as an
 *   admin, or null outside admin mode.
 * @returns {JSX.Element} The pebble, as a list item.
 */
function PebbleItem({ pebble, onEdit, onDelete, onRemove }) {
  const { t } = useTranslation();
  const language = useLanguage();
  // The action waiting for its second click: 'delete', 'remove' or null.
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);
  const relation = relationLabel(pebble.relation, t, language);
  // An admin's own pebble already has Delete, so Remove is for everyone else's.
  const canRemove = Boolean(onRemove) && !pebble.mine;

  /** Deletes or removes the pebble once confirmed; the feed then reloads without it. */
  const handleConfirm = async () => {
    setBusy(true);
    try {
      await (confirming === 'remove' ? onRemove(pebble) : onDelete(pebble));
    } catch {
      setBusy(false);
      setConfirming(null);
    }
  };

  return (
    <li className={`pebble-item${pebble.mine ? ' is-mine' : ''}`}>
      <div className="d-flex justify-content-between gap-2">
        <span>
          <PebbleIcon size={16} />{' '}
          {/* "You placed" and "Ana placed" differ in Spanish ("dejaste", "dejó") */}
          {pebble.mine ? (
            <Trans i18nKey="remember.pebbleByMe" t={t} components={{ strong: <strong /> }} />
          ) : (
            <Trans
              i18nKey="remember.pebbleBy"
              t={t}
              values={{ name: pebble.name || t('remember.aVisitor') }}
              components={{ strong: <strong /> }}
            />
          )}
          {relation && ` · ${relation}`}
        </span>
        <span
          className="small text-muted text-nowrap"
          title={new Date(pebble.created_at).toLocaleString(dateLocale(language))}
        >
          {describePlaced(pebble.created_at, t, language)}
        </span>
      </div>
      {/* The message may be in any language; dir="auto" sets Hebrew right to left */}
      {pebble.message && <p className="pebble-message mb-0" dir="auto">{pebble.message}</p>}
      {(pebble.edited_at || pebble.mine || canRemove) && (
        <div className="small text-muted d-flex flex-wrap align-items-center gap-2 mt-1">
          {pebble.edited_at && <span>{t('remember.edited')}</span>}
          {pebble.mine && !confirming && (
            <>
              <Button variant="link" size="sm" className="pebble-action" onClick={() => onEdit(pebble)}>
                {t('remember.edit')}
              </Button>
              <Button variant="link" size="sm" className="pebble-action" onClick={() => setConfirming('delete')}>
                {t('remember.delete')}
              </Button>
            </>
          )}
          {canRemove && !confirming && (
            <Button variant="link" size="sm" className="pebble-action text-danger" onClick={() => setConfirming('remove')}>
              {t('remember.remove')}
            </Button>
          )}
          {confirming && (
            <>
              <span>{confirming === 'remove' ? t('remember.confirmRemove') : t('remember.confirmDelete')}</span>
              <Button variant="link" size="sm" className="pebble-action text-danger" onClick={handleConfirm} disabled={busy}>
                {confirming === 'remove' ? t('remember.remove') : t('remember.delete')}
              </Button>
              <Button variant="link" size="sm" className="pebble-action" onClick={() => setConfirming(null)} disabled={busy}>
                {t('remember.keepIt')}
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Writes the pebble button's label.
 *
 * @param {boolean} limited Whether the 30-day limit stops a new pebble.
 * @param {boolean} removed Whether a moderator removed the pebble that stops it.
 * @param {Function} t i18next's translate function.
 * @returns {string} "+ Pebble", "✓ Pebble placed" or "Pebble removed".
 */
function pebbleButtonLabel(limited, removed, t) {
  if (!limited) return `+ ${t('remember.pebble')}`;
  if (removed) return t('remember.pebbleRemoved');
  return `✓ ${t('remember.pebblePlaced')}`;
}

/**
 * Renders the block for one person.
 *
 * @param {object} props
 * @param {string} props.personId The person's id.
 * @param {{primary: string, secondary: ?string}} props.names The person's names (labels.js › personNames).
 * @param {boolean} [props.adminMode] Whether an admin is moderating, which adds Remove to pebbles (A5).
 * @returns {?JSX.Element} The block, or nothing while the API offers no tributes.
 */
function RememberBlock({ personId, names, adminMode = false }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { session } = useAuth();
  const viewer = session?.user ?? null;

  // The last answer, for whom it was asked and as whom. A change of person or
  // of visitor, or `reloads` after an action, asks again; the old answer
  // stays on screen meanwhile, so the dialogs stay open.
  const [reloads, setReloads] = useState(0);
  const requestKey = `${personId}|${viewer?.email ?? ''}|${reloads}`;
  const [answer, setAnswer] = useState({ key: '', personId: null, data: null, error: null });
  const current = answer.personId === personId ? answer : null;

  const [pebbleDialog, setPebbleDialog] = useState(null);    // { pebble, opened } or null
  const [reminderDialog, setReminderDialog] = useState(null); // { opened } or null
  const [showAll, setShowAll] = useState(false);
  // A notice, as { key, values } of the locale files, and the error of the
  // last action; each written out in the language of the moment.
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    getTributes(personId, controller.signal)
      .then((data) => setAnswer({ key: requestKey, personId, data, error: null }))
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setAnswer({ key: requestKey, personId, data: null, error: err });
        }
      });
    return () => controller.abort();
  }, [personId, requestKey]);

  // A notice goes away by itself after a few seconds.
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_TIME);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const reload = () => setReloads((count) => count + 1);

  // Ask again whenever the visitor comes back to the tab, so a change made
  // elsewhere meanwhile (a moderator removing their pebble, a candle lit in
  // another tab) shows without reloading the page.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setReloads((count) => count + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  if (!current) {
    return <section className="remember-block remember-loading" aria-label={t('remember.label')} aria-busy="true" />;
  }
  if (current.error) {
    return (
      <section className="remember-block small text-muted" aria-label={t('remember.label')}>
        {tributeErrorText(current.error, t, language)}
        <Button variant="link" size="sm" className="p-0 ms-2 align-baseline" onClick={reload}>
          {t('common.tryAgain')}
        </Button>
      </section>
    );
  }
  const { data } = current;
  if (!data) return null;                     // the API has no tribute tables

  const me = viewer ? data.me : null;
  const candleCount = data.candles.count;
  const candleLit = Boolean(me?.candle_burns_until);
  const lighters = describeLighters(data.candles.names, candleCount, candleLit, t);
  const pebbleLimited = Boolean(me?.next_pebble_at);
  const pebbleRemoved = pebbleLimited && Boolean(me?.pebble_removed);
  const pebbles = showAll ? data.pebbles : data.pebbles.slice(0, FEED_SIZE);
  const yahrzeit = data.yahrzeit ? describeYahrzeit(data.yahrzeit, t, language) : null;

  /**
   * Places or edits a pebble, from the dialog. A refusal is passed back to
   * the dialog, which shows it and stays open; the 30-day limit (409), which
   * a pebble placed meanwhile in another tab can hit, also reloads the block.
   *
   * @param {{relation: string, message: string}} pebble What the dialog holds.
   */
  const savePebble = async (pebble) => {
    const editing = pebbleDialog?.pebble;
    try {
      if (editing) await editPebble(editing.id, pebble);
      else await placePebble(personId, pebble);
    } catch (err) {
      if (err instanceof TributeError && err.status === 409) reload();
      throw err;
    }
    setPebbleDialog(null);
    setNotice({ key: editing ? 'remember.notices.changed' : 'remember.notices.placed' });
    reload();
  };

  /** Deletes one's own pebble, then reloads the feed. */
  const removePebble = async (pebble) => {
    try {
      await deletePebble(pebble.id);
      setNotice({ key: 'remember.notices.deleted' });
      reload();
    } catch (err) {
      setError(err);
      throw err;
    }
  };

  /** Takes someone's pebble off the record as an admin, then reloads the feed. */
  const removeAsAdmin = async (pebble) => {
    setError(null);
    try {
      await removePebbleAsAdmin(pebble.id);
      setNotice({ key: 'remember.notices.removed' });
      reload();
    } catch (err) {
      // 404: it was already removed (by another admin, or its author deleted it).
      if (err instanceof TributeError && err.status === 404) reload();
      else setError(err);
      throw err;
    }
  };

  /** Lights a candle with one click. */
  const handleLight = async () => {
    setError(null);
    try {
      await lightCandle(personId);
      setNotice({ key: 'remember.notices.lit', values: { name: names.primary } });
    } catch (err) {
      // 409: one was lit meanwhile (another tab); the reload shows it.
      if (!(err instanceof TributeError && err.status === 409)) setError(err);
    }
    reload();
  };

  return (
    <section className="remember-block" aria-label={t('remember.label')}>
      {/* The buttons (signed in) or the note that asks to sign in */}
      {me && (
        <>
          <div className="remember-actions">
            <Button
              className={`remember-with-icon ${pebbleLimited ? 'remember-placed' : 'remember-primary'}`}
              disabled={pebbleLimited}
              onClick={() => setPebbleDialog({ pebble: null, opened: Date.now() })}
            >
              <PebbleIcon /> {pebbleButtonLabel(pebbleLimited, pebbleRemoved, t)}
            </Button>
            {candleLit ? (
              <span className="remember-candle is-lit" role="status">
                <CandleIcon lit /> <strong>{t('remember.candleIsLit')}</strong>
                <span className="remember-count"> · {t('remember.burning', { count: candleCount })}</span>
              </span>
            ) : (
              <Button variant="light" className="remember-candle" onClick={handleLight}>
                <CandleIcon lit={false} /> {t('remember.lightCandle')}
                {candleCount > 0 && <span className="remember-count"> · {t('remember.burning', { count: candleCount })}</span>}
              </Button>
            )}
          </div>
          {(pebbleLimited || candleLit) && (
            <p className="remember-note">
              {pebbleLimited && `${t(pebbleRemoved ? 'remember.pebbleRemovedNote' : 'remember.nextPebble',
                { date: formatDay(new Date(me.next_pebble_at), language) })} `}
              {candleLit && t('remember.candleUntil', { date: formatDay(new Date(me.candle_burns_until), language) })}
            </p>
          )}
        </>
      )}
      {!me && data.sign_in && (
        <p className="remember-signin">
          <Trans
            i18nKey="remember.signInNote"
            t={t}
            components={{
              link: (
                <button
                  type="button"
                  className="remember-signin-link"
                  onClick={signIn}
                  title={t('remember.signInTitle')}
                />
              ),
            }}
          />
        </p>
      )}

      {/* Who lit the candles burning (for a signed-out visitor, how many too) */}
      {candleCount > 0 && (
        <p className="remember-lighters">
          {me
            ? t('remember.litBy', { count: candleCount, lighters })
            : <><CandleIcon size={16} /> {t('remember.burningLitBy', { count: candleCount, lighters })}</>}
        </p>
      )}

      {/* The next yahrzeit, with the reminder button for a signed-in visitor */}
      {yahrzeit && (
        <div className="remember-yahrzeit">
          <div>
            <div>
              <Trans
                i18nKey="remember.nextYahrzeit"
                t={t}
                values={{ day: yahrzeit.day }}
                components={{ strong: <strong /> }}
              />
            </div>
            <div className="small">{t('remember.beginsAtSunset', { hebrew: yahrzeit.hebrew })}</div>
          </div>
          {me && (
            <Button
              variant="outline-success"
              size="sm"
              className={`remember-reminder${me.subscribed ? ' is-on' : ''}`}
              onClick={() => setReminderDialog({ opened: Date.now() })}
            >
              {me.subscribed ? `✓ ${t('remember.reminderOn')}` : t('remember.remindMe')}
            </Button>
          )}
        </div>
      )}
      {!yahrzeit && me && (
        <p className="remember-note">{t('remember.noYahrzeit')}</p>
      )}

      {(notice || error) && (
        <p className={`remember-notice${error ? ' is-error' : ''}`} role="status">
          {error ? tributeErrorText(error, t, language) : t(notice.key, notice.values)}
        </p>
      )}

      {/* The pebbles, newest first */}
      <div className="remember-feed">
        <div className="d-flex justify-content-between align-items-baseline">
          <h4 className="h6 fw-semibold mb-0 d-flex align-items-center gap-2"><PebbleIcon size={18} /> {t('remember.pebbles')}</h4>
          <span className="small text-muted">{data.pebbles.length}</span>
        </div>
        {data.pebbles.length === 0 && <p className="small text-muted mb-0 mt-1">{t('remember.noPebbles')}</p>}
        {pebbles.length > 0 && (
          <ul className="pebble-list">
            {pebbles.map((pebble) => (
              <PebbleItem
                key={pebble.id}
                pebble={pebble}
                onEdit={(chosen) => setPebbleDialog({ pebble: chosen, opened: Date.now() })}
                onDelete={removePebble}
                onRemove={adminMode ? removeAsAdmin : null}
              />
            ))}
          </ul>
        )}
        {data.pebbles.length > FEED_SIZE && (
          <Button variant="link" size="sm" className="remember-show-all" onClick={() => setShowAll((all) => !all)}>
            {showAll ? t('remember.showFewer') : t('remember.showAll', { count: data.pebbles.length })}
          </Button>
        )}
      </div>

      {pebbleDialog && me && (
        <PebbleDialog
          key={pebbleDialog.opened}
          show
          pebble={pebbleDialog.pebble}
          authorName={me.name}
          names={names}
          onSave={savePebble}
          onClose={() => setPebbleDialog(null)}
        />
      )}
      {reminderDialog && me && data.yahrzeit && (
        <ReminderDialog
          key={reminderDialog.opened}
          show
          subscribed={me.subscribed}
          email={me.email}
          yahrzeit={data.yahrzeit}
          names={names}
          onStart={async () => { await startReminders(personId); reload(); }}
          onStop={async () => {
            await stopReminders(personId);
            setNotice({ key: 'remember.notices.remindersOff' });
            reload();
          }}
          onClose={() => setReminderDialog(null)}
        />
      )}
    </section>
  );
}

export default RememberBlock;
