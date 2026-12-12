/**
 * The sign-in control (N9, A1), at the right of the explore page's header: a
 * "Sign in" button or, once signed in, the visitor's name and sign-out. For
 * admin accounts, it opens a menu with "View as a visitor" and "Sign out".
 * Its words, and the notices about signing in (auth.js keeps their codes),
 * come from the locale files under `signIn.`. On the narrowest phones the
 * "Sign in" button shows a person icon instead of its words, which screen
 * readers still read (index.css), so the menu's button stays on the screen.
 */

import { useEffect, useState } from 'react';
import { Alert, Dropdown } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import { dismissMessage, isSignInAvailable, signIn, signOut } from './auth.js';
import { useAuth } from './useAuth.js';

/**
 * A person's head and shoulders, the sign-in button's icon on narrow phones.
 *
 * @returns {JSX.Element} The icon, hidden from screen readers.
 */
function PersonIcon() {
  return (
    <svg className="sign-in-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="5" r="3" fill="currentColor" />
      <path d="M2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z" fill="currentColor" />
    </svg>
  );
}

/**
 * Renders the sign-in control.
 *
 * @param {object} props
 * @param {boolean} [props.adminMode] Whether admin editing mode is currently active.
 * @param {function(): void} [props.onToggleAdminMode] Switches between admin mode
 *   and visitor preview.
 * @returns {JSX.Element} The control.
 */
function SignInButton({ adminMode = false, onToggleAdminMode = null }) {
  const { t } = useTranslation();
  const { session, message } = useAuth();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    isSignInAvailable().then((answer) => { if (isCurrent) setAvailable(answer); });
    return () => { isCurrent = false; };
  }, []);

  const isAdmin = Boolean(session?.user?.is_admin);
  const displayName = session?.user?.name || session?.user?.email || '';

  return (
    <div className="sign-in">
      {session && isAdmin && (
        <Dropdown align="end">
          <Dropdown.Toggle variant="link" className="sign-in-button text-decoration-none" id="admin-user-menu">
            <span className="admin-toggle-label">{displayName}</span>
          </Dropdown.Toggle>
          <Dropdown.Menu className="admin-user-dropdown">
            <div className="px-3 py-2 border-bottom">
              <div className="d-flex align-items-center gap-2">
                <span className="fw-semibold">{displayName}</span>
                <span className="admin-pill-small">{t('signIn.adminPill')}</span>
              </div>
              <div className="small text-muted">{session.user.email}</div>
            </div>
            {onToggleAdminMode && (
              <Dropdown.Item onClick={onToggleAdminMode}>
                {adminMode ? t('signIn.viewAsVisitor') : t('signIn.returnToAdmin')}
              </Dropdown.Item>
            )}
            <Dropdown.Divider />
            <Dropdown.Item onClick={signOut}>{t('signIn.signOut')}</Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown>
      )}
      {session && !isAdmin && (
        <>
          <span className="sign-in-name" title={t('signIn.signedInAs', { email: session.user.email })}>
            {displayName}
          </span>
          <button type="button" className="sign-in-button" onClick={signOut}>{t('signIn.signOut')}</button>
        </>
      )}
      {!session && available && (
        <button type="button" className="sign-in-button" onClick={signIn} title={t('remember.signInTitle')}>
          <PersonIcon />
          <span className="sign-in-label">{t('signIn.signIn')}</span>
        </button>
      )}
      {message && (
        <Alert
          variant="warning"
          className="sign-in-message"
          dismissible
          closeLabel={t('common.closeAlert')}
          onClose={dismissMessage}
        >
          {t(`signIn.messages.${message}`)}
        </Alert>
      )}
    </div>
  );
}

export default SignInButton;
