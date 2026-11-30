-- The tables Google sign-in uses. `python backend/auth_db.py` creates them.
--
-- They sit beside the archive's tables (schema.sql) and no archive table
-- refers to them, so loading the archive never touches them. Every statement
-- is safe to run again.

-- One signed-in visitor, identified by the id Google gives the account, which
-- stays the same when its email address changes.
CREATE TABLE IF NOT EXISTS app_user (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    google_sub   text NOT NULL UNIQUE,
    email        text NOT NULL,
    display_name text NOT NULL,                 -- the Google given name
    is_admin     boolean NOT NULL DEFAULT false
);

-- A single-use code, which the browser exchanges for tokens right after
-- signing in (see auth.py). It is deleted when used and expires unused.
CREATE TABLE IF NOT EXISTS login_nonce (
    nonce      text PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
