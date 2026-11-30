/**
 * The page at /logout, where the API sends a visitor who signs out: it
 * discards the tokens and says so.
 */

import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Container } from 'react-bootstrap';
import { clearSession } from './auth.js';

/**
 * Renders the page.
 *
 * @returns {JSX.Element} The page.
 */
function LogoutPage() {
  // signOut has discarded the tokens already; a visitor who opens the address
  // directly is signed out here.
  useEffect(() => { clearSession(); }, []);

  return (
    <Container className="py-5">
      <h1 className="h3">You are signed out</h1>
      <p className="text-muted">You are still signed in to your Google account in this browser.</p>
      <Link to="/explore">Back to the cemetery explorer</Link>
    </Container>
  );
}

export default LogoutPage;
