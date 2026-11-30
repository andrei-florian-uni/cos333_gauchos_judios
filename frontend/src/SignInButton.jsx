/**
 * The sign-in control (N9), at the right of the explore page's header: a
 * "Sign in" button or, once signed in, the visitor's first name and a
 * "Sign out" button. A notice about signing in shows under the header.
 *
 * The button is left out while the API has no sign-in settings. The control
 * holds everything it needs, so it can be put in any header as it is.
 */

import { useEffect, useState } from 'react';
import { Alert } from 'react-bootstrap';
import { dismissMessage, isSignInAvailable, signIn, signOut } from './auth.js';
import { useAuth } from './useAuth.js';

/**
 * Renders the sign-in control.
 *
 * @returns {JSX.Element} The control, empty while there is nothing to show.
 */
function SignInButton() {
  const { session, message } = useAuth();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    isSignInAvailable().then((answer) => { if (isCurrent) setAvailable(answer); });
    return () => { isCurrent = false; };
  }, []);

  return (
    <div className="sign-in">
      {session && (
        <>
          <span className="sign-in-name" title={`Signed in as ${session.user.email}`}>
            {session.user.name || session.user.email}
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
