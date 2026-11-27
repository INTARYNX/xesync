#!/usr/bin/env node
// =====================================================================
// dev/fetch_capture.js - brings a capture back from the server.
//
// A capture build (capacitor/build-capacitor.ps1 -Capture) uploads what
// the rower sends, in chunks, to /rpc/log_capture. This puts the chunks
// back together into one file a replay can read (dev/replay_capture.js):
//
//   node dev/fetch_capture.js --list
//   node dev/fetch_capture.js --latest
//   node dev/fetch_capture.js cap_20261127_153012_k3f9
//
// It writes captures/<id>.json and prints what is in it - the koi's
// events included, which is the quickest way to see what the session did.
//
// By default it reads the dev database straight through its container
// (podman exec dev-db-1 ...), as the admin, with NO login: the phone is logged
// in as the fixture user (dev/db-init/70-seed.sql), an account has one token,
// and any login would log the phone out mid-session. --rpc reads through the
// API instead, as that user (--user/--pass, XESYNC_USER/XESYNC_PASS; the server
// with --api / DEV_POSTGREST_URL) - for a server that is not the local stack -
// and it does log in. --container names a different database container.
//
// The file:   { format: 'xesync-capture/1', capture, t0, meta, parts, missing,
//               frames: [[dt, csv|null, 'first'|'dup'?], ...],
//               events: [[dt, name, data?], ...] }
// dt is milliseconds since t0, t0 the epoch ms of the first record.
// =====================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FORMAT = 'xesync-capture/1';

async function rpc(api, name, body) {
  const r = await fetch(api + '/rpc/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(name + ': HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

async function login(api, user, pass) {
  const rows = await rpc(api, 'login', { username: user, password: pass });
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row || row.status !== 'success') throw new Error('login failed: ' + (row && row.error));
  return row.token;
}

// The chunks of one capture, in any order, back into one capture. A chunk
// that never arrived is not hidden: it is listed in `missing`, because a
// replay of a capture with a hole in it would not be the session.
function assemble(captureId, rows) {
  const parts = rows.slice().sort((a, b) => a.part - b.part);
  if (!parts.length) throw new Error('no such capture: ' + captureId);
  const have = new Set(parts.map((p) => p.part));
  const missing = [];
  for (let i = 0; i <= parts[parts.length - 1].part; i++) if (!have.has(i)) missing.push(i);
  const frames = [];
  const events = [];
  for (const p of parts) {
    for (const f of p.payload.frames) frames.push(f);
    for (const e of p.payload.events) events.push(e);
  }
  return {
    format: FORMAT,
    capture: captureId,
    t0: parts[0].payload.t0,
    meta: parts[0].payload.meta || null,
    parts: parts.length,
    missing,
    frames,
    events
  };
}

// The koi's decisions in a list of events: fish_appeared, fish_landed,
// fish_dived. A `run` event is the tick's one event (run_score.js), so the
// koi arrives either as that event itself, or riding on it as `.fish` when
// something else - a push, a tier - happened on the same tick.
function koiEvents(events) {
  const out = [];
  for (const e of events) {
    const d = e[1] === 'run' ? e[2] : null;
    if (!d) continue;
    if (d.fish) out.push([e[0], d.fish.type, d.fish]);
    else if (/^fish_/.test(d.type)) out.push([e[0], d.type, d]);
  }
  return out;
}

function summarize(cap) {
  const kinds = { live: 0, first: 0, dup: 0 };
  for (const f of cap.frames) kinds[f[2] || 'live']++;
  const last = Math.max(0, ...cap.frames.map((f) => f[0]), ...cap.events.map((e) => e[0]));
  const lines = [];
  lines.push(`capture ${cap.capture}`);
  lines.push(`  started   ${new Date(cap.t0).toISOString()}  (${(last / 1000).toFixed(1)} s)`);
  if (cap.meta) {
    const m = cap.meta;
    const bits = [m.appVersion, m.renderMode, m.screen && `${m.screen.w}x${m.screen.h}`].filter(Boolean);
    lines.push(`  build     ${bits.join(', ')}`);
  }
  lines.push(`  frames    ${kinds.live} reached the app, ${kinds.first} stale first, ${kinds.dup} duplicates dropped`);
  lines.push(`  parts     ${cap.parts}` + (cap.missing.length ? `   MISSING ${cap.missing.join(',')}` : ''));
  const keep = cap.events.filter((e) => ['session_start', 'pause', 'resume', 'mode', 'error', 'disconnected', 'reconnected'].includes(e[1]))
    .map((e) => [e[0], e[1] + (e[2] && e[1] !== 'session_start' ? ' ' + JSON.stringify(e[2]).slice(0, 120) : '')])
    .concat(koiEvents(cap.events).map((e) => [e[0], '  koi: ' + e[1]]))
    .sort((a, b) => a[0] - b[0]);
  for (const e of keep) lines.push(`  ${(e[0] / 1000).toFixed(1).padStart(8)} s  ${e[1]}`);
  return lines.join('\n');
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

// Two ways to read the captures. The default asks the dev database straight
// through its container, as the admin: no account, no login. That matters:
// the phone is logged in as the fixture user, and a login - by this tool or
// anyone - replaces that account's one token (see the API notes), which logs
// the phone out in the middle of a session. --rpc goes through the API as a
// user (for a server that is not the local stack) and pays that price.
function sqlSource(container) {
  const { execFileSync } = require('node:child_process');
  const run = (query) => JSON.parse(execFileSync('podman',
    ['exec', container, 'psql', '-U', 'postgres', '-d', 'xesync', '-tAc', query],
    { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }).trim() || '[]');
  return {
    where: 'the dev database (' + container + ')',
    list: async () => run(`select coalesce(json_agg(t order by t.last_received desc), '[]') from (
      select capture_id,
             to_timestamp(min((payload->>'t0')::numeric) / 1000.0) as started_at,
             count(*) as parts,
             sum(jsonb_array_length(payload->'frames')) as frames,
             sum(jsonb_array_length(payload->'events')) as events,
             max(received_at) as last_received,
             max(payload->'meta'->>'appVersion') as app_version,
             max(payload->'meta'->>'gameMode') as game_mode
        from xesync.capture_chunks group by capture_id) t`),
    get: async (id) => {
      // The id goes into the query text: only what an id is made of.
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('not a capture id: ' + id);
      return run(`select coalesce(json_agg(json_build_object('part', part, 'payload', payload) order by part), '[]')
                    from xesync.capture_chunks where capture_id = '${id}'`);
    }
  };
}

function rpcSource(api, user, pass) {
  let token = null;
  const auth = async () => token || (token = await login(api, user, pass));
  return {
    where: api,
    list: async () => rpc(api, 'list_captures', { token: await auth() }),
    get: async (id) => rpc(api, 'get_capture', { token: await auth(), session_id: id })
  };
}

async function main() {
  const useRpc = process.argv.includes('--rpc') || process.argv.includes('--api');
  const source = useRpc
    ? rpcSource(arg('--api', process.env.DEV_POSTGREST_URL || 'http://localhost:3001'),
        arg('--user', process.env.XESYNC_USER || 'e2e_test_user'),
        arg('--pass', process.env.XESYNC_PASS || 'E2eTestPass123!'))
    : sqlSource(arg('--container', 'dev-db-1'));
  const outDir = arg('--out', path.join(__dirname, '..', 'captures'));
  const list = await source.list();

  if (process.argv.includes('--list') || (!process.argv.includes('--latest') && !process.argv.slice(2).some((a) => a.startsWith('cap_')))) {
    if (!list.length) { console.log('no captures on ' + source.where); return; }
    for (const c of list) {
      console.log(`${c.capture_id}  ${c.started_at}  ${String(c.frames).padStart(6)} frames  ${c.parts} parts  ${c.app_version || ''} ${c.game_mode || ''}`);
    }
    return;
  }

  const id = process.argv.includes('--latest') ? (list[0] && list[0].capture_id) : process.argv.slice(2).find((a) => a.startsWith('cap_'));
  if (!id) throw new Error('no captures on ' + source.where);
  const cap = assemble(id, await source.get(id));
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, id + '.json');
  fs.writeFileSync(file, JSON.stringify(cap));
  console.log(summarize(cap));
  console.log('\nwritten: ' + file);
}

if (require.main === module) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { assemble, summarize, koiEvents, rpc, login, FORMAT };
