/**
 * A React hook that gives a component the sign-in state and renders it again
 * whenever that changes.
 */

import { useSyncExternalStore } from 'react';
import { getAuthState, subscribeToAuth } from './auth.js';

/**
 * Reads the sign-in state.
 *
 * @returns {{session: ?object, message: string}} The state (see auth.js).
 */
export function useAuth() {
  return useSyncExternalStore(subscribeToAuth, getAuthState);
}
