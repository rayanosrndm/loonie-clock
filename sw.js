/* Loonie without internet.
   This keeps a copy of the clock and its lettering on this computer, so the page opens even when the internet is out.
   With internet you always get the newest version, and the copy is refreshed along the way. It has to sit in the same
   folder as web-clock.html. */
'use strict';

const PAGE = new URL('web-clock.html', self.location.href).href, HOME = new URL('./', self.location.href).href;
const SAVED = 'loonie-page-1', LETTERS = 'loonie-letters-1';
const isLetters = url => /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//.test(url);

// The newest page, but only a real one: not an error, and not some Wi-Fi's sign-in page. It's saved whole before it's shown.
async function newest() {
  const r = await fetch(PAGE, {cache: 'no-cache', signal: AbortSignal.timeout(30000)});
  if (!r.ok || r.redirected || !/text\/html/.test(r.headers.get('content-type') || '')) throw new Error('No page: ' + r.status);
  const copy = r.clone();
  try { await (await caches.open(SAVED)).put(PAGE, copy); } catch (e) {}
  return r;
}
const saved = async () => (await caches.open(SAVED)).match(PAGE);

async function letters(url) {
  const c = await caches.open(LETTERS), have = await c.match(url, {ignoreVary: true});
  if (have) return have;
  const r = await fetch(url, {mode: 'cors', credentials: 'omit'});
  if (r.ok) try { await c.put(url, r.clone()); } catch (e) {}
  return r;
}

self.addEventListener('install', e => e.waitUntil(newest().then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('loonie-') && k !== SAVED && k !== LETTERS) await caches.delete(k);
  await self.clients.claim();
  // Not waited for: a page can only open through here once this is done.
  tellOpen().catch(() => {});
})()));

/* A clock that's already open may be an older one. It updates itself at a quiet moment, so it only gets a word. One from
   before it could do that doesn't answer, and gets the new page from here. */
async function tellOpen() {
  const open = (await self.clients.matchAll({type: 'window'})).filter(c => [PAGE, HOME].includes(c.url.split(/[?#]/)[0]));
  await Promise.all(open.map(async c => {
    const knows = await new Promise(go => {
      const m = new MessageChannel();
      m.port1.onmessage = () => go(true);
      setTimeout(go, 5000, false);
      c.postMessage({look: true}, [m.port2]);
    });
    if (!knows) await c.navigate(c.url.split('#')[0]);
  }));
}

self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET') return;
  const at = q.url.split(/[?#]/)[0];
  if (q.mode === 'navigate' && (at === PAGE || at === HOME)) {
    const fresh = newest();
    e.waitUntil(fresh.catch(() => {}));
    e.respondWith((async () => {
      const copy = await saved();
      if (!copy) return fresh.catch(() => fetch(q));
      // A slow or dead connection gets three and a half seconds. After that the saved copy opens.
      const soon = new Promise(go => setTimeout(go, 3500, null));
      return (await Promise.race([fresh.catch(() => null), soon])) || copy;
    })());
  } else if (isLetters(q.url)) e.respondWith(letters(q.url));
});

// The clock says which style sheets its lettering comes from, and asks whether everything is saved. This also gets the
// letters named in there, because on the very first visit they loaded before this was running.
self.addEventListener('message', e => {
  const list = e.data && Array.isArray(e.data.keep) ? e.data.keep.filter(isLetters).slice(0, 5) : null;
  if (!list) return;
  e.waitUntil((async () => {
    for (const u of list) try {
      const css = await (await letters(u)).text();
      await Promise.all([...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g) || [])].slice(0, 20).map(letters));
    } catch (err) {}
    let copy = await saved();
    if (!copy) try { await newest(); copy = await saved(); } catch (err) {}
    if (e.ports[0]) e.ports[0].postMessage({saved: !!copy});
  })());
});
