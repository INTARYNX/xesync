// config.js as the dev stack's web server hands it to the pages it serves
// (home.html, analytics.html). Production's version points at
// https://xesync.intarynx.com/api; here the API sits under the same address as
// the pages (dev/nginx.conf proxies /rpc/ to PostgREST), so the base is empty
// and a request goes to the origin the page came from - whatever address the
// phone or the browser reached this server at.
//
// This is NOT the config the app itself runs on: the app's config.js is the
// repo root's, which capacitor/build-capacitor.ps1 -Capture patches.
var XESYNC_CONFIG = {
  apiBaseUrl: ''
};
