// Only serve a built route and explicit fixture replies. No backend or listening socket.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { importPlaywright } from "./playwright-module.mjs";

const { chromium } = await importPlaywright();
const dist = resolve(fileURLToPath(new URL("../dist/", import.meta.url)));
const origin = "https://sigil.test";
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };

export async function withDashboard({ path, width, respond, authenticated = () => true }, check) {
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.SIGIL_CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width, height: 880 }, serviceWorkers: "block" });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.routeWebSocket(/.*/, socket => socket.close());
    await page.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      const reject = () => { errors.push(req.method() + " " + url.href); return route.abort(); };
      if (url.origin !== origin) return reject();
      if (url.pathname === "/api/auth/check" && req.method() === "GET") {
        return route.fulfill({ json: { auth_required: true, authenticated: authenticated() } });
      }
      if (url.pathname.startsWith("/api/")) {
        const reply = respond(url.pathname, req);
        return reply ? route.fulfill(reply) : reject();
      }
      if (req.method() !== "GET" || (url.pathname !== path && !url.pathname.startsWith("/assets/"))) {
        return reject();
      }
      const file = resolve(dist, url.pathname === path ? "index.html" : "." + url.pathname);
      if (!file.startsWith(dist + sep)) return reject();
      return route.fulfill({ body: readFileSync(file), contentType: types[extname(file)] });
    });
    await page.goto(origin + path);
    await check(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
