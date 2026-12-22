/* 냉장고지기 서비스 워커 — 앱 파일을 캐시해 오프라인에서도 열리게 합니다. */
var CACHE = 'fridge-keeper-v178';
var ASSETS = [
  './',
  './index.html',
  './src/styles.css',
  './src/core.js',
  './src/data.js',
  './src/app.js',
  './manifest.webmanifest',
  './icons/icon.svg'
];

self.addEventListener('install', function (event) {
  // 브라우저에 남은 옛 파일이 아니라 서버에서 새로 받아 담습니다.
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// 네트워크를 먼저 쓰고, 연결이 없을 때만 캐시로 엽니다. 업데이트가 바로 반영됩니다.
var SHARE_CACHE = 'fridge-share';

// 휴대폰 '공유' 메뉴로 받은 글·캡처(Web Share Target): 잠깐 담아 두고 앱을 열어 읽게 합니다.
function takeShare(event) {
  event.respondWith(event.request.formData().then(function (form) {
    var text = ['title', 'text', 'url'].map(function (k) { return String(form.get(k) || '').trim(); })
      .filter(function (v, i, arr) { return v && arr.indexOf(v) === i; }).join('\n');
    var files = form.getAll('images').filter(function (f) { return f && f.size && /^image\//.test(f.type); }).slice(0, 5);
    return caches.delete(SHARE_CACHE).then(function () { return caches.open(SHARE_CACHE); }).then(function (cache) {
      var puts = [cache.put('./shared/text', new Response(text, { headers: { 'content-type': 'text/plain;charset=utf-8' } }))];
      files.forEach(function (f, i) { puts.push(cache.put('./shared/image-' + i, new Response(f, { headers: { 'content-type': f.type } }))); });
      return Promise.all(puts);
    }).then(function () { return Response.redirect('./#shared', 303); });
  }).catch(function () { return Response.redirect('./#import', 303); }));
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) { takeShare(event); return; }
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var sameOrigin = url.origin === self.location.origin;
  var isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;
  event.respondWith(
    // 같은 사이트 파일은 매번 서버에 바뀌었는지 물어봅니다(브라우저 캐시 10분을 건너뜀).
    fetch(sameOrigin ? new Request(req, { cache: 'no-cache' }) : req).then(function (res) {
      if (res && (res.ok || res.type === 'opaque')) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: sameOrigin }).then(function (hit) {
        if (hit) return hit;
        return req.mode === 'navigate' ? caches.match('./index.html') : Response.error();
      });
    })
  );
});
