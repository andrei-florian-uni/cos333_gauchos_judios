/**
 * The sign-in control (N9, A1), at the right of the explore page's header: a
 * "Sign in" button or, once signed in, the visitor's name and sign-out. For
 * admin accounts, it opens a menu with "View as a visitor" and "Sign out".
 */

import { useEffect, useState } from 'react';
import { Alert, Dropdown } from 'react-bootstrap';
import { dismissMessage, isSignInAvailable, signIn, signOut } from './auth.js';
import { useAuth } from './useAuth.js';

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
                <span className="admin-pill-small">ADMIN</span>
              </div>
              <div className="small text-muted">{session.user.email}</div>
            </div>
            {onToggleAdminMode && (
              <Dropdown.Item onClick={onToggleAdminMode}>
                {adminMode ? 'View as a visitor' : 'Return to admin mode'}
              </Dropdown.Item>
            )}
            <Dropdown.Divider />
            <Dropdown.Item onClick={signOut}>Sign out</Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown>
      )}
      {session && !isAdmin && (
        <>
          <span className="sign-in-name" title={`Signed in as ${session.user.email}`}>
            {displayName}
          </span>
          <button type="button" className="sign-in-button" onClick={signOut}>Sign out</button>
        </>
      )}
      {!session && available && (
        <button type="button" className="sign-in-button" onClick={signIn} title="Sign in with Google">
          Sign in
        </button>
      )}
      {message && (
        <Alert variant="warning" className="sign-in-message" dismissible onClose={dismissMessage}>
          {message}
        </Alert>
      )}
    </div>
  );
}

export default SignInButton;
