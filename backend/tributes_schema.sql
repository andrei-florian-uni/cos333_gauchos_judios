-- The tables for pebbles, candles and yahrzeit reminders (Project Design ›
-- Application Data Structure › Interaction layer). `python backend/tributes_db.py`
-- creates them, after the sign-in tables of auth_schema.sql, which they refer to.
--
-- They refer to the archive's person table, and no archive table refers to
-- them, so the archive works without them. A person deleted by a load takes
-- their tributes, subscriptions and yahrzeit dates along (import.py stops such
-- a load unless it is given --allow-deletions). Every statement is safe to
-- run again.

-- A pebble or a candle placed on a person's record by a signed-in user.
--
-- The tribute rules are checked by the API (tributes.py), from created_at:
-- one pebble per user per person every 30 days, a rejected pebble not
-- counting, and one burning candle per user per person, a candle burning for
-- 30 days from its creation. Editing a pebble sets edited_at and leaves
-- created_at alone, so an edit does not restart the 30 days.
CREATE TABLE IF NOT EXISTS tribute (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id  uuid NOT NULL REFERENCES person (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('pebble', 'candle')),
    relation   text,                            -- a key of tributes.RELATIONS, or empty
    message    text CHECK (char_length(message) <= 500),
    status     text NOT NULL DEFAULT 'approved'
                    CHECK (status IN ('approved', 'rejected', 'removed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    edited_at  timestamptz,                     -- when its author last edited a pebble
    -- A candle carries no relation and no message.
    CONSTRAINT tribute_candle_bare CHECK (kind = 'pebble' OR (relation IS NULL AND message IS NULL))
);
CREATE INDEX IF NOT EXISTS tribute_person ON tribute (person_id, kind, created_at);
CREATE INDEX IF NOT EXISTS tribute_user ON tribute (user_id, person_id, kind, created_at);

-- A user's request for a reminder email the day before each yahrzeit of a
-- person. The token in the email's unsubscribe link identifies it, so the
-- link works without signing in.
CREATE TABLE IF NOT EXISTS subscription (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    person_id         uuid NOT NULL REFERENCES person (id) ON DELETE CASCADE,
    unsubscribe_token text NOT NULL UNIQUE,
    created_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, person_id)
);
CREATE INDEX IF NOT EXISTS subscription_person ON subscription (person_id);

-- Each person's yahrzeit in each Hebrew year, ten years ahead, worked out by
-- yahrzeit.py from the Hebrew date of death. civil_date is the civil day the
-- anniversary falls on; it begins at sunset on the evening before, when the
-- reminders (sent that morning) arrive. reminder_sent_at is set once
-- send_reminders.py has emailed every subscriber.
CREATE TABLE IF NOT EXISTS yahrzeit (
    person_id        uuid NOT NULL REFERENCES person (id) ON DELETE CASCADE,
    hebrew_year      smallint NOT NULL,
    hebrew_month     smallint NOT NULL CHECK (hebrew_month BETWEEN 1 AND 13),  -- as pyluach numbers them
    hebrew_day       smallint NOT NULL CHECK (hebrew_day BETWEEN 1 AND 30),
    civil_date       date NOT NULL,
    reminder_sent_at timestamptz,
    PRIMARY KEY (person_id, hebrew_year)
);
CREATE INDEX IF NOT EXISTS yahrzeit_civil_date ON yahrzeit (civil_date);
