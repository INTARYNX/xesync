-- ============================================================================
-- XEsync Rowing PostgreSQL schema
--
-- Idempotent: safe to re-run. Creates schema objects only if missing,
-- replaces functions in place.
--
-- Prerequisites:
--   - database `xesync` exists
--   - schema `xesync` owned by role `xesync`
--   - role `web_anon` (NOLOGIN) used as PostgREST's db-anon-role
--
-- Run:
--   sudo -u postgres psql -d xesync -f xesync_schema.sql
-- ============================================================================

SET search_path TO xesync, public;

CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ============================================================================
-- TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS xesync.users (
    user_id          BIGSERIAL PRIMARY KEY,
    user_name        VARCHAR(100) NOT NULL UNIQUE,
    password_hash    VARCHAR(100) NOT NULL,
    user_token       VARCHAR(64),
    token_expiry     TIMESTAMPTZ,
    last_connection  TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    email            VARCHAR(255),
    email_verified   BOOLEAN NOT NULL DEFAULT FALSE,
    is_active        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_users_token
    ON xesync.users (user_token) WHERE user_token IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
    ON xesync.users (lower(email)) WHERE email IS NOT NULL;


CREATE TABLE IF NOT EXISTS xesync.workouts (
    workout_id      VARCHAR(50) PRIMARY KEY,
    user_id         BIGINT      NOT NULL REFERENCES xesync.users(user_id) ON DELETE CASCADE,
    workout_date    TIMESTAMPTZ NOT NULL DEFAULT now(),
    data_version    SMALLINT    NOT NULL DEFAULT 1,
    duration_sec    INTEGER     NOT NULL CHECK (duration_sec >= 0),
    distance_m      INTEGER     NOT NULL CHECK (distance_m   >= 0),
    total_strokes   INTEGER     NOT NULL,
    calories        INTEGER,
    avg_spm         NUMERIC(5,1),
    avg_pace_sec    INTEGER,
    avg_watts       INTEGER,
    avg_hr          INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The game layer's score for the run (docs/GAMIFICATION.md). The full
-- run summary is archived verbatim in workout_data; this column is the
-- one number the app needs to sort or display, kept next to the other
-- headline figures so the list query stays a single scan.
ALTER TABLE xesync.workouts
    ADD COLUMN IF NOT EXISTS run_score INTEGER;

-- Whether the course of that day was met (the chain par and the pushes
-- the day asked for). The par of the day was abandoned: nothing writes
-- this column any more, and it keeps only the rows of the sessions that
-- were played while it still existed. The column and the RPC that reads
-- it stay, because the old versions of the app still ask for them.
ALTER TABLE xesync.workouts
    ADD COLUMN IF NOT EXISTS daily_par_reached BOOLEAN;

-- Whether a koi was landed during that run - the creature the chain
-- calls, and the one thing the game ever lands (docs/GAMIFICATION.md).
-- NULL when the session predates the koi, or when no koi was landed:
-- a koi that surfaced and was not landed leaves no trace.
ALTER TABLE xesync.workouts
    ADD COLUMN IF NOT EXISTS koi_landed BOOLEAN;

-- How many koi were landed during that run. The koi is a pacer now, and
-- they come one after the other, each faster than the last: a session lands
-- one, or ten. NULL when none was landed or the session predates the koi,
-- like koi_landed - which stays, because it is what older apps read.
-- A session saved before the count existed landed at most one (that was the
-- rule then), so a koi_landed row without a count is one koi.
ALTER TABLE xesync.workouts
    ADD COLUMN IF NOT EXISTS koi_count INTEGER;

UPDATE xesync.workouts
   SET koi_count = 1
 WHERE koi_landed IS TRUE AND koi_count IS NULL;

CREATE INDEX IF NOT EXISTS idx_workouts_user ON xesync.workouts (user_id);
CREATE INDEX IF NOT EXISTS idx_workouts_date ON xesync.workouts (workout_date);


CREATE TABLE IF NOT EXISTS xesync.workout_strokes (
    stroke_id       BIGSERIAL PRIMARY KEY,
    workout_id      VARCHAR(50) NOT NULL REFERENCES xesync.workouts(workout_id) ON DELETE CASCADE,
    stroke_number   INTEGER     NOT NULL,
    time_sec        NUMERIC(10,1) NOT NULL,
    distance_m      INTEGER     NOT NULL,
    spm             NUMERIC(5,1) NOT NULL,
    watts           INTEGER     NOT NULL,
    heartrate       INTEGER,
    pace_sec        INTEGER     NOT NULL,
    UNIQUE (workout_id, stroke_number)
);

CREATE INDEX IF NOT EXISTS idx_strokes_workout ON xesync.workout_strokes (workout_id);


-- Verbatim archive of every accepted save_workout() payload, kept so a
-- parsing change can be replayed against real submissions.
--
-- user_id/workout_id are populated only for rows written after the
-- authentication fix; pre-existing rows were inserted before the caller was
-- identified at all and are left NULL rather than guessed at. That is also
-- why user_id is nullable - the column cannot be NOT NULL without
-- destroying that history.
CREATE TABLE IF NOT EXISTS xesync.workout_data (
    id          BIGSERIAL PRIMARY KEY,
    data        JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE xesync.workout_data
    ADD COLUMN IF NOT EXISTS user_id BIGINT
    REFERENCES xesync.users(user_id) ON DELETE CASCADE;

ALTER TABLE xesync.workout_data
    ADD COLUMN IF NOT EXISTS workout_id VARCHAR(50);

CREATE INDEX IF NOT EXISTS idx_workout_data_user ON xesync.workout_data (user_id);


-- Debug capture of raw FTMS frames. Written only by log_rawdata(), which
-- requires a valid session token - see the note on that function.
CREATE TABLE IF NOT EXISTS xesync.ftms_rawdata (
    id           BIGSERIAL PRIMARY KEY,
    insert_date  TIMESTAMPTZ NOT NULL,
    raw_data     TEXT        NOT NULL
);

ALTER TABLE xesync.ftms_rawdata
    ADD COLUMN IF NOT EXISTS user_id BIGINT
    REFERENCES xesync.users(user_id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_ftms_rawdata_user ON xesync.ftms_rawdata (user_id);


-- Capture of a whole session, for replaying it (see capture.js). Written
-- only by log_capture(), which requires a valid session token.
--
-- One row per chunk: a capture is a stay at the rower, uploaded in pieces
-- of ~200 records, and (user_id, capture_id, part) is what makes a retried
-- chunk the same chunk instead of a duplicate. payload is the chunk as the
-- client built it: { v, capture, seq, t0, frames, events, meta? }.
CREATE TABLE IF NOT EXISTS xesync.capture_chunks (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT       NOT NULL REFERENCES xesync.users(user_id) ON DELETE CASCADE,
    capture_id   VARCHAR(64)  NOT NULL,
    part         INTEGER      NOT NULL CHECK (part >= 0),
    payload      JSONB        NOT NULL,
    received_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (user_id, capture_id, part)
);


CREATE TABLE IF NOT EXISTS xesync.email_queue (
    id          BIGSERIAL PRIMARY KEY,
    to_addr     VARCHAR(255) NOT NULL,
    subject     TEXT         NOT NULL,
    body        TEXT         NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    sent_at     TIMESTAMPTZ,
    last_error  TEXT,
    attempts    INTEGER      NOT NULL DEFAULT 0,
    claimed_at  TIMESTAMPTZ
);

-- Re-running this script against a database that already has the table
-- (CREATE TABLE IF NOT EXISTS above is then a no-op) still needs this column.
ALTER TABLE xesync.email_queue ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_email_queue_pending
    ON xesync.email_queue (created_at) WHERE sent_at IS NULL;


CREATE TABLE IF NOT EXISTS xesync.pending_verifications (
    token       VARCHAR(64) PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES xesync.users(user_id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_user ON xesync.pending_verifications (user_id);

-- ============================================================================
-- ACCOUNT MANAGEMENT
--   - request_password_reset(email)            → public, queues email
--   - reset_password_with_token(token, pwd)    → public, consumes token
--   - change_password(token, old_pwd, new_pwd) → logged-in
--   - delete_account(token, password)          → logged-in
--   - delete_workout(token, workout)           → logged-in
-- ============================================================================

-- Re-use pending_verifications table style but separate for clarity
CREATE TABLE IF NOT EXISTS xesync.pending_resets (
    token       VARCHAR(64) PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES xesync.users(user_id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_resets_user ON xesync.pending_resets (user_id);

-- ============================================================================
-- HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.random_hex(p_length INTEGER)
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT substr(encode(gen_random_bytes(ceil(p_length / 2.0)::int), 'hex'), 1, p_length);
$$;


CREATE OR REPLACE FUNCTION xesync.token_validity_days()
RETURNS INTEGER
LANGUAGE sql IMMUTABLE
AS $$
    SELECT 30;
$$;


CREATE OR REPLACE FUNCTION xesync.user_id_from_token(p_token TEXT)
RETURNS BIGINT
LANGUAGE sql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
    SELECT user_id FROM xesync.users
     WHERE user_token   = p_token
       AND token_expiry > now()
    LIMIT 1;
$$;


-- ============================================================================
-- CONFIG
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.verify_url_base() RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT 'https://xesync.intarynx.com/verify.html';
$$;


-- Where the rower goes when the confirmation mail never showed up.
CREATE OR REPLACE FUNCTION xesync.resend_url_base() RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT 'https://xesync.intarynx.com/resend.html';
$$;

CREATE OR REPLACE FUNCTION xesync.verify_ttl_hours() RETURNS INTEGER
LANGUAGE sql IMMUTABLE AS $$
    SELECT 24;
$$;

CREATE OR REPLACE FUNCTION xesync.email_from() RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT 'XEsync Rowing <noreply@intarynx.com>';
$$;

-- Upload limits. The client samples at most once a second and caps itself at
-- 15000 samples; these sit above that so a legitimate long session is never
-- rejected, while a crafted payload can't be used to write unbounded rows.
CREATE OR REPLACE FUNCTION xesync.max_workout_samples() RETURNS INTEGER
LANGUAGE sql IMMUTABLE AS $$
    SELECT 20000;
$$;

-- ~2MB of JSON. A 15000-sample payload is well under 1MB.
CREATE OR REPLACE FUNCTION xesync.max_workout_bytes() RETURNS INTEGER
LANGUAGE sql IMMUTABLE AS $$
    SELECT 2097152;
$$;

CREATE OR REPLACE FUNCTION xesync.build_verification_email(p_username TEXT, p_token TEXT)
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT
        'Hi ' || p_username || ',' || chr(10) || chr(10) ||
        'Welcome to XEsync Rowing. Confirm your email by visiting:' || chr(10) || chr(10) ||
        xesync.verify_url_base() || '?token=' || p_token || chr(10) || chr(10) ||
        'This link expires in ' || xesync.verify_ttl_hours() || ' hours.' || chr(10) || chr(10) ||
        'No email? Look in your spam folder, or ask for a new link here:' || chr(10) || chr(10) ||
        xesync.resend_url_base() || chr(10) || chr(10) ||
        'If you didn''t create this account, ignore this email.' || chr(10) || chr(10) ||
        '— XEsync Rowing';
$$;


-- ============================================================================
-- AUTH
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.login(username TEXT, password TEXT)
RETURNS TABLE (status TEXT, token TEXT, username_out TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_hash    TEXT;
    v_active  BOOLEAN;
    v_token   TEXT;
BEGIN
    IF username IS NULL OR password IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, NULL::TEXT, 'Missing username or password'::TEXT;
        RETURN;
    END IF;

    SELECT u.user_id, u.password_hash, u.is_active
      INTO v_user_id, v_hash, v_active
      FROM xesync.users u
     WHERE lower(u.user_name) = lower(username);

    IF v_user_id IS NULL OR v_hash IS NULL OR crypt(password, v_hash) <> v_hash THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, NULL::TEXT, 'Invalid username or password'::TEXT;
        RETURN;
    END IF;

    IF NOT v_active THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, NULL::TEXT, 'Please verify your email first'::TEXT;
        RETURN;
    END IF;

    v_token := xesync.random_hex(64);

    UPDATE xesync.users
       SET user_token      = v_token,
           token_expiry    = now() + (xesync.token_validity_days() || ' days')::interval,
           last_connection = now()
     WHERE user_id = v_user_id;

    RETURN QUERY SELECT 'success'::TEXT, v_token, username, NULL::TEXT;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.validate_token(token TEXT)
RETURNS TABLE (status TEXT, username TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_username TEXT;
BEGIN
    IF token IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, 'Missing token'::TEXT;
        RETURN;
    END IF;

    SELECT u.user_name INTO v_username
      FROM xesync.users u
     WHERE u.user_token   = validate_token.token
       AND u.token_expiry > now();

    IF v_username IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    UPDATE xesync.users
       SET token_expiry    = now() + (xesync.token_validity_days() || ' days')::interval,
           last_connection = now()
     WHERE user_token = validate_token.token;

    RETURN QUERY SELECT 'success'::TEXT, v_username, NULL::TEXT;
END;
$$;


-- ============================================================================
-- REGISTRATION + EMAIL VERIFICATION
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.register(username TEXT, email TEXT, password TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id        BIGINT;
    v_token          TEXT;
    v_clean_email    TEXT;
    v_clean_username TEXT;
BEGIN
    IF username IS NULL OR email IS NULL OR password IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing fields'::TEXT;
        RETURN;
    END IF;

    v_clean_username := trim(username);
    v_clean_email    := lower(trim(email));

    IF length(v_clean_username) < 3 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Username must be at least 3 characters'::TEXT;
        RETURN;
    END IF;
    IF v_clean_username ~ '\s' THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Username cannot contain spaces'::TEXT;
        RETURN;
    END IF;
    IF length(password) < 8 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Password must be at least 8 characters'::TEXT;
        RETURN;
    END IF;
    IF v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid email address'::TEXT;
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM xesync.users u WHERE lower(u.user_name) = lower(v_clean_username)) THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Username already taken'::TEXT;
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM xesync.users u WHERE lower(u.email) = v_clean_email) THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Email already registered'::TEXT;
        RETURN;
    END IF;

    INSERT INTO xesync.users (user_name, email, password_hash, email_verified, is_active)
    VALUES (
        v_clean_username,
        v_clean_email,
        crypt(password, gen_salt('bf', 10)),
        FALSE,
        FALSE
    )
    RETURNING user_id INTO v_user_id;

    v_token := xesync.random_hex(64);
    INSERT INTO xesync.pending_verifications (token, user_id, expires_at)
    VALUES (v_token, v_user_id, now() + (xesync.verify_ttl_hours() || ' hours')::interval);

    INSERT INTO xesync.email_queue (to_addr, subject, body)
    VALUES (
        v_clean_email,
        'Confirm your XEsync Rowing account',
        xesync.build_verification_email(v_clean_username, v_token)
    );

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
EXCEPTION
    -- The EXISTS checks above are advisory only - two concurrent
    -- registrations for the same name/email both pass them and race to the
    -- INSERT. The unique constraint on user_name and the unique lower(email)
    -- index are what actually guarantee uniqueness; this turns the loser of
    -- that race into the same clean message the pre-check would have given,
    -- instead of a raw constraint-violation string.
    WHEN unique_violation THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Username or email already registered'::TEXT;
    WHEN OTHERS THEN
        -- SQLERRM used to be returned to the caller here, exposing internal
        -- column, constraint and statement detail to an unauthenticated
        -- endpoint. It belongs in the server log only.
        RAISE WARNING 'register failed for %: %', v_clean_username, SQLERRM;
        RETURN QUERY SELECT 'error'::TEXT, 'Registration failed'::TEXT;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.verify_email(token TEXT)
RETURNS TABLE (status TEXT, username TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id  BIGINT;
    v_expires  TIMESTAMPTZ;
    v_username TEXT;
BEGIN
    IF token IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, 'Missing token'::TEXT;
        RETURN;
    END IF;

    SELECT pv.user_id, pv.expires_at
      INTO v_user_id, v_expires
      FROM xesync.pending_verifications pv
     WHERE pv.token = verify_email.token;

    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, 'Invalid or already-used token'::TEXT;
        RETURN;
    END IF;

    IF v_expires < now() THEN
        DELETE FROM xesync.pending_verifications pv WHERE pv.token = verify_email.token;
        RETURN QUERY SELECT 'error'::TEXT, NULL::TEXT, 'Token expired — request a new one'::TEXT;
        RETURN;
    END IF;

    UPDATE xesync.users
       SET email_verified = TRUE,
           is_active      = TRUE
     WHERE user_id = v_user_id
     RETURNING user_name INTO v_username;

    DELETE FROM xesync.pending_verifications pv WHERE pv.token = verify_email.token;

    RETURN QUERY SELECT 'success'::TEXT, v_username, NULL::TEXT;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.resend_verification(email TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id  BIGINT;
    v_username TEXT;
    v_email    TEXT;
    v_token    TEXT;
BEGIN
    IF email IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing email'::TEXT;
        RETURN;
    END IF;

    v_email := lower(trim(email));

    SELECT u.user_id, u.user_name INTO v_user_id, v_username
      FROM xesync.users u
     WHERE lower(u.email) = v_email
       AND u.email_verified = FALSE;

    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    DELETE FROM xesync.pending_verifications WHERE user_id = v_user_id;

    v_token := xesync.random_hex(64);
    INSERT INTO xesync.pending_verifications (token, user_id, expires_at)
    VALUES (v_token, v_user_id, now() + (xesync.verify_ttl_hours() || ' hours')::interval);

    INSERT INTO xesync.email_queue (to_addr, subject, body)
    VALUES (
        v_email,
        'Confirm your XEsync Rowing account',
        xesync.build_verification_email(v_username, v_token)
    );

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'resend_verification failed: %', SQLERRM;
        RETURN QUERY SELECT 'error'::TEXT, 'Resend failed'::TEXT;
END;
$$;


-- ============================================================================
-- USER MANAGEMENT (admin only, not exposed to web_anon)
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.create_user(p_username TEXT, p_password TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
    v_id BIGINT;
BEGIN
    IF p_username IS NULL OR p_password IS NULL THEN
        RAISE EXCEPTION 'Username and password are required';
    END IF;
    IF length(p_password) < 8 THEN
        RAISE EXCEPTION 'Password must be at least 8 characters';
    END IF;

    INSERT INTO xesync.users (user_name, password_hash, is_active)
    VALUES (trim(p_username), crypt(p_password, gen_salt('bf', 10)), TRUE)
    RETURNING user_id INTO v_id;

    RETURN v_id;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.reset_password(p_username TEXT, p_password TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_username IS NULL OR p_password IS NULL THEN
        RAISE EXCEPTION 'Username and password are required';
    END IF;
    IF length(p_password) < 8 THEN
        RAISE EXCEPTION 'Password must be at least 8 characters';
    END IF;

    UPDATE xesync.users
       SET password_hash = crypt(p_password, gen_salt('bf', 10)),
           user_token    = NULL,
           token_expiry  = NULL
     WHERE lower(user_name) = lower(p_username);

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User not found: %', p_username;
    END IF;
END;
$$;


-- ============================================================================
-- SAVE WORKOUT
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.save_workout(token TEXT, workout TEXT, data JSONB)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_summary JSONB;
    v_sample  JSONB;
    v_idx     INTEGER := 0;
    v_samples INTEGER;
BEGIN
    IF token IS NULL OR workout IS NULL OR data IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing token, workout or data'::TEXT;
        RETURN;
    END IF;

    -- AUTHENTICATE FIRST. Nothing above this point writes.
    --
    -- This used to INSERT the submitted JSON into workout_data before
    -- resolving the token, which made the RPC an unauthenticated write:
    -- anyone who could reach PostgREST could grow that table without ever
    -- holding an account. Every write below is now behind a resolved user.
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    IF length(workout) > 50 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Workout id too long'::TEXT;
        RETURN;
    END IF;

    -- Bound the payload before doing any per-sample work, so an oversized
    -- submission costs one length check rather than N inserts.
    IF length(data::TEXT) > xesync.max_workout_bytes() THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Workout payload too large'::TEXT;
        RETURN;
    END IF;

    -- IS DISTINCT FROM, not <>: jsonb_typeof() returns SQL NULL when the key
    -- is absent entirely, and a plain <> would evaluate to NULL and fall
    -- through instead of rejecting.
    IF jsonb_typeof(data -> 'samples') IS DISTINCT FROM 'array'
       OR jsonb_typeof(data -> 'summary') IS DISTINCT FROM 'object' THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Malformed workout payload'::TEXT;
        RETURN;
    END IF;

    v_samples := jsonb_array_length(data -> 'samples');
    IF v_samples > xesync.max_workout_samples() THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Too many samples'::TEXT;
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM xesync.workouts WHERE workout_id = workout) THEN
        RETURN QUERY SELECT 'success'::TEXT, 'Data already processed'::TEXT;
        RETURN;
    END IF;

    INSERT INTO xesync.workout_data(user_id, workout_id, data)
    VALUES (v_user_id, workout, data);

    v_summary := data -> 'summary';

    INSERT INTO xesync.workouts (
        workout_id, user_id, data_version,
        duration_sec, distance_m, total_strokes,
        calories, avg_spm, avg_pace_sec, avg_watts, avg_hr,
        run_score, daily_par_reached, koi_landed, koi_count
    ) VALUES (
        workout,
        v_user_id,
        COALESCE((data ->> 'version')::SMALLINT, 1),
        COALESCE((v_summary ->> 'duration')::INTEGER, 0),
        COALESCE((v_summary ->> 'distance')::INTEGER, 0),
        COALESCE((v_summary ->> 'strokes')::INTEGER, 0),
        NULLIF((v_summary ->> 'calories'), '')::INTEGER,
        NULLIF((v_summary ->> 'avgSpm'),   '')::NUMERIC,
        NULLIF((v_summary ->> 'avgPace'),  '')::INTEGER,
        NULLIF((v_summary ->> 'avgWatts'), '')::INTEGER,
        NULLIF((v_summary ->> 'avgHr'),    '')::INTEGER,
        -- NULL when the session predates the game layer.
        NULLIF(data -> 'runScore' ->> 'score', '')::INTEGER,
        -- NULL when the session predates the course of the day, or when
        -- the day had no par to chase.
        CASE
            WHEN (data -> 'runScore' -> 'dailyPar' ->> 'reached') = 'true'
                THEN TRUE
            ELSE NULL
        END,
        -- NULL when the session predates the koi, or when no koi was
        -- landed. A koi that surfaced and was not landed is not there.
        CASE
            WHEN (data -> 'runScore' -> 'fish' ->> 'name') IS NOT NULL
                THEN TRUE
            ELSE NULL
        END,
        -- How many. A summary from before the count carries the koi without
        -- one: that was one koi.
        CASE
            WHEN (data -> 'runScore' -> 'fish' ->> 'name') IS NOT NULL
                THEN GREATEST(COALESCE(
                         NULLIF(data -> 'runScore' -> 'fish' ->> 'count', '')::INTEGER, 1), 1)
            ELSE NULL
        END
    );

    -- stroke_number is this row's sequence position within the workout
    -- (v_idx), not the rower's own cumulative stroke count (sample index 2):
    -- that count repeats across samples at ordinary rowing cadences (one
    -- stroke every 2-3s vs. ~1 sample/s), which previously made it collide
    -- with the UNIQUE(workout_id, stroke_number) constraint and silently
    -- drop every sample after the first at a given stroke count via the
    -- ON CONFLICT below - get_workout() reads this table back ordered by
    -- stroke_number, so that loss showed up directly in the saved workout.
    FOR v_sample IN SELECT * FROM jsonb_array_elements(data -> 'samples') LOOP
        v_idx := v_idx + 1;
        INSERT INTO xesync.workout_strokes (
            workout_id, stroke_number, time_sec, distance_m,
            spm, watts, heartrate, pace_sec
        ) VALUES (
            workout,
            v_idx,
            (v_sample ->> 0)::NUMERIC,
            (v_sample ->> 1)::INTEGER,
            (v_sample ->> 3)::NUMERIC,
            (v_sample ->> 4)::INTEGER,
            NULLIF((v_sample ->> 5), '')::INTEGER,
            (v_sample ->> 6)::INTEGER
        )
        ON CONFLICT (workout_id, stroke_number) DO NOTHING;
    END LOOP;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
EXCEPTION
    WHEN unique_violation THEN
        -- Concurrent duplicate upload of the same workout id; the row the
        -- other call inserted is authoritative and equivalent.
        RETURN QUERY SELECT 'success'::TEXT, 'Data already processed'::TEXT;
    WHEN OTHERS THEN
        -- SQLERRM goes to the server log, never to the client: it can carry
        -- column names, constraint names and fragments of the statement.
        RAISE WARNING 'save_workout failed for user % workout %: %',
            v_user_id, workout, SQLERRM;
        RETURN QUERY SELECT 'error'::TEXT, 'Failed to process workout'::TEXT;
END;
$$;


-- ============================================================================
-- LIST WORKOUTS
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.list_workouts(token TEXT)
RETURNS TABLE (
    workout_id      TEXT,
    workout_date    TIMESTAMPTZ,
    duration_sec    INTEGER,
    distance_m      INTEGER,
    total_strokes   INTEGER,
    calories        INTEGER,
    avg_spm         NUMERIC,
    avg_pace_sec    INTEGER,
    avg_watts       INTEGER,
    avg_hr          INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        w.workout_id::TEXT,
        w.workout_date,
        w.duration_sec,
        w.distance_m,
        w.total_strokes,
        w.calories,
        w.avg_spm,
        w.avg_pace_sec,
        w.avg_watts,
        w.avg_hr
    FROM xesync.workouts w
    WHERE w.user_id = v_user_id
    ORDER BY w.workout_date DESC;
END;
$$;


-- ============================================================================
-- RAW FTMS LOGGING (debug)
-- ============================================================================

-- log_rawdata(date, data) - the original two-argument form - was SECURITY
-- DEFINER, granted to web_anon, with no token check anywhere in the body:
-- an unauthenticated, public, write-only endpoint into ftms_rawdata.
--
-- It is NOT dropped. The Capacitor build bakes api.js into the APK at
-- build time rather than fetching it from this server, so every app
-- version already installed from Google Play up to and including
-- versionCode 14 is running a frozen copy that calls exactly
-- log_rawdata(date, data) - no token, because that build predates one
-- existing. PostgREST resolves /rpc/log_rawdata by matching the JSON
-- body's keys against a function's parameter names, so dropping this
-- overload turns every call from an already-installed app into a
-- "function not found" error the moment this migration runs, not
-- whenever that user happens to update.
--
-- So the two-argument form stays, permanently reachable, but reduced to a
-- no-op: it accepts the call and reports success (matching what those
-- clients already expect, since the original call is wrapped in
-- `.catch(() => {})` and ignored either way) without writing anything an
-- anonymous caller supplied. That closes the actual hole - arbitrary
-- unauthenticated data no longer reaches the table - without changing
-- observable behaviour for any client that can't be made to send a token.
--
-- New clients (versionCode 15+) call the three-argument, token-checked
-- overload below instead; see api.js / controller.js.
CREATE OR REPLACE FUNCTION xesync.log_rawdata(date TEXT, data TEXT)
RETURNS TABLE (status TEXT)
LANGUAGE sql
AS $$
    SELECT 'ok'::TEXT;
$$;

CREATE OR REPLACE FUNCTION xesync.log_rawdata(token TEXT, date TEXT, data TEXT)
RETURNS TABLE (status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_ts      TIMESTAMPTZ;
BEGIN
    IF token IS NULL OR data IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT;
        RETURN;
    END IF;

    -- Authenticate before writing, same rule as save_workout().
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT;
        RETURN;
    END IF;

    -- One frame is 20 values of at most 3 digits plus separators; anything
    -- an order of magnitude past that is not a frame.
    IF length(data) > 512 THEN
        RETURN QUERY SELECT 'error'::TEXT;
        RETURN;
    END IF;

    -- to_timestamp() raises on a badly-formed input rather than returning
    -- NULL, so COALESCE cannot cover this - it needs its own handler. For a
    -- debug capture, stamping now() beats discarding the frame over a
    -- device clock formatting quirk.
    BEGIN
        v_ts := to_timestamp(date, 'DD/MM/YYYY HH24:MI:SS.MS');
    EXCEPTION
        WHEN OTHERS THEN v_ts := now();
    END;
    IF v_ts IS NULL THEN v_ts := now(); END IF;

    INSERT INTO xesync.ftms_rawdata (user_id, insert_date, raw_data)
    VALUES (v_user_id, v_ts, data);

    RETURN QUERY SELECT 'ok'::TEXT;
EXCEPTION
    WHEN OTHERS THEN
        RETURN QUERY SELECT 'error'::TEXT;
END;
$$;


-- ============================================================================
-- SESSION CAPTURE (debug builds)
-- ============================================================================

-- One chunk of a capture. The token is resolved before anything is written,
-- same rule as save_workout().
--
-- Idempotent on (user, session_id, seq): the client keeps a chunk until the
-- server has taken it, so a lost response means the same chunk arrives
-- again, and that must be a success, not a second row.
--
-- The client treats 'Invalid or expired token' as "keep it for the next
-- login" and any other error as "the server refused this chunk, drop it" -
-- so the strings below are an interface, not just a message.
CREATE OR REPLACE FUNCTION xesync.log_capture(
    token       TEXT,
    session_id  TEXT,
    seq         INTEGER,
    chunk       JSONB
)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    -- t0 is read as a number by list_captures(), so it has to be one here.
    IF session_id IS NULL OR session_id !~ '^[A-Za-z0-9_-]{1,64}$'
       OR seq IS NULL OR seq < 0
       OR jsonb_typeof(chunk) IS DISTINCT FROM 'object'
       OR jsonb_typeof(chunk -> 'frames') IS DISTINCT FROM 'array'
       OR jsonb_typeof(chunk -> 'events') IS DISTINCT FROM 'array'
       OR jsonb_typeof(chunk -> 't0')     IS DISTINCT FROM 'number' THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Malformed capture chunk'::TEXT;
        RETURN;
    END IF;

    -- A chunk is ~200 records, a few tens of kB. These bounds are an order
    -- of magnitude past that: they stop abuse, not a long session.
    IF octet_length(chunk::TEXT) > 262144 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Capture chunk too large'::TEXT;
        RETURN;
    END IF;
    IF jsonb_array_length(chunk -> 'frames') > 2000
       OR jsonb_array_length(chunk -> 'events') > 2000 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Too many records'::TEXT;
        RETURN;
    END IF;

    INSERT INTO xesync.capture_chunks (user_id, capture_id, part, payload)
    VALUES (v_user_id, session_id, seq, chunk)
    ON CONFLICT (user_id, capture_id, part) DO NOTHING;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'log_capture failed: %', SQLERRM;
        RETURN QUERY SELECT 'error'::TEXT, 'Failed to store capture chunk'::TEXT;
END;
$$;


-- The caller's captures, newest first. Empty for an invalid token, like
-- list_workouts().
CREATE OR REPLACE FUNCTION xesync.list_captures(token TEXT)
RETURNS TABLE (
    capture_id     TEXT,
    started_at     TIMESTAMPTZ,
    parts          INTEGER,
    frames         BIGINT,
    events         BIGINT,
    last_received  TIMESTAMPTZ,
    app_version    TEXT,
    game_mode      TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        c.capture_id::TEXT,
        to_timestamp(min((c.payload ->> 't0')::NUMERIC) / 1000.0),
        count(*)::INTEGER,
        sum(jsonb_array_length(c.payload -> 'frames'))::BIGINT,
        sum(jsonb_array_length(c.payload -> 'events'))::BIGINT,
        max(c.received_at),
        max(c.payload -> 'meta' ->> 'appVersion'),
        max(c.payload -> 'meta' ->> 'gameMode')
    FROM xesync.capture_chunks c
    WHERE c.user_id = v_user_id
    GROUP BY c.capture_id
    ORDER BY max(c.received_at) DESC
    LIMIT 100;
END;
$$;


-- The chunks of one capture, in order. The caller puts them back together
-- (dev/fetch_capture.js); a missing part is visible as a gap in `part`.
CREATE OR REPLACE FUNCTION xesync.get_capture(token TEXT, session_id TEXT)
RETURNS TABLE (part INTEGER, payload JSONB)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT c.part, c.payload
    FROM xesync.capture_chunks c
    WHERE c.user_id = v_user_id
      AND c.capture_id = session_id
    ORDER BY c.part;
END;
$$;


-- ============================================================================
-- WORKER HELPERS (cron script only — not exposed to web_anon)
-- ============================================================================

-- FOR UPDATE SKIP LOCKED + an immediately-committed claimed_at stamp (the
-- caller must commit right after calling this, before any SMTP I/O) is what
-- actually prevents two overlapping worker runs from sending the same queued
-- email twice - the previous version was a bare SELECT with nothing marking
-- a row as taken, so a slow run overlapping the next minute's cron tick
-- would hand out the same rows to both. The 2-minute staleness window lets
-- a row be reclaimed if a worker crashes after claiming but before calling
-- email_queue_mark_sent/_failed, instead of leaving it stuck forever.
CREATE OR REPLACE FUNCTION xesync.email_queue_claim(p_max INTEGER DEFAULT 20)
RETURNS TABLE (id BIGINT, to_addr TEXT, subject TEXT, body TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
    UPDATE xesync.email_queue
       SET claimed_at = now()
     WHERE id IN (
         SELECT q.id
           FROM xesync.email_queue q
          WHERE q.sent_at IS NULL
            AND q.attempts < 5
            AND (q.claimed_at IS NULL OR q.claimed_at < now() - INTERVAL '2 minutes')
          ORDER BY q.created_at
          LIMIT p_max
            FOR UPDATE SKIP LOCKED
     )
    RETURNING id, to_addr::TEXT, subject, body;
$$;

CREATE OR REPLACE FUNCTION xesync.email_queue_mark_sent(p_id BIGINT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
    UPDATE xesync.email_queue
       SET sent_at = now(), last_error = NULL
     WHERE id = p_id;
$$;

CREATE OR REPLACE FUNCTION xesync.email_queue_mark_failed(p_id BIGINT, p_error TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
    UPDATE xesync.email_queue
       SET attempts = attempts + 1,
           last_error = p_error
     WHERE id = p_id;
$$;


-- ============================================================================
-- GET WORKOUT DETAIL
-- Returns the full sample list for a single workout owned by the token's user.
-- ============================================================================

-- The run scores of the account's workouts, as a separate call.
--
-- Deliberately additive: list_workouts' return type cannot change in
-- place (Postgres refuses CREATE OR REPLACE on a different result type),
-- and dropping a working endpoint to add one column is not worth it. The
-- card list asks for the rows and for the scores, and merges them.
CREATE OR REPLACE FUNCTION xesync.list_workout_scores(token TEXT)
RETURNS TABLE (
    workout_id  TEXT,
    run_score   INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        w.workout_id::TEXT,
        w.run_score
    FROM xesync.workouts w
    WHERE w.user_id = v_user_id
      AND w.run_score IS NOT NULL
    ORDER BY w.workout_date DESC;
END;
$$;


-- Which sessions met the course of their day. Separate from
-- list_workouts, which cannot change its return type. The par of the day
-- was abandoned: this answers for the old rows only, and the old versions
-- of the app still ask for it.
CREATE OR REPLACE FUNCTION xesync.list_workout_daily_pars(token TEXT)
RETURNS TABLE (
    workout_id          TEXT,
    daily_par_reached  BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        w.workout_id::TEXT,
        w.daily_par_reached
    FROM xesync.workouts w
    WHERE w.user_id = v_user_id
      AND w.daily_par_reached IS NOT NULL
    ORDER BY w.workout_date DESC;
END;
$$;


-- Which sessions landed a koi, and how many. Same shape as the scores and
-- the pars: a separate, additive endpoint, because list_workouts cannot
-- change its return type.
--
-- It gained a column (koi_count), and a function cannot change its return
-- type in place: it is dropped and made again, in the same run. A client
-- that only knows koi_landed ignores the new field.
DROP FUNCTION IF EXISTS xesync.list_workout_kois(TEXT);
CREATE FUNCTION xesync.list_workout_kois(token TEXT)
RETURNS TABLE (
    workout_id  TEXT,
    koi_landed  BOOLEAN,
    koi_count   INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        w.workout_id::TEXT,
        w.koi_landed,
        COALESCE(w.koi_count, CASE WHEN w.koi_landed IS TRUE THEN 1 END)
    FROM xesync.workouts w
    WHERE w.user_id = v_user_id
      AND w.koi_landed IS NOT NULL
    ORDER BY w.workout_date DESC;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.get_workout(token TEXT, workout TEXT)
RETURNS TABLE (
    workout_id      TEXT,
    workout_date    TIMESTAMPTZ,
    duration_sec    INTEGER,
    distance_m      INTEGER,
    total_strokes   INTEGER,
    calories        INTEGER,
    avg_spm         NUMERIC,
    avg_pace_sec    INTEGER,
    avg_watts       INTEGER,
    avg_hr          INTEGER,
    samples         JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        w.workout_id::TEXT,
        w.workout_date,
        w.duration_sec,
        w.distance_m,
        w.total_strokes,
        w.calories,
        w.avg_spm,
        w.avg_pace_sec,
        w.avg_watts,
        w.avg_hr,
        COALESCE(
          (SELECT jsonb_agg(jsonb_build_array(
              s.time_sec, s.distance_m, s.spm, s.watts, s.heartrate, s.pace_sec
            ) ORDER BY s.stroke_number)
           FROM xesync.workout_strokes s
           WHERE s.workout_id = w.workout_id),
          '[]'::jsonb
        ) AS samples
    FROM xesync.workouts w
    WHERE w.user_id    = v_user_id
      AND w.workout_id = get_workout.workout;
END;
$$;


CREATE OR REPLACE FUNCTION xesync.reset_url_base() RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT 'https://xesync.intarynx.com/reset_password.html';
$$;

CREATE OR REPLACE FUNCTION xesync.reset_ttl_hours() RETURNS INTEGER
LANGUAGE sql IMMUTABLE AS $$
    SELECT 1;
$$;

CREATE OR REPLACE FUNCTION xesync.build_reset_email(p_username TEXT, p_token TEXT)
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT
        'Hi ' || p_username || ',' || chr(10) || chr(10) ||
        'A password reset was requested for your XEsync Rowing account. To set a new password, visit:' || chr(10) || chr(10) ||
        xesync.reset_url_base() || '?token=' || p_token || chr(10) || chr(10) ||
        'This link expires in ' || xesync.reset_ttl_hours() || ' hour(s).' || chr(10) || chr(10) ||
        'If you didn''t request this, ignore this email — your password is unchanged.' || chr(10) || chr(10) ||
        '— XEsync Rowing';
$$;


-- ───────────────────────────────────────────────────────────────────────────
-- Request a password reset. Always returns success (does not leak whether the
-- email is registered).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION xesync.request_password_reset(email TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id  BIGINT;
    v_username TEXT;
    v_email    TEXT;
    v_token    TEXT;
BEGIN
    IF email IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing email'::TEXT;
        RETURN;
    END IF;

    v_email := lower(trim(email));

    SELECT u.user_id, u.user_name INTO v_user_id, v_username
      FROM xesync.users u
     WHERE lower(u.email) = v_email
       AND u.is_active = TRUE;

    IF v_user_id IS NULL THEN
        -- Silent success: don't reveal whether the address is registered
        RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    DELETE FROM xesync.pending_resets WHERE user_id = v_user_id;

    v_token := xesync.random_hex(64);
    INSERT INTO xesync.pending_resets (token, user_id, expires_at)
    VALUES (v_token, v_user_id, now() + (xesync.reset_ttl_hours() || ' hours')::interval);

    INSERT INTO xesync.email_queue (to_addr, subject, body)
    VALUES (
        v_email,
        'Reset your XEsync Rowing password',
        xesync.build_reset_email(v_username, v_token)
    );

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'request_password_reset failed: %', SQLERRM;
        RETURN QUERY SELECT 'error'::TEXT, 'Reset request failed'::TEXT;
END;
$$;


-- ───────────────────────────────────────────────────────────────────────────
-- Consume a reset token to set a new password. Single-use; deletes the token.
-- Also invalidates any existing session token (forces re-login).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION xesync.reset_password_with_token(token TEXT, new_password TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_expires TIMESTAMPTZ;
BEGIN
    IF token IS NULL OR new_password IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing token or password'::TEXT;
        RETURN;
    END IF;
    IF length(new_password) < 8 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Password must be at least 8 characters'::TEXT;
        RETURN;
    END IF;

    SELECT pr.user_id, pr.expires_at
      INTO v_user_id, v_expires
      FROM xesync.pending_resets pr
     WHERE pr.token = reset_password_with_token.token;

    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or already-used token'::TEXT;
        RETURN;
    END IF;

    IF v_expires < now() THEN
        DELETE FROM xesync.pending_resets pr WHERE pr.token = reset_password_with_token.token;
        RETURN QUERY SELECT 'error'::TEXT, 'Token expired — request a new one'::TEXT;
        RETURN;
    END IF;

    UPDATE xesync.users
       SET password_hash = crypt(new_password, gen_salt('bf', 10)),
           user_token    = NULL,
           token_expiry  = NULL
     WHERE user_id = v_user_id;

    DELETE FROM xesync.pending_resets pr WHERE pr.token = reset_password_with_token.token;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
END;
$$;


-- ───────────────────────────────────────────────────────────────────────────
-- Change password while logged in. Requires the current password.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION xesync.change_password(token TEXT, old_password TEXT, new_password TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_hash    TEXT;
BEGIN
    IF token IS NULL OR old_password IS NULL OR new_password IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing fields'::TEXT;
        RETURN;
    END IF;
    IF length(new_password) < 8 THEN
        RETURN QUERY SELECT 'error'::TEXT, 'New password must be at least 8 characters'::TEXT;
        RETURN;
    END IF;

    SELECT u.user_id, u.password_hash INTO v_user_id, v_hash
      FROM xesync.users u
     WHERE u.user_token   = change_password.token
       AND u.token_expiry > now();

    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    IF crypt(old_password, v_hash) <> v_hash THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Current password is incorrect'::TEXT;
        RETURN;
    END IF;

    UPDATE xesync.users
       SET password_hash = crypt(new_password, gen_salt('bf', 10))
     WHERE user_id = v_user_id;

    -- Keep the current session valid (don't force re-login)

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
END;
$$;


-- ───────────────────────────────────────────────────────────────────────────
-- Permanently delete the account and all associated data. Requires password.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION xesync.delete_account(token TEXT, password TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_hash    TEXT;
BEGIN
    IF token IS NULL OR password IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing fields'::TEXT;
        RETURN;
    END IF;

    SELECT u.user_id, u.password_hash INTO v_user_id, v_hash
      FROM xesync.users u
     WHERE u.user_token   = delete_account.token
       AND u.token_expiry > now();

    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    IF crypt(password, v_hash) <> v_hash THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Password is incorrect'::TEXT;
        RETURN;
    END IF;

    -- ON DELETE CASCADE will clean up workouts, strokes, pending_*, etc.
    DELETE FROM xesync.users WHERE user_id = v_user_id;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
END;
$$;


-- ============================================================================
-- DELETE ONE WORKOUT
-- Only the caller's own. A session belonging to someone else answers exactly
-- like one that does not exist. The strokes go by ON DELETE CASCADE; the raw
-- payload in workout_data has no foreign key to workouts, so it is deleted here.
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.delete_workout(token TEXT, workout TEXT)
RETURNS TABLE (status TEXT, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
BEGIN
    IF token IS NULL OR workout IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing fields'::TEXT;
        RETURN;
    END IF;

    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    DELETE FROM xesync.workouts w
     WHERE w.workout_id = delete_workout.workout
       AND w.user_id    = v_user_id;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Workout not found'::TEXT;
        RETURN;
    END IF;

    DELETE FROM xesync.workout_data d
     WHERE d.user_id    = v_user_id
       AND d.workout_id = delete_workout.workout;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT;
END;
$$;


-- ============================================================================
-- DATA EXPORT (GDPR art. 20 — right to data portability)
-- Returns the full account data + all workouts as a single JSON blob.
-- ============================================================================

CREATE OR REPLACE FUNCTION xesync.export_account(token TEXT)
RETURNS TABLE (status TEXT, data JSONB, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_data    JSONB;
BEGIN
    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, NULL::JSONB, 'Invalid or expired token'::TEXT;
        RETURN;
    END IF;

    SELECT jsonb_build_object(
        'exported_at', now(),
        'account', (
            SELECT jsonb_build_object(
                'username',       u.user_name,
                'email',          u.email,
                'email_verified', u.email_verified,
                'created_at',     u.created_at,
                'last_connection', u.last_connection
            )
            FROM xesync.users u WHERE u.user_id = v_user_id
        ),
        'workouts', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'workout_id',    w.workout_id,
                'workout_date',  w.workout_date,
                'duration_sec',  w.duration_sec,
                'distance_m',    w.distance_m,
                'total_strokes', w.total_strokes,
                'calories',      w.calories,
                'avg_spm',       w.avg_spm,
                'avg_pace_sec',  w.avg_pace_sec,
                'avg_watts',     w.avg_watts,
                'avg_hr',        w.avg_hr,
                'samples', COALESCE(
                  (SELECT jsonb_agg(jsonb_build_array(
                      s.time_sec, s.distance_m, s.spm, s.watts, s.heartrate, s.pace_sec
                    ) ORDER BY s.stroke_number)
                   FROM xesync.workout_strokes s
                   WHERE s.workout_id = w.workout_id),
                  '[]'::jsonb
                )
            ) ORDER BY w.workout_date DESC)
            FROM xesync.workouts w WHERE w.user_id = v_user_id
        ), '[]'::jsonb)
    ) INTO v_data;

    RETURN QUERY SELECT 'success'::TEXT, v_data, NULL::TEXT;
END;
$$;

-- ============================================================================
-- SITE FUNCTIONS
-- Created by hand on the production server, kept here so that re-applying this
-- file does not take them away from web_anon.
--   - submit_contact   the contact form of www.intarynx.com (same database)
--   - get_usage_stats  analytics.html, for the admin account only
-- A fork has to change the address and the admin name below.
-- ============================================================================

CREATE TABLE IF NOT EXISTS xesync.contact_messages (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT,
    email       TEXT        NOT NULL,
    subject     TEXT,
    message     TEXT        NOT NULL,
    activity    TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION xesync.submit_contact(
    name TEXT, email TEXT, subject TEXT, message TEXT, activity TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_subject TEXT := coalesce(nullif(trim(subject), ''), 'Contact via portfolio');
BEGIN
    IF email IS NULL OR email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid email');
    END IF;
    IF message IS NULL OR length(trim(message)) = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Message required');
    END IF;

    INSERT INTO xesync.contact_messages (name, email, subject, message, activity)
    VALUES (name, email, v_subject, message, activity);

    INSERT INTO xesync.email_queue (to_addr, subject, body)
    VALUES (
        'intarynx@gmail.com',
        '[Portfolio contact] ' || v_subject,
        format('From: %s <%s>%s%s%s', coalesce(name, '(no name)'), email, chr(10), chr(10), message)
    );

    RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION xesync.get_usage_stats(token TEXT)
RETURNS TABLE (status TEXT, error TEXT, data JSONB)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = xesync, public
AS $$
DECLARE
    v_user_id BIGINT;
    v_data JSONB;
BEGIN
    IF token IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Missing token'::TEXT, NULL::JSONB;
        RETURN;
    END IF;

    v_user_id := xesync.user_id_from_token(token);
    IF v_user_id IS NULL THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Invalid or expired token'::TEXT, NULL::JSONB;
        RETURN;
    END IF;

    IF v_user_id NOT IN (SELECT u.user_id FROM xesync.users u WHERE u.user_name = 'intarynx') THEN
        RETURN QUERY SELECT 'error'::TEXT, 'Not authorized'::TEXT, NULL::JSONB;
        RETURN;
    END IF;

    SELECT jsonb_build_object(
        'totalUsers',        (SELECT count(*) FROM xesync.users),
        'verifiedUsers',     (SELECT count(*) FROM xesync.users WHERE email_verified),
        'connectedUsers7d',  (SELECT count(*) FROM xesync.users WHERE last_connection > now() - interval '7 days'),
        'connectedUsers30d', (SELECT count(*) FROM xesync.users WHERE last_connection > now() - interval '30 days'),
        'rowedUsers7d',      (SELECT count(DISTINCT w.user_id) FROM xesync.workouts w WHERE w.workout_date > now() - interval '7 days'),
        'rowedUsers30d',     (SELECT count(DISTINCT w.user_id) FROM xesync.workouts w WHERE w.workout_date > now() - interval '30 days'),
        'totalWorkouts',     (SELECT count(*) FROM xesync.workouts),
        'totalDistanceM',    (SELECT coalesce(sum(distance_m), 0) FROM xesync.workouts),
        'totalDurationSec',  (SELECT coalesce(sum(duration_sec), 0) FROM xesync.workouts),
        'workoutsByDay', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('day', d, 'count', c) ORDER BY d), '[]'::jsonb)
            FROM (
                SELECT date_trunc('day', workout_date)::date AS d, count(*) AS c
                FROM xesync.workouts
                WHERE workout_date > now() - interval '30 days'
                GROUP BY 1
            ) s
        ),
        'signupsByDay', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('day', d, 'count', c) ORDER BY d), '[]'::jsonb)
            FROM (
                SELECT date_trunc('day', created_at)::date AS d, count(*) AS c
                FROM xesync.users
                WHERE created_at > now() - interval '30 days'
                GROUP BY 1
            ) s
        )
    ) INTO v_data;

    RETURN QUERY SELECT 'success'::TEXT, NULL::TEXT, v_data;
END;
$$;


-- ============================================================================
-- PERMISSIONS
--
-- Default-deny. PostgreSQL grants EXECUTE on every new function to PUBLIC
-- automatically, and PostgREST turns anything web_anon can execute into a
-- public /rpc/ endpoint. Enumerating functions to revoke one by one means a
-- helper added later is exposed by default until someone remembers to add a
-- line here - which is exactly what had happened to user_id_from_token(),
-- a SECURITY DEFINER token->user_id lookup that was reachable as
-- /rpc/user_id_from_token because it appeared in no REVOKE list.
--
-- So: strip everything first, then grant back only the intended API surface.
-- A new function is closed until it is named below.
-- ============================================================================

GRANT USAGE ON SCHEMA xesync TO web_anon;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA xesync FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA xesync FROM web_anon;

-- No direct table access: web_anon reaches data only through the SECURITY
-- DEFINER functions below, which is what makes the token checks inside them
-- the only way in.
REVOKE ALL ON ALL TABLES IN SCHEMA xesync FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA xesync FROM web_anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA xesync FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA xesync FROM web_anon;

-- Keep the deny-by-default stance for objects created after this script runs.
ALTER DEFAULT PRIVILEGES IN SCHEMA xesync REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;


-- ── Public API surface (PostgREST /rpc/*) ───────────────────────────────
-- Unauthenticated by nature: they establish or recover an identity.
GRANT EXECUTE ON FUNCTION xesync.register(TEXT, TEXT, TEXT)             TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.login(TEXT, TEXT)                      TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.verify_email(TEXT)                     TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.resend_verification(TEXT)              TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.request_password_reset(TEXT)           TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.reset_password_with_token(TEXT, TEXT)  TO web_anon;

-- Token-authenticated: each verifies the token itself before doing anything.
GRANT EXECUTE ON FUNCTION xesync.validate_token(TEXT)                   TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.save_workout(TEXT, TEXT, JSONB)        TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.list_workouts(TEXT)                    TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.list_workout_scores(TEXT)              TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.list_workout_daily_pars(TEXT)          TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.list_workout_kois(TEXT)                 TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.get_workout(TEXT, TEXT)                TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.change_password(TEXT, TEXT, TEXT)      TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.delete_account(TEXT, TEXT)             TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.delete_workout(TEXT, TEXT)             TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.export_account(TEXT)                   TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.log_rawdata(TEXT, TEXT, TEXT)          TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.log_capture(TEXT, TEXT, INTEGER, JSONB) TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.list_captures(TEXT)                    TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.get_capture(TEXT, TEXT)                TO web_anon;
GRANT EXECUTE ON FUNCTION xesync.get_usage_stats(TEXT)                  TO web_anon;

-- The contact form of www.intarynx.com: unauthenticated by nature.
GRANT EXECUTE ON FUNCTION xesync.submit_contact(TEXT, TEXT, TEXT, TEXT, TEXT) TO web_anon;

-- Legacy no-op, kept reachable only so pre-token app builds (Play Store
-- versionCode <= 14) get their existing 'ok' response instead of a
-- PostgREST "function not found" error. Writes nothing. Safe to drop once
-- no installed app older than the token-aware log_rawdata build remains -
-- check Play Console's version distribution before removing.
GRANT EXECUTE ON FUNCTION xesync.log_rawdata(TEXT, TEXT)                TO web_anon;

-- Deliberately NOT granted to web_anon, and listed here so their absence is
-- a decision rather than an oversight:
--   user_id_from_token   - internal auth helper
--   create_user          - admin/bootstrap
--   reset_password       - admin, no token required
--   email_queue_claim / _mark_sent / _mark_failed - cron worker only; the
--     xesync_worker role gets these explicitly in worker/setup_worker.sh,
--     and the REVOKEs above target only PUBLIC and web_anon so re-running
--     this file does not strip them
--   random_hex, build_*_email, and the *_ttl/*_url/max_* config helpers


-- ── Verification ────────────────────────────────────────────────────────
-- After running this file, this should return exactly the granted list
-- above and nothing else:
--
--   SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'xesync'
--      AND has_function_privilege('web_anon', p.oid, 'EXECUTE')
--    ORDER BY 1, 2;
--
-- And this should return zero rows - nothing in the schema reachable by
-- PUBLIC, which every role inherits:
--
--   SELECT p.proname
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'xesync'
--      AND has_function_privilege('public', p.oid, 'EXECUTE')
--    ORDER BY 1;



