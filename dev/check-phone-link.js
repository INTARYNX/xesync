'use strict';
// =====================================================================
// check-phone-link.js - le téléphone joint-il encore le serveur local ?
//
// Le build capture pointe vers une adresse en dur (l'IP du PC sur le
// reseau local). Si cette IP change, le telephone ne trouve plus le
// serveur : l'app marche toujours (elle rame, la carpe avec), mais elle
// ne se connecte plus et la capture de la seance n'arrive pas.
//
// Ce script repond a la question en une commande :
//
//   node dev/check-phone-link.js
//
// Il dit, dans l'ordre :
//   - l'IP du PC sur le reseau local, et si elle est bien celle du build ;
//   - si la redirection Windows (portproxy) ecoute bien sur cette IP ;
//   - si le serveur local repond dessus ;
//   - si le telephone, lui, joint le serveur.
//
// Sortie: 0 si tout est bon, 1 sinon.
// =====================================================================

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.join(__dirname, '..');
const ADB = path.join(ROOT, 'capacitor', '.platform-tools-win', 'adb.exe');
const PORT = 3001;

function ps(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8' }).trim();
  } catch (e) {
    return '';
  }
}

// L'IP du PC : celle de l'interface qui porte la route par defaut.
function lanIp() {
  const out = ps('powershell', ['-NoProfile', '-Command',
    "(Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Sort-Object RouteMetric | " +
    "Select-Object -First 1 | Get-NetIPAddress -AddressFamily IPv4 | " +
    "Select-Object -First 1).IPAddress"]);
  return out.split(/\s+/).filter(Boolean).pop() || '';
}

// L'adresse que le build embarque (capacitor/www/config.js).
function builtUrl() {
  const fs = require('node:fs');
  const p = path.join(ROOT, 'capacitor', 'www', 'config.js');
  if (!fs.existsSync(p)) return '';
  const m = fs.readFileSync(p, 'utf8').match(/apiBaseUrl:\s*'([^']+)'/);
  return m ? m[1] : '';
}

// Les redirections Windows : "192.168.68.50 3001  127.0.0.1 3001".
function portproxies() {
  const out = ps('netsh', ['interface', 'portproxy', 'show', 'all']);
  const rows = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/);
    if (m) rows.push({ listen: m[1], port: Number(m[2]), to: m[3], toPort: Number(m[4]) });
  }
  return rows;
}

// Le serveur local repond-il sur cette IP ?
function httpOk(host, port) {
  return new Promise((resolve) => {
    const req = require('node:http').get(
      { host, port, path: '/home.html', timeout: 4000 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Le telephone joint-il le serveur ?
function tcpOk(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 4000 });
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

(async () => {
  const ip = lanIp();
  const built = builtUrl();
  const builtHost = (built.match(/https?:\/\/([\d.]+)/) || [])[1] || '';
  const rules = portproxies();
  const mine = rules.filter(r => r.listen === ip && r.port === PORT);
  const serverOk = ip ? await httpOk(ip, PORT) : false;
  const phone = ps(ADB, ['devices']).split(/\r?\n/).slice(1)
    .map(l => l.trim().split(/\s+/)[0]).filter(Boolean)[0] || '';
  const phoneIp = phone ? ps(ADB, ['shell', 'ip', '-f', 'inet', 'addr', 'show', 'wlan0'])
    .match(/inet\s+([\d.]+)/).pop() : '';
  const phoneOk = (phone && ip) ? await tcpOk(ip, PORT) : false;

  const ok = ip && builtHost === ip && mine.length > 0 && serverOk;
  console.log('IP du PC sur le reseau local :', ip || '(introuvable)');
  console.log('adresse embarquee dans le build :', built || '(aucune)');
  console.log('redirection Windows sur ' + ip + ':' + PORT + ' :',
    mine.length ? 'oui -> ' + mine[0].to + ':' + mine[0].toPort : 'NON');
  console.log('serveur local sur cette IP :', serverOk ? 'repond' : 'NE REPOND PAS');
  console.log('telephone' + (phone ? ' (' + phone + ', ' + (phoneIp || '?') + ')' : ' (pas en USB)') + ' :',
    !phone ? 'non teste (telephone pas branche en USB)'
            : (phoneOk ? 'joint le serveur' : 'NE JOINT PAS le serveur'));
  if (!ok) {
    console.log('\nA faire (PowerShell admin) :');
    if (builtHost !== ip) {
      console.log('  - le build pointe sur ' + (builtHost || 'rien') + ' et le PC est en ' + ip +
        ' : rebuild avec -ApiBaseUrl http://' + ip + ':' + PORT);
    }
    if (!mine.length) {
      console.log('  - netsh interface portproxy add v4tov4 listenaddress=' + ip +
        ' listenport=' + PORT + ' connectaddress=127.0.0.1 connectport=' + PORT);
    }
    if (!serverOk) {
      console.log('  - podman compose -f dev/docker-compose.yml up -d');
    }
  } else {
    console.log('\nTout est en place.');
  }
  process.exit(ok ? 0 : 1);
})();
