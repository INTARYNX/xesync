'use strict';
// =====================================================================
// dev/sim/server.js - the API the app talks to, without Postgres.
//
// The contract is the one in pgsql/xesync_schema.sql: every RPC returns
// TABLE, so every answer is a JSON array of rows; the guards are the
// server's own (token first, then the id, the size, the shape, the
// number of samples); a workout sent twice is accepted and written once;
// an invalid token answers an empty list, never an error.
//
// Every route web_anon can reach is here (see the GRANT list at the end
// of the SQL), with the guards written in the order the SQL writes them
// and the same strings: a refusal is a row that says so, and the answer
// is still HTTP 200.
//
// Faults are injected per route: no answer at all, a refused connection,
// an HTTP error, JSON that is not JSON, a late answer.
// =====================================================================

const MAX_SAMPLES = 20000;      // max_workout_samples()
const MAX_BYTES = 2097152;       // max_workout_bytes()
const MAX_CHUNK_BYTES = 262144;  // a capture chunk: 256 kB
const MAX_CHUNK_RECORDS = 2000;  // frames or events in a chunk
const MAX_RAW_BYTES = 512;       // one FTMS frame, in log_rawdata
const MAX_CAPTURES = 100;        // list_captures: the hundred last ones
const TOKEN_DAYS = 30;           // token_validity_days()
const VERIFY_HOURS = 24;         // verify_ttl_hours()
const RESET_HOURS = 1;           // reset_ttl_hours()
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/;

function abortError() {
  const e = new Error('The operation was aborted');
  e.name = 'AbortError';
  return e;
}

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: () => Promise.resolve(data)
  };
}

function iso(ms) { return new Date(ms).toISOString(); }

// The text form of a jsonb value: the same as JSON, but Postgres writes
// a space after every ':' and ','. The size guards measure that text,
// so the double measures it too.
function jsonbText(v) {
  const s = JSON.stringify(v);
  if (typeof s !== 'string') return '';
  let out = '';
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    out += c;
    if (inString) {
      if (c === '\\') { out += s[++i] || ''; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === ':' || c === ',') out += ' ';
  }
  return out;
}

// jsonb_typeof(x) IS DISTINCT FROM 'object'
function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// (v ->> 'x')::NUMERIC - a number, or NULL. Postgres refuses the rest,
// and the refusal is what the caller hears as 'Failed to process ...'.
function asNumber(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('not a number'); return v; }
  if (typeof v === 'boolean') throw new Error('not a number');
  const s = String(v).trim();
  if (s === '') throw new Error('not a number');
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error('not a number');
  return n;
}

// (v ->> 'x')::INTEGER - a whole number, or NULL.
function asInt(v) {
  const n = asNumber(v);
  if (n === null) return null;
  if (!Number.isInteger(n)) throw new Error('not an integer');
  return n;
}

// COALESCE((v ->> 'x')::INTEGER, 0) - absent or null is zero.
function intOrZero(v) {
  if (v === null || v === undefined) return 0;
  return asInt(v);
}

// NULLIF((v ->> 'x'), '')::INTEGER - absent, null or empty is null.
function intOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  return asInt(v);
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  return asNumber(v);
}

// A NOT NULL column: a null there fails the insert.
function notNull(v) {
  const n = asNumber(v);
  if (n === null) throw new Error('null');
  return n;
}

function notNullInt(v) {
  const n = asInt(v);
  if (n === null) throw new Error('null');
  return n;
}

// The two emails the SQL builds.
function verificationEmail(name, token) {
  return [
    'Hi ' + name + ',',
    '',
    'Welcome to XEsync Rowing. Confirm your email by visiting:',
    '',
    'https://xesync.intarynx.com/verify.html?token=' + token,
    '',
    'This link expires in ' + VERIFY_HOURS + ' hours.',
    '',
    'No email? Look in your spam folder, or ask for a new link here:',
    '',
    'https://xesync.intarynx.com/resend.html',
    '',
    "If you didn't create this account, ignore this email.",
    '',
    '— XEsync Rowing'
  ].join('\n');
}

function resetEmail(name, token) {
  return [
    'Hi ' + name + ',',
    '',
    'A password reset was requested for your XEsync Rowing account. To set a new password, visit:',
    '',
    'https://xesync.intarynx.com/reset_password.html?token=' + token,
    '',
    'This link expires in ' + RESET_HOURS + ' hour(s).',
    '',
    "If you didn't request this, ignore this email — your password is unchanged.",
    '',
    '— XEsync Rowing'
  ].join('\n');
}

function makeServer(opts) {
  opts = opts || {};
  const clock = opts.clock;
  const users = new Map();         // lower(name) -> the account
  const tokens = new Map();        // token -> { name, expires }
  const workouts = new Map();      // workout id -> the session (the id is the key)
  const captures = new Map();      // name/session/seq -> the chunk
  const verifications = new Map(); // token -> { name, expires }
  const resets = new Map();        // token -> { name, expires }
  const emails = [];               // the queue the mail worker would send
  const rawdata = [];              // the debug frames
  const faults = new Map();        // path -> fault
  const calls = [];
  let seq = 0;

  // -- the accounts ------------------------------------------------------

  function findUser(name) {
    if (name === null || name === undefined) return null;
    return users.get(String(name).trim().toLowerCase()) || null;
  }

  function findByEmail(mail) {
    if (mail === null || mail === undefined) return null;
    const m = String(mail).trim().toLowerCase();
    for (const u of users.values()) if (u.email && u.email.toLowerCase() === m) return u;
    return null;
  }

  function makeUser(name, o) {
    o = o || {};
    const rec = {
      name: name,
      password: o.password === null || o.password === undefined ? null : String(o.password),
      email: o.email ? String(o.email).trim().toLowerCase() : null,
      verified: !!o.verified,
      active: o.active === undefined ? true : !!o.active,
      token: null,
      createdAt: clock.now(),
      lastConnection: null
    };
    users.set(name.toLowerCase(), rec);
    return rec;
  }

  // -- the tokens --------------------------------------------------------

  // gen_random_bytes(32): sixty-four hex characters.
  function newToken() {
    seq += 1;
    return ('0000000000000000' + seq.toString(16)).slice(-16).repeat(4);
  }

  // user_id_from_token(token): the name the token belongs to, or null.
  function tokenName(token) {
    if (token === null || token === undefined) return null;
    const t = tokens.get(String(token));
    if (!t) return null;
    if (t.expires <= clock.now()) { tokens.delete(String(token)); return null; }
    return t.name;
  }

  // The same, but the account has to exist: the SQL reads the token off
  // the user row, so a token without an account opens nothing.
  function userOfToken(token) {
    const name = tokenName(token);
    if (!name) return null;
    return findUser(name);
  }

  // A login replaces the previous token of the same user.
  function issue(user) {
    for (const [t, v] of [...tokens]) if (v.name === user.name) tokens.delete(t);
    const token = newToken();
    tokens.set(token, { name: user.name, expires: clock.now() + TOKEN_DAYS * 86400000 });
    user.token = token;
    user.lastConnection = clock.now();
    return token;
  }

  function pendingToken(map, username) {
    const u = findUser(username);
    if (!u) return null;
    for (const [t, v] of map) if (v.name === u.name) return t;
    return null;
  }

  // -- the sessions ------------------------------------------------------

  // ORDER BY workout_date DESC - the newest session first.
  function byDate(a, b) {
    return a.at < b.at ? 1 : a.at > b.at ? -1 : 0;
  }

  function summaryRow(w) {
    return {
      workout_id: w.workout_id,
      workout_date: w.workout_date,
      duration_sec: w.duration_sec,
      distance_m: w.distance_m,
      total_strokes: w.total_strokes,
      calories: w.calories,
      avg_spm: w.avg_spm,
      avg_pace_sec: w.avg_pace_sec,
      avg_watts: w.avg_watts,
      avg_hr: w.avg_hr
    };
  }

  // The samples the server keeps: the rower's own stroke counter (index 2)
  // is dropped - it repeats from one sample to the next.
  function samplesOf(w) {
    return w.strokes.map((s) => [s.time_sec, s.distance_m, s.spm, s.watts, s.heartrate, s.pace_sec]);
  }

  // Everything the INSERT of save_workout does. A cast that Postgres
  // refuses throws here, and the caller hears 'Failed to process workout'.
  function buildWorkout(user, id, data) {
    const s = data.summary;
    const rs = isObject(data.runScore) ? data.runScore : {};
    const fish = isObject(rs.fish) ? rs.fish : {};
    const par = isObject(rs.dailyPar) ? rs.dailyPar : {};
    const w = {
      username: user.name,
      workout: id,
      summary: s,
      samples: data.samples,
      date: iso(clock.now()),
      workout_id: id,
      workout_date: iso(clock.now()),
      duration_sec: intOrZero(s.duration),
      distance_m: intOrZero(s.distance),
      total_strokes: intOrZero(s.strokes),
      calories: intOrNull(s.calories),
      // avg_spm is NUMERIC(5,1): one decimal, as the column keeps.
      avg_spm: numOrNull(s.avgSpm) === null ? null : Math.round(numOrNull(s.avgSpm) * 10) / 10,
      avg_pace_sec: intOrNull(s.avgPace),
      avg_watts: intOrNull(s.avgWatts),
      avg_hr: intOrNull(s.avgHr),
      // NULL when the session predates the game layer.
      run_score: intOrNull(rs.score),
      // NULL when the day had no par to chase.
      daily_par_reached: String(par.reached) === 'true' ? true : null,
      // NULL when no koi was landed.
      koi_landed: fish.name === null || fish.name === undefined ? null : true,
      koi_count: fish.name === null || fish.name === undefined
        ? null
        : Math.max(intOrNull(fish.count) === null ? 1 : intOrNull(fish.count), 1),   // GREATEST(COALESCE(count, 1), 1)
      strokes: []
    };
    // (data ->> 'version')::SMALLINT, defaulting to 1.
    if (data.version !== null && data.version !== undefined) {
      const v = asInt(data.version);
      if (v === null || v < -32768 || v > 32767) throw new Error('not a smallint');
    }
    for (const sample of data.samples) {
      if (!Array.isArray(sample)) throw new Error('not a sample');
      w.strokes.push({
        time_sec: notNull(sample[0]),
        distance_m: notNullInt(sample[1]),
        spm: notNull(sample[3]),
        watts: notNullInt(sample[4]),
        heartrate: intOrNull(sample[5]),
        pace_sec: notNullInt(sample[6])
      });
    }
    return w;
  }

  // -- the routes --------------------------------------------------------

  function handle(path, body) {
    if (path === '/') return { pong: true };
    const name = path.replace(/^\/rpc\//, '');
    switch (name) {
      case 'register': {
        if (body.username === null || body.username === undefined ||
            body.email === null || body.email === undefined ||
            body.password === null || body.password === undefined) {
          return [{ status: 'error', error: 'Missing fields' }];
        }
        const uname = String(body.username).trim();
        const mail = String(body.email).trim().toLowerCase();
        if (uname.length < 3) return [{ status: 'error', error: 'Username must be at least 3 characters' }];
        if (/\s/.test(uname)) return [{ status: 'error', error: 'Username cannot contain spaces' }];
        if (String(body.password).length < 8) return [{ status: 'error', error: 'Password must be at least 8 characters' }];
        if (!EMAIL_RE.test(mail)) return [{ status: 'error', error: 'Invalid email address' }];
        if (findUser(uname)) return [{ status: 'error', error: 'Username already taken' }];
        if (findByEmail(mail)) return [{ status: 'error', error: 'Email already registered' }];
        const user = makeUser(uname, { password: body.password, email: mail, verified: false, active: false });
        const token = newToken();
        verifications.set(token, { name: user.name, expires: clock.now() + VERIFY_HOURS * 3600000 });
        emails.push({ to: mail, subject: 'Confirm your XEsync Rowing account', body: verificationEmail(uname, token) });
        return [{ status: 'success', error: null }];
      }
      case 'login': {
        if (body.username === null || body.username === undefined ||
            body.password === null || body.password === undefined) {
          return [{ status: 'error', token: null, username_out: null, error: 'Missing username or password' }];
        }
        const user = findUser(body.username);
        if (!user || user.password === null || user.password !== String(body.password)) {
          return [{ status: 'error', token: null, username_out: null, error: 'Invalid username or password' }];
        }
        if (!user.active) {
          return [{ status: 'error', token: null, username_out: null, error: 'Please verify your email first' }];
        }
        const token = issue(user);
        return [{ status: 'success', token: token, username_out: String(body.username), error: null }];
      }
      case 'validate_token': {
        if (body.token === null || body.token === undefined) {
          return [{ status: 'error', username: null, error: 'Missing token' }];
        }
        const name = tokenName(body.token);
        if (!name) return [{ status: 'error', username: null, error: 'Invalid or expired token' }];
        const t = tokens.get(String(body.token));
        t.expires = clock.now() + TOKEN_DAYS * 86400000;
        const user = findUser(name);
        if (user) user.lastConnection = clock.now();
        return [{ status: 'success', username: name, error: null }];
      }
      case 'verify_email': {
        if (body.token === null || body.token === undefined) {
          return [{ status: 'error', username: null, error: 'Missing token' }];
        }
        const v = verifications.get(String(body.token));
        if (!v) return [{ status: 'error', username: null, error: 'Invalid or already-used token' }];
        if (v.expires <= clock.now()) {
          verifications.delete(String(body.token));
          return [{ status: 'error', username: null, error: 'Token expired — request a new one' }];
        }
        const user = findUser(v.name);
        verifications.delete(String(body.token));
        if (user) { user.verified = true; user.active = true; }
        return [{ status: 'success', username: user ? user.name : v.name, error: null }];
      }
      case 'resend_verification': {
        if (body.email === null || body.email === undefined) {
          return [{ status: 'error', error: 'Missing email' }];
        }
        const mail = String(body.email).trim().toLowerCase();
        const user = findByEmail(mail);
        // Silent success: the answer does not say whether it is registered.
        if (!user || user.verified) return [{ status: 'success', error: null }];
        for (const [t, v] of [...verifications]) if (v.name === user.name) verifications.delete(t);
        const token = newToken();
        verifications.set(token, { name: user.name, expires: clock.now() + VERIFY_HOURS * 3600000 });
        emails.push({ to: mail, subject: 'Confirm your XEsync Rowing account', body: verificationEmail(user.name, token) });
        return [{ status: 'success', error: null }];
      }
      case 'save_workout': {
        if (body.token === null || body.token === undefined ||
            body.workout === null || body.workout === undefined ||
            body.data === null || body.data === undefined) {
          return [{ status: 'error', error: 'Missing token, workout or data' }];
        }
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', error: 'Invalid or expired token' }];
        const id = String(body.workout);
        if (id.length > 50) return [{ status: 'error', error: 'Workout id too long' }];
        const data = body.data;
        if (jsonbText(data).length > MAX_BYTES) {
          return [{ status: 'error', error: 'Workout payload too large' }];
        }
        if (!isObject(data) || !Array.isArray(data.samples) || !isObject(data.summary)) {
          return [{ status: 'error', error: 'Malformed workout payload' }];
        }
        if (data.samples.length > MAX_SAMPLES) return [{ status: 'error', error: 'Too many samples' }];
        // The workout id is the key of the table: the same id, whoever sent it.
        if (workouts.has(id)) return [{ status: 'success', error: 'Data already processed' }];
        let w;
        try { w = buildWorkout(user, id, data); }
        catch (e) { return [{ status: 'error', error: 'Failed to process workout' }]; }
        workouts.set(id, w);
        return [{ status: 'success', error: null }];
      }
      case 'list_workouts': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const rows = [];
        for (const w of workouts.values()) if (w.username === user.name) rows.push(summaryRow(w));
        rows.sort((a, b) => (a.workout_date < b.workout_date ? 1 : a.workout_date > b.workout_date ? -1 : 0));
        return rows;
      }
      case 'get_workout': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const w = workouts.get(String(body.workout));
        if (!w || w.username !== user.name) return [];
        return [Object.assign(summaryRow(w), { samples: samplesOf(w) })];
      }
      case 'list_workout_scores': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const rows = [];
        for (const w of workouts.values()) {
          if (w.username !== user.name || w.run_score === null) continue;
          rows.push({ at: w.workout_date, workout_id: w.workout_id, run_score: w.run_score });
        }
        rows.sort(byDate);
        return rows.map((r) => ({ workout_id: r.workout_id, run_score: r.run_score }));
      }
      case 'list_workout_daily_pars': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const rows = [];
        for (const w of workouts.values()) {
          if (w.username !== user.name || w.daily_par_reached === null) continue;
          rows.push({ at: w.workout_date, workout_id: w.workout_id, daily_par_reached: w.daily_par_reached });
        }
        rows.sort(byDate);
        return rows.map((r) => ({ workout_id: r.workout_id, daily_par_reached: r.daily_par_reached }));
      }
      case 'list_workout_kois': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const rows = [];
        for (const w of workouts.values()) {
          if (w.username !== user.name || w.koi_landed === null) continue;
          rows.push({
            at: w.workout_date,
            workout_id: w.workout_id,
            koi_landed: w.koi_landed,
            koi_count: w.koi_count === null ? (w.koi_landed === true ? 1 : null) : w.koi_count
          });
        }
        rows.sort(byDate);
        return rows.map((r) => ({
          workout_id: r.workout_id,
          koi_landed: r.koi_landed,
          koi_count: r.koi_count
        }));
      }
      case 'log_rawdata': {
        // Two overloads. PostgREST picks the one whose parameters the body
        // has: the old two-argument form (no token) is a no-op that still
        // answers 'ok', so the builds that never sent a token keep working.
        if (body.token === undefined) return [{ status: 'ok' }];
        if (body.token === null || body.data === null || body.data === undefined) {
          return [{ status: 'error' }];
        }
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error' }];
        if (String(body.data).length > MAX_RAW_BYTES) return [{ status: 'error' }];
        rawdata.push({ username: user.name, date: body.date === undefined ? null : body.date, data: String(body.data) });
        return [{ status: 'ok' }];
      }
      case 'log_capture': {
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', error: 'Invalid or expired token' }];
        const chunk = body.chunk;
        if (body.session_id === null || body.session_id === undefined ||
            !SESSION_RE.test(String(body.session_id)) ||
            body.seq === null || body.seq === undefined ||
            !Number.isInteger(Number(body.seq)) || Number(body.seq) < 0 ||
            !isObject(chunk) ||
            !Array.isArray(chunk.frames) ||
            !Array.isArray(chunk.events) ||
            typeof chunk.t0 !== 'number') {
          return [{ status: 'error', error: 'Malformed capture chunk' }];
        }
        if (Buffer.byteLength(jsonbText(chunk), 'utf8') > MAX_CHUNK_BYTES) {
          return [{ status: 'error', error: 'Capture chunk too large' }];
        }
        if (chunk.frames.length > MAX_CHUNK_RECORDS || chunk.events.length > MAX_CHUNK_RECORDS) {
          return [{ status: 'error', error: 'Too many records' }];
        }
        const key = user.name + '/' + body.session_id + '/' + body.seq;
        if (!captures.has(key)) {
          captures.set(key, {
            key: key,
            chunk: chunk,
            username: user.name,
            sessionId: String(body.session_id),
            seq: Number(body.seq),
            receivedAt: clock.now(),
            order: captures.size
          });
        }
        return [{ status: 'success', error: null }];
      }
      case 'list_captures': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const groups = new Map();
        for (const c of captures.values()) {
          if (c.username !== user.name) continue;
          let g = groups.get(c.sessionId);
          if (!g) {
            g = { capture_id: c.sessionId, parts: 0, frames: 0, events: 0, t0: null, last: 0, order: 0,
                  app_version: null, game_mode: null };
            groups.set(c.sessionId, g);
          }
          g.parts += 1;
          g.frames += c.chunk.frames.length;
          g.events += c.chunk.events.length;
          if (typeof c.chunk.t0 === 'number' && (g.t0 === null || c.chunk.t0 < g.t0)) g.t0 = c.chunk.t0;
          if (c.receivedAt >= g.last) { g.last = c.receivedAt; g.order = c.order; }
          // max(payload -> 'meta' ->> 'appVersion') over the parts.
          const meta = c.chunk.meta;
          if (isObject(meta)) {
            const v = meta.appVersion;
            if (v !== null && v !== undefined && (g.app_version === null || String(v) > g.app_version)) {
              g.app_version = String(v);
            }
            const m = meta.gameMode;
            if (m !== null && m !== undefined && (g.game_mode === null || String(m) > g.game_mode)) {
              g.game_mode = String(m);
            }
          }
        }
        // ORDER BY max(c.received_at) DESC: the newest capture first.
        const rows = [...groups.values()].sort((a, b) => (b.last - a.last || b.order - a.order));
        return rows.slice(0, MAX_CAPTURES).map((g) => ({
          capture_id: g.capture_id,
          started_at: iso(g.t0 === null ? g.last : g.t0),
          parts: g.parts,
          frames: g.frames,
          events: g.events,
          last_received: iso(g.last),
          app_version: g.app_version,
          game_mode: g.game_mode
        }));
      }
      case 'get_capture': {
        const user = userOfToken(body.token);
        if (!user) return [];
        const rows = [];
        for (const c of captures.values()) {
          if (c.username !== user.name || c.sessionId !== String(body.session_id)) continue;
          rows.push({ part: c.seq, payload: c.chunk });
        }
        rows.sort((a, b) => a.part - b.part);
        return rows;
      }
      case 'request_password_reset': {
        if (body.email === null || body.email === undefined) {
          return [{ status: 'error', error: 'Missing email' }];
        }
        const mail = String(body.email).trim().toLowerCase();
        const user = findByEmail(mail);
        // Silent success: the answer does not say whether it is registered.
        if (!user || !user.active) return [{ status: 'success', error: null }];
        for (const [t, v] of [...resets]) if (v.name === user.name) resets.delete(t);
        const token = newToken();
        resets.set(token, { name: user.name, expires: clock.now() + RESET_HOURS * 3600000 });
        emails.push({ to: mail, subject: 'Reset your XEsync Rowing password', body: resetEmail(user.name, token) });
        return [{ status: 'success', error: null }];
      }
      case 'reset_password_with_token': {
        if (body.token === null || body.token === undefined ||
            body.new_password === null || body.new_password === undefined) {
          return [{ status: 'error', error: 'Missing token or password' }];
        }
        if (String(body.new_password).length < 8) {
          return [{ status: 'error', error: 'Password must be at least 8 characters' }];
        }
        const r = resets.get(String(body.token));
        if (!r) return [{ status: 'error', error: 'Invalid or already-used token' }];
        if (r.expires <= clock.now()) {
          resets.delete(String(body.token));
          return [{ status: 'error', error: 'Token expired — request a new one' }];
        }
        const user = findUser(r.name);
        resets.delete(String(body.token));
        if (user) {
          user.password = String(body.new_password);
          // The session is cut: the next login is needed.
          user.token = null;
          for (const [t, v] of [...tokens]) if (v.name === user.name) tokens.delete(t);
        }
        return [{ status: 'success', error: null }];
      }
      case 'change_password': {
        if (body.token === null || body.token === undefined ||
            body.old_password === null || body.old_password === undefined ||
            body.new_password === null || body.new_password === undefined) {
          return [{ status: 'error', error: 'Missing fields' }];
        }
        if (String(body.new_password).length < 8) {
          return [{ status: 'error', error: 'New password must be at least 8 characters' }];
        }
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', error: 'Invalid or expired token' }];
        if (user.password !== String(body.old_password)) {
          return [{ status: 'error', error: 'Current password is incorrect' }];
        }
        user.password = String(body.new_password);
        // The session stays: the rower does not have to log in again.
        return [{ status: 'success', error: null }];
      }
      case 'delete_account': {
        if (body.token === null || body.token === undefined ||
            body.password === null || body.password === undefined) {
          return [{ status: 'error', error: 'Missing fields' }];
        }
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', error: 'Invalid or expired token' }];
        if (user.password !== String(body.password)) {
          return [{ status: 'error', error: 'Password is incorrect' }];
        }
        // ON DELETE CASCADE: the workouts, the strokes, the captures, the
        // pending links and the token all go with the account.
        for (const [id, w] of [...workouts]) if (w.username === user.name) workouts.delete(id);
        for (const [k, c] of [...captures]) if (c.username === user.name) captures.delete(k);
        for (const [t, v] of [...tokens]) if (v.name === user.name) tokens.delete(t);
        for (const [t, v] of [...verifications]) if (v.name === user.name) verifications.delete(t);
        for (const [t, v] of [...resets]) if (v.name === user.name) resets.delete(t);
        users.delete(user.name.toLowerCase());
        return [{ status: 'success', error: null }];
      }
      case 'delete_workout': {
        if (body.token === null || body.token === undefined ||
            body.workout === null || body.workout === undefined) {
          return [{ status: 'error', error: 'Missing fields' }];
        }
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', error: 'Invalid or expired token' }];
        const w = workouts.get(String(body.workout));
        if (!w || w.username !== user.name) return [{ status: 'error', error: 'Workout not found' }];
        workouts.delete(String(body.workout));
        return [{ status: 'success', error: null }];
      }
      case 'export_account': {
        const user = userOfToken(body.token);
        if (!user) return [{ status: 'error', data: null, error: 'Invalid or expired token' }];
        const rows = [];
        for (const w of workouts.values()) if (w.username === user.name) rows.push(w);
        rows.sort((a, b) => (a.workout_date < b.workout_date ? 1 : a.workout_date > b.workout_date ? -1 : 0));
        const data = {
          exported_at: iso(clock.now()),
          account: {
            username: user.name,
            email: user.email,
            email_verified: user.verified,
            created_at: iso(user.createdAt),
            last_connection: user.lastConnection === null ? null : iso(user.lastConnection)
          },
          workouts: rows.map((w) => Object.assign(summaryRow(w), { samples: samplesOf(w) }))
        };
        return [{ status: 'success', data: data, error: null }];
      }
      default:
        return [{ status: 'error', error: 'Unknown function ' + name }];
    }
  }

  function fetch(url, init) {
    // The app's base URL ends in /api (config.js), PostgREST is behind it.
    const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '').replace(/^\/api(?=\/|$)/, '') || '/';
    let body = {};
    if (init && init.body) { try { body = JSON.parse(init.body); } catch (e) { body = {}; } }
    const call = { path: path, body: body, at: clock.now() };
    calls.push(call);
    const fault = faults.get(path) || faults.get('*');
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (fn, arg) => { if (settled) return; settled = true; fn(arg); };
      const signal = init && init.signal;
      if (signal) {
        if (signal.aborted) { settle(reject, abortError()); return; }
        signal.addEventListener('abort', () => settle(reject, abortError()));
      }
      if (fault && fault.mode === 'never') return;
      const delay = fault && fault.delayMs !== undefined ? fault.delayMs
                  : (opts.latencyMs === undefined ? 25 : opts.latencyMs);
      clock.setTimeout(() => {
        if (fault && fault.mode === 'network') { call.answer = 'network error'; settle(reject, new TypeError('Failed to fetch')); return; }
        if (fault && fault.mode === 'http') { call.answer = 'HTTP ' + (fault.status || 500); settle(resolve, response(fault.status || 500, null)); return; }
        if (fault && fault.mode === 'badJson') {
          call.answer = 'bad json';
          settle(resolve, { ok: true, status: 200, json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')) });
          return;
        }
        if (fault && fault.mode === 'rows') { call.answer = fault.rows; settle(resolve, response(200, fault.rows)); return; }
        let out;
        try { out = handle(path, body); } catch (e) { out = [{ status: 'error', error: 'Failed to process request' }]; }
        call.answer = out;
        settle(resolve, response(200, out));
      }, delay);
    });
  }

  return {
    fetch: fetch,
    calls: calls,
    // -- what the simulation sets up ----------------------------------
    // The account exists and can log in: that is all this does.
    addUser(username, password, extra) {
      extra = extra || {};
      const name = String(username).trim();
      const old = users.get(name.toLowerCase());
      makeUser(name, {
        password: password,
        email: extra.email !== undefined ? extra.email : (old ? old.email : null),
        verified: extra.verified !== undefined ? extra.verified : (old ? old.verified : false),
        active: extra.active !== undefined ? extra.active : true
      });
    },
    // A token issued without a login: the phone already had one.
    issueToken(username) {
      const token = newToken();
      const u = findUser(username);
      if (u) { u.token = token; u.lastConnection = clock.now(); }
      tokens.set(token, { name: u ? u.name : String(username), expires: clock.now() + TOKEN_DAYS * 86400000 });
      return token;
    },
    fault(path, spec) { faults.set(path, spec); },
    clearFaults() { faults.clear(); },
    expireToken(token) {
      const t = tokens.get(String(token));
      if (t) {
        const u = findUser(t.name);
        if (u && u.token === String(token)) u.token = null;
      }
      tokens.delete(String(token));
    },
    tokenOf(username) {
      const u = findUser(username);
      if (u && u.token && tokens.has(u.token)) return u.token;
      for (const [t, v] of tokens) if (v.name === username) return t;
      return null;
    },
    workoutsOf(username) {
      const u = findUser(username);
      const name = u ? u.name : String(username);
      return [...workouts.values()].filter((x) => x.username === name);
    },
    captures: () => [...captures.entries()].map(([key, c]) => ({ key: key, chunk: c.chunk })),
    captureCount: () => captures.size,
    // -- the new routes need a way to look at what the server kept ----
    emails: () => emails.map((e) => Object.assign({}, e)),
    verificationToken: (username) => pendingToken(verifications, username),
    resetToken: (username) => pendingToken(resets, username),
    userOf: (username) => {
      const u = findUser(username);
      if (!u) return null;
      return { username: u.name, email: u.email, verified: u.verified, active: u.active };
    },
    rawdata: () => rawdata.slice(),
    MAX_SAMPLES: MAX_SAMPLES,
    MAX_BYTES: MAX_BYTES
  };
}

module.exports = { makeServer };
