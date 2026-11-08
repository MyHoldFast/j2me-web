/* ============================================================================
 * PWA Service Worker（站点根 scope，覆盖启动器 /app/ 与玩法页 main/maopao）
 *
 * 策略：
 *  - 页面导航 / JSON 接口：network-first（保证更新及时），失败回退缓存
 *  - 静态资源（js/wasm/png/mrp/jar/uc2/css/音频）：cache-first + 运行时缓存
 *    —— 玩过的游戏自动离线可玩，没玩过的不预取（664 个全缓存会爆配额）
 *  - 版本化 CACHE，activate 时清旧
 * ==========================================================================*/
var CACHE = 'revival-v1';
var SHELL = ['/', '/app/', '/app/manifest.webmanifest', '/app/icon-192.png', '/app/icon-512.png', '/app/icon-180.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

var STATIC_RE = /\.(js|mjs|wasm|png|jpg|gif|svg|ico|css|mrp|jar|uc2|ext|mid|midi|mp3|wav|amr|json)(\?|$)/i;

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // 页面导航：network-first，离线回退缓存（启动器与玩法页 HTML）
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('/app/');
        });
      })
    );
    return;
  }

  // JSON 接口（/__jars、hall manifest）：network-first，失败回缓存
  if (url.pathname === '/__jars' || (STATIC_RE.test(url.pathname) && /\.json$/i.test(url.pathname))) {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  // 其余静态资源：cache-first + 运行时入缓存
  if (STATIC_RE.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res.ok && res.type === 'basic') {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        });
      })
    );
  }
});
