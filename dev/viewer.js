#!/usr/bin/env node
// =====================================================================
// dev/viewer.js - watch a captured session in your own browser, in real time.
//
//   node dev/viewer.js                         # the latest capture, opens Chrome
//   node dev/viewer.js captures/<id>.json      # a given one
//   node dev/viewer.js --no-open --port 4192   # just serve it
//
// It builds the app (the real scene, webgl), puts the capture next to the viewer
// page (dev/viewer.html) and serves both. The page does to the app what the
// session did, at the pace it happened, on the real clock and this machine's GPU:
// so what you see is what the scene does - smooth, or not. Needs the dev stack up
// (the app logs in to it as test / test): podman compose -f dev/docker-compose.yml up -d
//
// It is for LOOKING. dev/replay_capture.js is the deterministic one (decisions,
// screenshots); this does not check anything, and nothing is saved anywhere.
//
// Ctrl+C stops it.
// =====================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { build } = require('../tests/e2e/build-app');

const ROOT = path.join(__dirname, '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function latestCapture() {
  const dir = path.join(ROOT, 'captures');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => /^cap_.*\.json$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  return files.length ? path.join(dir, files[0].f) : null;
}

async function main() {
  const file = process.argv.slice(2).find((a) => a.endsWith('.json')) || latestCapture();
  if (!file) throw new Error('no capture: run node dev/fetch_capture.js --latest first');
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cap.format !== 'xesync-capture/1') throw new Error('not a capture file: ' + file);

  const port = arg('--port', '4192');
  const outDir = path.join(ROOT, 'tests', 'e2e', '.build', 'viewer');
  // The dev server: the app logs in to it, as in a capture build.
  build('http://localhost:3001', outDir, 'about:blank', 'webgl', false);
  fs.copyFileSync(path.join(__dirname, 'viewer.html'), path.join(outDir, 'viewer.html'));
  fs.writeFileSync(path.join(outDir, 'capture.json'), JSON.stringify(cap));

  const server = spawn(process.execPath, [path.join(ROOT, 'tests', 'e2e', 'static-server.js')],
    { env: Object.assign({}, process.env, { PORT: port, BUILD_DIR: outDir }), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
  });
  const stop = () => { server.kill(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  const url = `http://localhost:${port}/viewer.html`;
  console.log(`capture ${cap.capture} (${(cap.events.length)} events, ${cap.frames.length} frames)`);
  console.log('viewer: ' + url);
  if (!process.argv.includes('--no-open')) {
    // Chrome, which draws on the GPU; the default browser if there is none.
    const opened = spawn('cmd', ['/c', 'start', '', 'chrome', url], { detached: true, stdio: 'ignore' });
    opened.on('error', () => {});
    opened.unref();
  }
  console.log('Ctrl+C to stop.');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
