"""The files that make the site installable are public; nothing else becomes public."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from test_launch_fixes import ApiTestCase


class PwaTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        (root / "icons").mkdir()
        (root / "index.html").write_text("<div id=\"root\"></div>", encoding="utf-8")
        (root / "manifest.webmanifest").write_text(
            json.dumps({"name": "CutSmart", "start_url": "/dashboard"}), encoding="utf-8")
        (root / "sw.js").write_text("self.addEventListener('fetch', () => {});", encoding="utf-8")
        (root / "icons" / "icon-192.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        (root / "secret.txt").write_text("private", encoding="utf-8")
        frontend = patch.object(self.api, "FRONTEND_DIR", root)
        frontend.start()
        self.addCleanup(frontend.stop)

    def get(self, path):
        response = self.client.get(path)
        self.addCleanup(response.close)
        return response

    def test_serves_manifest_and_icons(self):
        manifest = self.get("/manifest.webmanifest")
        self.assertEqual(manifest.status_code, 200)
        self.assertEqual(manifest.mimetype, "application/manifest+json")
        self.assertEqual(json.loads(manifest.data)["start_url"], "/dashboard")

        icon = self.get("/icons/icon-192.png")
        self.assertEqual(icon.status_code, 200)
        self.assertEqual(icon.mimetype, "image/png")

    def test_service_worker_not_cached(self):
        response = self.get("/sw.js")
        self.assertEqual(response.status_code, 200)
        # Browsers refuse a service worker that is not served as JavaScript.
        self.assertEqual(response.mimetype, "text/javascript")
        self.assertIn("no-cache", response.headers["Cache-Control"])

    def test_unknown_public_path_still_404(self):
        for path in ("/secret.txt", "/icons/../app.py", "/icons/../secret.txt",
                     "/icons/%2e%2e/secret.txt", "/icons/missing.png", "/icons/"):
            with self.subTest(path=path):
                self.assertEqual(self.get(path).status_code, 404)


# Runs the real sw.js in Node with an in-memory cache. Saving index.html is slow here, so that two
# updates that are not kept apart always overlap.
SERVICE_WORKER_CHECK = """
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const source = fs.readFileSync(process.argv[1], "utf8");
const page = (name) => new Response(`<script src="/assets/${name}.js"></script>`);

function browser(withLocks) {
  const stored = new Map(), offline = new Set();
  const cache = {
    match: async (key) => stored.get(key)?.clone(),
    addAll: async (paths) => {
      if (paths.some((path) => offline.has(path))) throw new Error("download failed");
      paths.forEach((path) => stored.set(path, new Response("")));
    },
    put: async (key, response) => {
      stored.set(key, response);
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
    keys: async () => [...stored.keys()].map((path) => ({ url: "https://test" + path })),
    delete: async (request) => stored.delete(new URL(request.url).pathname),
  };
  let queue = Promise.resolve();
  const locks = { request: (name, run) => (queue = queue.then(run, run)) };
  const worker = () => {
    const context = vm.createContext({
      URL, Response, self: { addEventListener() {} }, caches: { open: async () => cache },
      navigator: withLocks ? { locks } : {},
    });
    vm.runInContext(source, context);
    return context;
  };
  const check = async (expected) => {
    const html = await stored.get("/index.html").clone().text();
    assert.deepStrictEqual(html.match(/assets.(\\w+)/)[1], expected);
    assert.deepStrictEqual([...stored.keys()].sort(), [`/assets/${expected}.js`, "/index.html"]);
  };
  return { worker, check, offline };
}

(async () => {
  // Two page loads in one worker, then a new worker installing next to the active one.
  for (const [withLocks, workers] of [[false, 1], [true, 1], [true, 2]]) {
    const { worker, check, offline } = browser(withLocks);
    const first = worker(), second = workers === 2 ? worker() : first;
    await first.saveShell(page("old"));
    await Promise.all([first.saveShell(page("A")), second.saveShell(page("B"))]);
    await check("B");
    // A failed download keeps the good copy and does not block the next update.
    offline.add("/assets/C.js");
    await assert.rejects(first.saveShell(page("C")));
    await check("B");
    await first.saveShell(page("D"));
    await check("D");
  }
})().catch((error) => { console.error(error); process.exit(1); });
"""


class ServiceWorkerTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node.js is not installed")
    def test_overlapping_updates_keep_the_offline_page_complete(self):
        worker = Path(__file__).resolve().parents[1] / "frontend" / "public" / "sw.js"
        result = subprocess.run([shutil.which("node"), "-e", SERVICE_WORKER_CHECK, str(worker)],
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
