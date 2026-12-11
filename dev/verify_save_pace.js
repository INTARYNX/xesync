// Proves the server takes both payload shapes: the old one (a pace on
// every sample) and the new one (no pace until it has been measured).
'use strict';

const API = process.env.XESYNC_API || 'http://localhost:3001';

async function rpc(fn, body) {
  const res = await fetch(API + '/rpc/' + fn, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const out = await res.json();
  return Array.isArray(out) ? out[0] : out;
}

(async () => {
  const login = await rpc('login', { username: 'test', password: 'test' });
  if (!login || login.status !== 'success') throw new Error('login failed: ' + JSON.stringify(login));
  const token = login.token;

  const stamp = Date.now().toString(16);
  const oldShape = {
    version: 1,
    summary: { duration: 60, distance: 240, strokes: 30, avgSpm: 24, avgPace: 150, avgWatts: 150 },
    samples: [[0, 0, 0, 24, 150, null, 150], [30, 120, 15, 24, 150, null, 150], [60, 240, 30, 24, 150, null, 150]]
  };
  const newShape = {
    version: 1,
    summary: { duration: 60, distance: 240, strokes: 30, avgSpm: 24, avgPace: 157, avgWatts: 150 },
    samples: [[0, 0, 0, 24, 150, null, null], [30, 120, 15, 24, 150, null, null], [60, 240, 30, 24, 150, null, 157]]
  };

  const a = await rpc('save_workout', { token, workout: ('workout_oldshape_' + stamp).slice(0, 40), data: oldShape });
  const b = await rpc('save_workout', { token, workout: ('workout_nullpace_' + stamp).slice(0, 40), data: newShape });
  console.log('old payload (pace everywhere):', JSON.stringify(a));
  console.log('new payload (no pace at first):', JSON.stringify(b));

  const list = await rpc('list_workouts', { token });
  const rows = (Array.isArray(list) ? list : []).filter(w => /^workout_(oldshape|nullpace)_/.test(w.workout_id));
  console.log('read back from the server:');
  for (const r of rows) console.log('  ', r.workout_id, r.distance_m + ' m', r.avg_pace_sec == null ? 'no avg pace' : r.avg_pace_sec + ' s/500m');
  if (a.status !== 'success' || b.status !== 'success') process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
