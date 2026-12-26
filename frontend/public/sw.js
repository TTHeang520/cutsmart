// CutSmart service worker: lets the installed app open without a connection.
//   /api/*      never handled or stored here, so private data stays out of the cache.
//   /assets/*   cache first (Vite puts a content hash in every file name).
//   page loads  network first, with the last saved index.html as the offline fallback.
const CACHE_NAME = "cutsmart-shell-v1";
const SHELL_KEY = "/index.html";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    fetch("/", { cache: "no-cache" }).then((response) => {
      if (!isPage(response)) {
        throw new Error("The app page is not available");
      }
      return saveShell(response);
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      const outdated = names.filter((name) => name.startsWith("cutsmart-") && name !== CACHE_NAME);
      await Promise.all(outdated.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(loadPage(event));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(loadAsset(event));
  }
});

function isPage(response) {
  return response.ok && (response.headers.get("Content-Type") || "").includes("text/html");
}

async function loadPage(event) {
  try {
    const response = await fetch(event.request);

    if (isPage(response)) {
      event.waitUntil(saveShell(response.clone()).catch(() => {}));
    }

    return response;
  } catch (error) {
    const saved = await caches.match(SHELL_KEY, { cacheName: CACHE_NAME });

    if (saved) {
      return saved;
    }

    throw error;
  }
}

async function loadAsset(event) {
  const saved = await caches.match(event.request, { cacheName: CACHE_NAME });

  if (saved) {
    return saved;
  }

  const response = await fetch(event.request);

  if (response.status === 200) {
    const copy = response.clone();
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}),
    );
  }

  return response;
}

let lastSave = Promise.resolve();

// One save at a time: two page loads around a deployment could otherwise delete each other's files.
// The lock also covers a new version of this worker installing while the old one is still active.
function saveShell(response) {
  const save = () =>
    navigator.locks
      ? navigator.locks.request(CACHE_NAME, () => replaceShell(response))
      : replaceShell(response);

  lastSave = lastSave.then(save, save);
  return lastSave;
}

// Saves index.html together with the scripts and styles it needs, so the offline copy always works.
async function replaceShell(response) {
  const html = await response.clone().text();
  const needed = [...new Set(html.match(/\/assets\/[^"'\s>]+/g) || [])];

  // Not our app page (for example a notice from the hosting service): keep the last good copy.
  if (needed.length === 0) {
    return;
  }

  const cache = await caches.open(CACHE_NAME);
  const previous = await cache.match(SHELL_KEY);

  if (previous && (await previous.text()) === html) {
    return;
  }

  const missing = [];
  for (const path of needed) {
    if (!(await cache.match(path))) {
      missing.push(path);
    }
  }
  await cache.addAll(missing);
  await cache.put(SHELL_KEY, response);

  // A new version was deployed: drop the old version's files so the cache does not keep growing.
  if (previous) {
    const stored = await cache.keys();
    await Promise.all(
      stored
        .filter((request) => {
          const { pathname } = new URL(request.url);
          return pathname.startsWith("/assets/") && !needed.includes(pathname);
        })
        .map((request) => cache.delete(request)),
    );
  }
}
