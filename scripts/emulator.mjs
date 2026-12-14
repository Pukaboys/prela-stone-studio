#!/usr/bin/env node
/**
 * Emulator: runs a private copy of Jeo Stone Studio on this computer and
 * clicks through it like a customer would, looking for bugs.
 *
 *   pnpm emulator              everything (code checks + site + studio)
 *   pnpm emulator --quick      skip the code checks (typecheck, unit tests, lint)
 *   pnpm emulator --build      build the site first (use after code changes)
 *   pnpm emulator --headed     show the browser while it works
 *   pnpm emulator --keep       leave the test copy running afterwards to look around
 *
 * Safe by design:
 * - its own empty data folder (a temp folder, deleted afterwards); real data is never touched
 * - mail, payment and site settings are removed from its environment, so it cannot
 *   send email or reach POK; it never talks to jeostonestudio.com
 *
 * Result: emulator-report/index.html (every check, with screenshots) and a summary here.
 * Exit code 1 when something failed.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARGS = new Set(process.argv.slice(2));
const QUICK = ARGS.has("--quick"), BUILD = ARGS.has("--build"), HEADED = ARGS.has("--headed"), KEEP = ARGS.has("--keep");
const REPORT = path.join(ROOT, "emulator-report");
const SHOTS = path.join(REPORT, "shots");
const LANGS = ["en", "sq", "it", "de", "es", "fr", "pt", "el", "tr", "pl"];
const PUBLIC_PAGES = ["/", "/login", "/privacy", "/terms", "/cookies", "/reset", "/verify", "/share", "/studio", "/account", "/office", "/admin"];
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const USER = { name: "Emulator Test Co", email: `emulator.${Date.now()}@example.test`, password: "Emulator-Check-2026!x" };

// ───────────────────────── results ─────────────────────────
const KNOWN_MISSING = new Set(); // build files already reported once by the Build check
const results = []; // { group, name, status: pass|fail|warn|skip, notes: [], shots: [] , ms }
let current = null;
const t0all = Date.now();

async function check(group, name, fn) {
  const r = { group, name, status: "pass", notes: [], shots: [], ms: 0 };
  results.push(r);
  current = r;
  const t0 = Date.now();
  try {
    await fn(r);
  } catch (e) {
    r.status = "fail";
    r.notes.push("Error: " + String(e?.message ?? e).split("\n").slice(0, 6).join("\n"));
  }
  r.ms = Date.now() - t0;
  current = null;
  const icon = { pass: "✔", fail: "✘", warn: "!", skip: "–" }[r.status];
  console.log(`  ${icon} ${group} › ${name}${r.status === "pass" ? "" : "  (" + r.status + ")"}`);
  for (const n of r.notes.filter((n) => r.status !== "pass").slice(0, 4)) console.log("      " + n.split("\n")[0].slice(0, 160));
  return r;
}
const fail = (r, note) => { r.status = "fail"; r.notes.push(note); };
const warn = (r, note) => { if (r.status === "pass") r.status = "warn"; r.notes.push(note); };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);

async function shot(r, page, label, opts = {}) {
  const file = `${String(results.indexOf(r)).padStart(3, "0")}-${slug(r.group + " " + r.name + " " + label)}.png`;
  try {
    await page.screenshot({ path: path.join(SHOTS, file), ...opts });
    r.shots.push({ file, label });
  } catch { /* page may be gone */ }
}

// ───────────────────────── page watcher ─────────────────────────
/** Collects browser-side problems for one page: JS errors, console errors, failed requests, server errors. */
function watch(page, base) {
  const issues = [];
  const own = (u) => u.startsWith(base);
  page.on("pageerror", (e) => issues.push("JavaScript error: " + String(e.message).split("\n")[0]));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // reported precisely by the response handler below (404 file / 5xx); 4xx from APIs is expected (logged out, bad token)
    if (/^Failed to load resource: the server responded with a status of/.test(t)) return;
    issues.push("Console error: " + t.split("\n")[0].slice(0, 300));
  });
  page.on("requestfailed", (q) => {
    const f = q.failure()?.errorText ?? "";
    if (!own(q.url()) || /ERR_ABORTED|NS_BINDING_ABORTED/.test(f)) return; // navigation aborts are normal
    issues.push(`Request failed: ${q.method()} ${q.url().slice(base.length)} (${f})`);
  });
  page.on("response", (s) => {
    const u = s.url();
    if (!own(u)) return;
    if (s.status() >= 500) issues.push(`Server error ${s.status()}: ${s.request().method()} ${u.slice(base.length)}`);
    else if (s.status() === 404 && !u.includes("/api/") && !KNOWN_MISSING.has(u.slice(base.length))) issues.push(`Missing file 404: ${u.slice(base.length)}`);
  });
  page.on("request", (q) => {
    const u = q.url();
    if (/^https?:/.test(u) && !own(u) && !/fonts\.(googleapis|gstatic)\.com/.test(u))
      issues.push(`Outside request (should not happen in a private test): ${u.slice(0, 120)}`);
  });
  return {
    take() { const x = issues.splice(0); return [...new Set(x)]; },
  };
}
function report(r, w, { allowOutside = false } = {}) {
  for (const i of w.take()) {
    if (allowOutside && i.startsWith("Outside request")) continue;
    fail(r, i);
  }
}

// ───────────────────────── helpers ─────────────────────────
function freePort() {
  return new Promise((res) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
function run(cmd, args, label) {
  const t0 = Date.now();
  const p = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 << 20 });
  return { ok: p.status === 0, out: ((p.stdout ?? "") + (p.stderr ?? "")).trim(), ms: Date.now() - t0, label };
}
function newestMtime(dir) {
  let m = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) m = Math.max(m, newestMtime(p));
    else m = Math.max(m, fs.statSync(p).mtimeMs);
  }
  return m;
}
async function overflowX(page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const over = document.documentElement.scrollWidth - w;
    if (over <= 1) return null;
    const culprits = [];
    for (const el of document.querySelectorAll("body *")) {
      const b = el.getBoundingClientRect();
      if (b.right > w + 1 && b.width > 0 && getComputedStyle(el).position !== "fixed") {
        culprits.push((el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : "")).slice(0, 80));
        if (culprits.length >= 3) break;
      }
    }
    return { over, culprits };
  });
}
async function brokenImages(page) {
  return page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src).map((i) => i.src));
}
async function canvasHasPicture(locator) {
  const buf = await locator.screenshot();
  // crude: count distinct byte values in the PNG data; a blank canvas compresses to very few
  const counts = new Set();
  for (let i = 0; i < buf.length; i += 7) counts.add(buf[i]);
  return buf.length > 6000 && counts.size > 120;
}

// ───────────────────────── 1. code checks ─────────────────────────
function codeChecks() {
  if (QUICK) return;
  console.log("\nCode checks");
  for (const [label, args] of [["TypeScript types", ["run", "typecheck"]], ["Unit tests", ["test"]], ["Lint", ["run", "lint"]]]) {
    const r = { group: "Code", name: label, status: "pass", notes: [], shots: [], ms: 0 };
    results.push(r);
    const x = run("pnpm", args, label);
    r.ms = x.ms;
    if (!x.ok) {
      r.status = label === "Lint" ? "warn" : "fail";
      r.notes.push(x.out.split("\n").filter((l) => l.trim()).slice(-25).join("\n"));
    } else {
      const sum = x.out.split("\n").filter((l) => /Tests?\s+\d+|passed|problems?/.test(l)).slice(-2).join(" · ");
      if (sum) r.notes.push(sum.trim());
    }
    console.log(`  ${r.status === "pass" ? "✔" : r.status === "warn" ? "!" : "✘"} ${label} (${Math.round(x.ms / 1000)} s)`);
  }
}

// ───────────────────────── 2. server ─────────────────────────
async function startServer() {
  const server = path.join(ROOT, "dist", "standalone", "server.js");
  if (BUILD || !fs.existsSync(server)) {
    console.log("\nBuilding the site (a few minutes)…");
    const b = run("pnpm", ["run", "build"], "build");
    if (!b.ok) { console.log(b.out.split("\n").slice(-30).join("\n")); throw new Error("Build failed"); }
  } else {
    const src = Math.max(...["app", "components", "lib", "hooks"].map((d) => newestMtime(path.join(ROOT, d))));
    if (src > fs.statSync(server).mtimeMs)
      console.log("\n! The code has changed since the last build. Run with --build to test the newest code.");
  }
  await check("Build", "Every file the pages ask for exists", async (r) => {
    const man = path.join(ROOT, "dist", "server", "__vite_rsc_assets_manifest.js");
    if (!fs.existsSync(man)) return warn(r, "No asset list found in the build");
    const refs = new Set(fs.readFileSync(man, "utf8").match(/\/_next\/static\/[\w./-]+\.(js|css)/g) ?? []);
    for (const u of refs)
      if (!fs.existsSync(path.join(ROOT, "dist", "client", u))) {
        KNOWN_MISSING.add(u);
        fail(r, `The build lists ${u} but did not write it (every page that uses it gets a 404)`);
      }
    r.notes.push(`${refs.size} files checked`);
  });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "jeo-emulator-"));
  const port = await freePort();
  const env = { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOSTNAME: "127.0.0.1", NODE_ENV: "production" };
  for (const k of Object.keys(env))
    if (/^(SMTP_|POK_|MAIL_|SITE_URL$|ADMIN_EMAIL$|JEO_|LICENSE_|R2_|CLOUDFLARE_)/.test(k)) delete env[k];
  const log = fs.createWriteStream(path.join(REPORT, "server.log"));
  const proc = spawn(process.execPath, ["server.js"], { cwd: path.join(ROOT, "dist", "standalone"), env, stdio: ["ignore", "pipe", "pipe"] });
  proc.stdout.pipe(log); proc.stderr.pipe(log);
  const serverErrors = [];
  proc.stderr.on("data", (d) => serverErrors.push(String(d)));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(base + "/api/app-version")).status < 500) return { proc, base, dataDir, serverErrors }; } catch { /* starting */ }
    if (proc.exitCode !== null) throw new Error("The server stopped while starting; see emulator-report/server.log");
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The server did not start within 60 s");
}

// ───────────────────────── 3. browser checks ─────────────────────────
async function sitePages(browser, base) {
  console.log("\nWebsite pages (logged out)");
  const links = new Set();
  for (const [vname, vp] of Object.entries(VIEWPORTS)) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor });
    for (const p of PUBLIC_PAGES) {
      await check(`Pages · ${vname}`, p, async (r) => {
        const page = await ctx.newPage();
        const w = watch(page, base);
        const res = await page.goto(base + p, { waitUntil: "networkidle", timeout: 30000 });
        await page.waitForTimeout(400);
        if (!res) fail(r, "No response");
        else if (res.status() >= 500) fail(r, `HTTP ${res.status()}`);
        else if (res.status() >= 400) warn(r, `HTTP ${res.status()}`);
        if (!(await page.title()).trim()) warn(r, "The page has no title");
        const text = (await page.locator("body").innerText()).trim();
        if (text.length < 20) fail(r, "The page looks empty");
        const bad = await brokenImages(page);
        for (const b of bad) fail(r, "Broken image: " + b.replace(base, ""));
        if (vname === "mobile") {
          const o = await overflowX(page);
          if (o) warn(r, `Wider than the phone screen by ${o.over}px (${o.culprits.join(", ")})`);
        }
        if (vname === "desktop")
          for (const h of await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.href))) if (h.startsWith(base)) links.add(h.split("#")[0]);
        report(r, w);
        await shot(r, page, vname, { fullPage: vname === "mobile" });
        await page.close();
      });
    }
    await ctx.close();
  }
  await check("Pages", `Links (${links.size} found on the pages)`, async (r) => {
    for (const u of links) {
      const s = await fetch(u, { redirect: "manual" }).then((x) => x.status).catch(() => 0);
      if (s === 0 || s >= 400) fail(r, `Broken link ${u.replace(base, "")} → ${s || "no answer"}`);
    }
  });
}

async function searchAndSharing(browser, base) {
  console.log("\nSearch engines and link previews");
  await check("Search & sharing", "robots.txt, sitemap.xml and icons", async (r) => {
    for (const [u, type] of [["/robots.txt", "text/plain"], ["/sitemap.xml", "xml"], ["/favicon.ico", "image"], ["/favicon.svg", "svg"], ["/apple-touch-icon.png", "image/png"], ["/og-image.png", "image/png"]]) {
      const s = await fetch(base + u);
      if (s.status !== 200) fail(r, `${u} → ${s.status}`);
      else if (!(s.headers.get("content-type") ?? "").includes(type)) warn(r, `${u} is served as ${s.headers.get("content-type")}`);
      else r.notes.push(`${u} ✓`);
    }
    const robots = await (await fetch(base + "/robots.txt")).text();
    if (!/Sitemap:\s*https:\/\/jeostonestudio\.com\/sitemap\.xml/.test(robots)) fail(r, "robots.txt does not point to the sitemap");
    const urls = [...(await (await fetch(base + "/sitemap.xml")).text()).matchAll(/<loc>https:\/\/jeostonestudio\.com([^<]*)<\/loc>/g)].map((m) => m[1] || "/");
    for (const u of urls) {
      const s = await fetch(base + u, { redirect: "manual" });
      if (s.status !== 200) fail(r, `The sitemap lists ${u}, which answers ${s.status}`);
    }
    r.notes.push(`sitemap: ${urls.length} pages`);
  });
  await check("Search & sharing", "Link preview tags", async (r) => {
    const html = await (await fetch(base + "/")).text();
    for (const [name, re] of [["og:title", /property="og:title"/], ["og:description", /property="og:description"/], ["og:image (absolute)", /property="og:image" content="https:\/\/jeostonestudio\.com\/og-image\.png"/], ["twitter:card", /name="twitter:card" content="summary_large_image"/], ["apple-touch-icon", /rel="apple-touch-icon"/]])
      if (!re.test(html)) fail(r, `Missing ${name} on the home page`);
  });
  await check("Search & sharing", "Unknown address shows the 404 page", async (r) => {
    const page = await browser.newPage();
    const w = watch(page, base);
    const res = await page.goto(base + "/no-such-page-" + Date.now(), { waitUntil: "networkidle" });
    if (res?.status() !== 404) fail(r, `Answered ${res?.status()} instead of 404`);
    if (!(await page.getByText("Page not found").count())) fail(r, "The page-not-found text is missing");
    if (!(await page.locator('a[href="/"]').count())) fail(r, "No link back to the home page");
    for (const i of w.take()) if (!/Missing file 404: \/no-such-page/.test(i)) fail(r, i);
    await shot(r, page, "404");
    await page.close();
  });
}

async function languages(browser, base) {
  console.log("\nLanguages");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  let english = "";
  for (const lang of LANGS) {
    await check("Languages", lang, async (r) => {
      const page = await ctx.newPage();
      const w = watch(page, base);
      await page.addInitScript((l) => localStorage.setItem("jeo-lang", l), lang);
      await page.goto(base + "/", { waitUntil: "networkidle" });
      await page.waitForTimeout(800);
      const text = await page.locator("body").innerText();
      if (lang === "en") english = text;
      else {
        const a = new Set(english.split(/\s+/)), b = text.split(/\s+/).filter((x) => /\p{L}{4,}/u.test(x));
        const same = b.filter((x) => a.has(x)).length / Math.max(1, b.length);
        if (text === english) fail(r, "The page did not change language");
        else if (same > 0.6) warn(r, `About ${Math.round(same * 100)}% of the words are still the English ones`);
      }
      const o = await overflowX(page);
      if (o) warn(r, `Text makes the page wider than the phone screen by ${o.over}px (${o.culprits.join(", ")})`);
      report(r, w);
      await shot(r, page, lang);
      await page.close();
    });
  }
  await ctx.close();
}

async function security(base) {
  console.log("\nServer protection (logged out)");
  const closed = [
    ["GET", "/api/projects"], ["GET", "/api/sync"], ["GET", "/api/customers"], ["GET", "/api/stock"], ["GET", "/api/catalog"],
    ["GET", "/api/account/team"], ["GET", "/api/admin/accounts"], ["GET", "/api/admin/activity"], ["GET", "/api/admin/release"],
    ["GET", "/api/desktop/licence"], ["GET", "/api/images?id=x"], ["POST", "/api/projects"], ["POST", "/api/share"],
  ];
  await check("Security", "Private data needs a login", async (r) => {
    for (const [m, u] of closed) {
      const s = await fetch(base + u, { method: m, redirect: "manual", headers: { "content-type": "application/json" }, body: m === "POST" ? "{}" : undefined });
      const txt = s.status === 200 ? await s.text() : "";
      if (s.status === 200 && txt.replace(/\s/g, "") === '{"available":false}') r.notes.push(`${m} ${u} → 200 "not available on the website" (fine)`);
      else if (s.status === 200) fail(r, `${m} ${u} answered 200 without a login: ${txt.slice(0, 120)}`);
      else if (s.status >= 500) fail(r, `${m} ${u} crashed (${s.status})`);
      else r.notes.push(`${m} ${u} → ${s.status}`);
    }
  });
  await check("Security", "Bad input is refused cleanly (no crash)", async (r) => {
    const probes = [
      ["/api/auth/login", "not json", "application/json"],
      ["/api/auth/login", JSON.stringify({ email: "x", password: 1 }), "application/json"],
      ["/api/auth/signup", JSON.stringify({ email: "a@b", password: "1" }), "application/json"],
      ["/api/auth/forgot", JSON.stringify({ email: "nobody@example.test" }), "application/json"],
      ["/api/auth/reset", JSON.stringify({ token: "nonsense", password: "Abcdefgh12345!" }), "application/json"],
      ["/api/auth/verify", JSON.stringify({ token: "nonsense" }), "application/json"],
      ["/api/share/view", JSON.stringify({ token: "../../etc" }), "application/json"],
      ["/api/licence/activate", JSON.stringify({}), "application/json"],
      ["/api/auth/login", JSON.stringify({ email: "a@b.c", password: "x" }), "text/plain"],
    ];
    for (const [u, body, ct] of probes) {
      const s = await fetch(base + u, { method: "POST", headers: { "content-type": ct }, body });
      if (s.status >= 500) fail(r, `POST ${u} crashed (${s.status})`);
      else if (s.status === 200 && !u.includes("forgot")) warn(r, `POST ${u} accepted nonsense (200)`);
      else r.notes.push(`POST ${u} → ${s.status}`);
    }
    for (const u of ["/api/share?token=../../x", "/api/share/image?token=x&i=0", "/api/download?file=../../package.json", "/api/images?id=../../../etc/passwd"]) {
      const s = await fetch(base + u, { redirect: "manual" });
      if (s.status >= 300 && s.status < 400) { r.notes.push(`GET ${u} → ${s.status} to ${s.headers.get("location")}`); continue; }
      if (s.status >= 500) fail(r, `GET ${u} crashed (${s.status})`);
      else if (s.status === 200 && /download|images/.test(u)) fail(r, `GET ${u} returned a file for a made-up path`);
      else r.notes.push(`GET ${u} → ${s.status}`);
    }
  });
}

async function customerJourney(browser, base) {
  console.log("\nCustomer journey (sign up → studio → save → log out → log in)");
  const ctx = await browser.newContext({ viewport: VIEWPORTS.desktop, acceptDownloads: true });
  const page = await ctx.newPage();
  const w = watch(page, base);
  const step = (name, fn) => check("Studio", name, async (r) => { try { await fn(r); } finally { report(r, w); } });

  let loggedIn = false;
  await step("Sign up with the form", async (r) => {
    await page.goto(base + "/login", { waitUntil: "networkidle" });
    await page.getByRole("tab").nth(1).click();
    const field = (sel) => page.locator(`.auth-field ${sel}`);
    if (await field("input:not([type])").count()) await field("input:not([type])").first().fill(USER.name);
    await field('input[type="email"]').fill(USER.email);
    await field('input[type="password"]').fill(USER.password);
    await page.locator('.auth-check input[type="checkbox"]').check();
    await shot(r, page, "form");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), page.locator(".auth-submit").click()]);
    await page.waitForLoadState("networkidle");
    r.notes.push("Landed on " + new URL(page.url()).pathname);
    const me = await page.evaluate(async () => (await fetch("/api/auth/me")).json());
    if (!me?.account?.email) fail(r, "Not logged in after signing up");
    else { r.notes.push(`Plan: ${me.account.licence?.plan ?? "?"}`); loggedIn = true; }
  });
  if (!loggedIn) { await ctx.close(); return; }

  await step("Studio opens", async (r) => {
    await page.goto(base + "/studio", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Pieces/ }).first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);
    await shot(r, page, "pieces");
  });

  const tabs = [/Pieces/, /Slab layout/, /Assembly/, /Split view/];
  for (const t of tabs) {
    await step(`Tab: ${String(t).slice(1, -1)}`, async (r) => {
      await page.getByRole("tab", { name: t }).first().click();
      await page.waitForTimeout(1500);
      const o = await overflowX(page);
      if (o) warn(r, `Page wider than the window by ${o.over}px`);
      await shot(r, page, "view");
    });
  }

  await step("Assembly: 2D and 3D views draw", async (r) => {
    await page.getByRole("tab", { name: /Assembly/ }).first().click();
    await page.waitForTimeout(800);
    for (const mode of ["2D", "3D"]) {
      const b = page.getByRole("button", { name: mode, exact: true });
      if (!(await b.count())) { warn(r, `No "${mode}" button found`); continue; }
      await b.first().click();
      await page.waitForTimeout(mode === "3D" ? 3000 : 1200);
      const panel = page.locator(".assemblypanel").first();
      if (mode === "3D") {
        const cv = panel.locator("canvas").first();
        if (!(await cv.count())) fail(r, "The 3D view has no canvas");
        else if (!(await canvasHasPicture(cv))) fail(r, "The 3D view is blank");
      }
      await shot(r, page, mode);
    }
  });

  await step("Pieces: edit dialogs open and close", async (r) => {
    await page.getByRole("tab", { name: /Pieces/ }).first().click();
    await page.waitForTimeout(800);
    for (const re of [/^Openings of /, /^Edge cuts of /]) {
      const b = page.getByRole("button", { name: re }).first();
      if (!(await b.count())) { warn(r, `No button matching ${re}`); continue; }
      await b.click();
      const d = page.getByRole("dialog");
      await d.waitFor({ timeout: 8000 });
      await shot(r, page, String(re));
      await page.keyboard.press("Escape");
      await d.waitFor({ state: "hidden", timeout: 8000 }).catch(() => fail(r, `The ${re} dialog did not close with Esc`));
    }
  });

  await step("Slab layout: auto-arrange and slab settings", async (r) => {
    await page.getByRole("tab", { name: /Slab layout/ }).first().click();
    await page.waitForTimeout(800);
    const aa = page.getByRole("button", { name: "Auto-arrange" });
    if (await aa.count()) { await aa.first().click(); await page.waitForTimeout(1200); } else warn(r, "No Auto-arrange button");
    const ss = page.getByRole("button", { name: "Slab settings" });
    if (await ss.count()) {
      await ss.first().click();
      await page.getByRole("dialog").waitFor({ timeout: 8000 });
      await shot(r, page, "settings");
      await page.keyboard.press("Escape");
    } else warn(r, "No Slab settings button");
  });

  await step("Export: quote, cut list and DXF", async (r) => {
    const ex = page.getByRole("button", { name: "Export", exact: true });
    await ex.first().click();
    await page.getByRole("dialog").waitFor({ timeout: 8000 });
    await shot(r, page, "export");
    const q = page.getByRole("button", { name: /^Quote/ });
    if (await q.count()) { await q.first().click(); await page.waitForTimeout(1200); await shot(r, page, "quote"); await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
    else warn(r, "No Quote button in Export");
    await ex.first().click();
    await page.getByRole("dialog").waitFor({ timeout: 8000 });
    const dxf = page.getByRole("button", { name: /DXF/ });
    if (await dxf.count()) {
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }).catch(() => null), dxf.first().click()]);
      if (!dl) warn(r, "The DXF button did not download a file");
      else {
        const f = await dl.path();
        const size = f ? fs.statSync(f).size : 0;
        if (size < 200) fail(r, `The DXF file is suspiciously small (${size} bytes)`);
        else r.notes.push(`DXF downloaded: ${dl.suggestedFilename()} (${Math.round(size / 1024)} KB)`);
      }
    } else warn(r, "No DXF button in Export");
    await page.keyboard.press("Escape");
  });

  await step("Save project and reload", async (r) => {
    const save = page.getByRole("button", { name: /Save project/ });
    await save.first().click();
    await page.waitForTimeout(2000);
    const list = await page.evaluate(async () => (await fetch("/api/projects")).json());
    const n = Array.isArray(list) ? list.length : (list?.projects?.length ?? Object.keys(list ?? {}).length);
    if (!n) fail(r, "No project saved on the server");
    else r.notes.push(`${n} project(s) on the server`);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Pieces/ }).first().waitFor({ timeout: 30000 });
    if (await page.getByText("Unsaved changes").count()) warn(r, "Shows 'Unsaved changes' right after saving and reloading");
    await shot(r, page, "after reload");
  });

  await step("Account page", async (r) => {
    await page.goto(base + "/account", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    if (!(await page.getByText(USER.email).count())) warn(r, "The account page does not show the email address");
    await shot(r, page, "account", { fullPage: true });
  });

  await step("Office page", async (r) => {
    await page.goto(base + "/office", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await shot(r, page, "office", { fullPage: true });
  });

  await step("Admin is closed to customers", async (r) => {
    for (const u of ["/api/admin/accounts", "/api/admin/activity", "/api/admin/release"]) {
      const s = await page.evaluate(async (x) => (await fetch(x)).status, u);
      if (s === 200) fail(r, `${u} is open to a normal customer`);
    }
    await page.goto(base + "/admin", { waitUntil: "networkidle" });
    await shot(r, page, "admin");
  });

  await step("Phone layout of the studio", async (r) => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: await ctx.storageState() });
    const p = await m.newPage();
    const mw = watch(p, base);
    await p.goto(base + "/studio", { waitUntil: "networkidle" });
    await p.waitForTimeout(1500);
    const o = await overflowX(p);
    if (o) warn(r, `Wider than the phone by ${o.over}px (${o.culprits.join(", ")})`);
    await shot(r, p, "phone");
    report(r, mw);
    await m.close();
  });

  await step("Log out", async (r) => {
    await page.evaluate(async () => fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    const me = await page.evaluate(async () => (await fetch("/api/auth/me")).status);
    if (me === 200) {
      const j = await page.evaluate(async () => (await fetch("/api/auth/me")).json());
      if (j?.account) fail(r, "Still logged in after logging out");
    }
    await page.goto(base + "/studio", { waitUntil: "networkidle" });
    await shot(r, page, "studio after logout");
  });

  await step("Log in with the form (wrong, then right password)", async (r) => {
    await page.goto(base + "/login", { waitUntil: "networkidle" });
    await page.locator('.auth-field input[type="email"]').fill(USER.email);
    await page.locator('.auth-field input[type="password"]').fill("wrong-password-123");
    await page.locator(".auth-submit").click();
    await page.waitForTimeout(1500);
    if (!page.url().includes("/login")) fail(r, "A wrong password let the user in");
    await shot(r, page, "wrong password");
    w.take(); // the 401 for the wrong password is expected
    await page.locator('.auth-field input[type="password"]').fill(USER.password);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), page.locator(".auth-submit").click()]);
    r.notes.push("Logged in → " + new URL(page.url()).pathname);
  });

  await ctx.close();
}

// ───────────────────────── report ─────────────────────────
function writeReport(base, serverErrors) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const n = (s) => results.filter((r) => r.status === s).length;
  const rows = results.map((r) => `
    <tr class="${r.status}"><td>${{ pass: "✔", fail: "✘", warn: "!", skip: "–" }[r.status]}</td><td>${esc(r.group)}</td><td>${esc(r.name)}</td>
    <td>${r.notes.length ? `<pre>${esc(r.notes.join("\n"))}</pre>` : ""}${r.shots.map((s) => `<a href="shots/${s.file}" target="_blank"><img src="shots/${s.file}" title="${esc(s.label)}"></a>`).join("")}</td>
    <td>${(r.ms / 1000).toFixed(1)} s</td></tr>`).join("");
  const srv = serverErrors.join("").trim();
  fs.writeFileSync(path.join(REPORT, "index.html"), `<!doctype html><meta charset=utf-8><title>Jeo Stone Studio · emulator report</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#18230f}h1{margin:0}table{border-collapse:collapse;width:100%;margin-top:16px}
td{border-top:1px solid #dde;padding:6px 8px;vertical-align:top}tr.fail td:first-child{color:#c22;font-weight:700}tr.warn td:first-child{color:#b70;font-weight:700}
tr.pass td:first-child{color:#3a3}tr.fail{background:#fff3f3}tr.warn{background:#fffbea}pre{white-space:pre-wrap;margin:0 0 6px;font-size:12px}
img{height:110px;margin:2px;border:1px solid #ccd;border-radius:3px}.sum span{display:inline-block;margin-right:16px;font-weight:600}</style>
<h1>Jeo Stone Studio · emulator report</h1>
<p>${new Date().toLocaleString()} · private test copy at ${esc(base)} · ${Math.round((Date.now() - t0all) / 1000)} s</p>
<p class=sum><span style="color:#3a3">✔ ${n("pass")} passed</span><span style="color:#b70">! ${n("warn")} warnings</span><span style="color:#c22">✘ ${n("fail")} failed</span></p>
${srv ? `<h3>Server error output</h3><pre>${esc(srv.slice(-6000))}</pre>` : ""}
<table><tr><th></th><th>Area</th><th>Check</th><th>Details</th><th>Time</th></tr>${rows}</table>`);
}

// ───────────────────────── main ─────────────────────────
fs.rmSync(REPORT, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
console.log("Jeo Stone Studio emulator");
codeChecks();
let srv;
try {
  srv = await startServer();
  console.log(`\nPrivate test copy running at ${srv.base} (data in a temporary folder)`);
  const browser = await chromium.launch({ headless: !HEADED, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    await security(srv.base);
    await sitePages(browser, srv.base);
    await searchAndSharing(browser, srv.base);
    await languages(browser, srv.base);
    await customerJourney(browser, srv.base);
  } finally {
    await browser.close();
  }
} catch (e) {
  results.push({ group: "Emulator", name: "Run", status: "fail", notes: [String(e?.stack ?? e)], shots: [], ms: 0 });
  console.log("\n✘ " + (e?.message ?? e));
}
const se = srv?.serverErrors ?? [];
if (se.join("").match(/Error|TypeError|ReferenceError|Unhandled/))
  results.push({ group: "Server", name: "Errors written by the server", status: "fail", notes: [se.join("").slice(-3000)], shots: [], ms: 0 });
writeReport(srv?.base ?? "-", se);
const f = results.filter((r) => r.status === "fail").length, wn = results.filter((r) => r.status === "warn").length;
console.log(`\n${results.length - f - wn} passed · ${wn} warnings · ${f} failed  (${Math.round((Date.now() - t0all) / 1000)} s)`);
console.log("Report: " + path.join(REPORT, "index.html"));
if (srv) {
  if (KEEP) {
    console.log(`\nThe test copy keeps running at ${srv.base}. Press Ctrl+C to stop it.`);
    process.on("SIGINT", () => { srv.proc.kill(); fs.rmSync(srv.dataDir, { recursive: true, force: true }); process.exit(f ? 1 : 0); });
  } else {
    srv.proc.kill();
    await new Promise((r) => setTimeout(r, 500));
    fs.rmSync(srv.dataDir, { recursive: true, force: true });
    process.exit(f ? 1 : 0);
  }
}
process.exitCode = f ? 1 : 0;
