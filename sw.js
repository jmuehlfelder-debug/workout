/* Health app service worker: opens the app instantly (even with no signal).
   CHANGE THE VERSION BELOW WITH EVERY CHANGE TO ANY FILE HERE: that is what sends the update to the phone. API calls (POST to Apps Script) are never cached.
   Only files directly in /workout/ belong to this app. Sub-folders (e.g. /workout/john/)
   are other apps: the worker leaves them alone, so they can never replace this app's shell. */
var CACHE = 'wl-shell-v3';
var SHELL = ['./', './index.html', './dash.css', './dash.js', './chart.umd.min.js', './hammer.min.js', './chartjs-plugin-zoom.min.js', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var scope = new URL(self.registration.scope).pathname;          // "/workout/"
  if (url.pathname.indexOf(scope) !== 0) return;
  var rel = url.pathname.slice(scope.length);                      // "" , "index.html", "john/" ...
  if (rel.indexOf('/') !== -1) return;                             // another app's folder: hands off
  var isShell = req.mode === 'navigate' && (rel === '' || rel === 'index.html');
  if (req.mode === 'navigate' && !isShell) return;                  // e.g. opening manifest.json directly
  var key = isShell ? './index.html' : req;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(key).then(function (hit) {
      // All files come from one install, so the page and its scripts always match.
      return hit || fetch(req).then(function (res) {
        if (res && res.ok) c.put(key, res.clone());
        return res;
      });
    });
  }));
});
