import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(path.resolve("package.json"));
const { PDFDocument, rgb } = require("pdf-lib");

const NEXT_PORT = Number(process.env.KAGOJKIT_G24_PORT || 3111);
const PROXY_PORT = Number(process.env.KAGOJKIT_G24_PROXY_PORT || 3112);
const BASE_URL = `http://127.0.0.1:${PROXY_PORT}`;
const CDP_PORT = Number(process.env.KAGOJKIT_G24_CDP_PORT || 9234);

const WORK_DIR = path.join(os.tmpdir(), "kagojkit-g24-hardening");
const FIXTURES_DIR = path.join(WORK_DIR, "fixtures");
const DOWNLOADS_DIR = path.join(WORK_DIR, "downloads");
const PROFILE_DIR = path.join(WORK_DIR, "chrome-profile");

fs.rmSync(WORK_DIR, { recursive: true, force: true });
for (const dir of [FIXTURES_DIR, DOWNLOADS_DIR, PROFILE_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const BROWSER_CANDIDATES = {
  chrome: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  ],
  edge: [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  ],
  firefox: [
    "C:/Program Files/Mozilla Firefox/firefox.exe",
    "C:/Program Files (x86)/Mozilla Firefox/firefox.exe",
  ],
};

function getWindowsFileVersion(exePath) {
  try {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `(Get-Item '${exePath.replace(/'/g, "''")}').VersionInfo.ProductVersion`,
      ],
      { encoding: "utf8" }
    ).trim();
    return out || "unknown";
  } catch {
    return "unknown";
  }
}

function detectBrowsers() {
  const inventory = {};
  for (const [name, paths] of Object.entries(BROWSER_CANDIDATES)) {
    const found = paths.find((p) => fs.existsSync(p)) || null;
    inventory[name] = {
      available: Boolean(found),
      path: found,
      version: found ? getWindowsFileVersion(found) : null,
    };
  }
  return inventory;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, callerErr } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          callerErr.message += `: ${JSON.stringify(msg.error)}`;
          reject(callerErr);
        } else resolve(msg.result);
      } else if (msg.method) {
        const arr = this.listeners.get(msg.method) || [];
        for (const fn of arr) fn(msg.params);
      }
    };
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  off(method, fn) {
    const arr = this.listeners.get(method);
    if (!arr) return;
    this.listeners.set(
      method,
      arr.filter((item) => item !== fn)
    );
  }
  send(method, params = {}) {
    const id = ++this.id;
    const callerErr = new Error(`CDP ${method} failed`);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, callerErr });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`Server did not respond on ${url} within ${timeoutMs}ms`);
}

async function waitForCdpTarget(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && !t.url.startsWith("devtools://"));
      if (page?.webSocketDebuggerUrl) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error("Chrome CDP page target not available");
}

async function waitForPageReady(cdp, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await cdp.send("Runtime.evaluate", {
        expression: "document.readyState === 'complete' && Boolean(document.body && document.body.innerText.trim().length > 0)",
        returnByValue: true,
      });
      if (res.result?.value === true) return;
    } catch {
      // Target may be mid-navigation; retry until deadline
    }
    await sleep(150);
  }
  throw new Error("Timed out waiting for page readyState=complete");
}

async function buildFixtures() {
  const pdf1 = await PDFDocument.create();
  const p1 = pdf1.addPage([400, 300]);
  p1.drawText("KagojKit G.24 Test Page 1", { x: 40, y: 200, size: 16, color: rgb(0, 0, 0) });
  const pdf1Bytes = await pdf1.save();
  const pdf1Path = path.join(FIXTURES_DIR, "sample-1.pdf");
  fs.writeFileSync(pdf1Path, pdf1Bytes);

  const pdf2 = await PDFDocument.create();
  const p2 = pdf2.addPage([400, 300]);
  p2.drawText("KagojKit G.24 Test Page 2", { x: 40, y: 200, size: 16, color: rgb(0, 0, 0) });
  const pdf2Bytes = await pdf2.save();
  const pdf2Path = path.join(FIXTURES_DIR, "sample-2.pdf");
  fs.writeFileSync(pdf2Path, pdf2Bytes);

  const emptyPdfPath = path.join(FIXTURES_DIR, "empty.pdf");
  fs.writeFileSync(emptyPdfPath, Buffer.alloc(0));

  const corruptPdfPath = path.join(FIXTURES_DIR, "corrupt.pdf");
  fs.writeFileSync(corruptPdfPath, Buffer.from("NOT_A_PDF_FILE_CONTENT"));

  return { pdf1Path, pdf2Path, emptyPdfPath, corruptPdfPath };
}

// Local proxy in front of next start so we can test SW version bump (v2 -> v3) cleanly
function startTestProxy(swOverrideState) {
  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = (req.url || "/").split("?")[0];
      if (urlPath === "/sw.js" && swOverrideState.mode === "v3") {
        const originalSw = fs.readFileSync(path.resolve("public/sw.js"), "utf8");
        const v3Sw = originalSw.replace("kagojkit-shell-v2", "kagojkit-shell-v3");
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        });
        res.end(v3Sw);
        return;
      }
      if (urlPath === "/__g24-fail-asset.js" && swOverrideState.failAsset) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Simulated asset failure");
        return;
      }

      const targetUrl = `http://127.0.0.1:${NEXT_PORT}${req.url || "/"}`;
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers: {
          ...req.headers,
          host: `127.0.0.1:${NEXT_PORT}`,
        },
      });
      const headers = {};
      upstream.headers.forEach((v, k) => {
        if (k.toLowerCase() !== "transfer-encoding" && k.toLowerCase() !== "content-encoding") {
          headers[k] = v;
        }
      });
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, headers);
      res.end(buf);
    } catch (err) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end(String(err));
    }
  });
  return new Promise((resolve) => {
    server.listen(PROXY_PORT, "127.0.0.1", () => resolve(server));
  });
}

async function auditSecurityHeaders() {
  const routes = ["/", "/merge-pdf", "/sw.js", "/pdf.worker.min.mjs", "/manifest.webmanifest"];
  const results = {};
  for (const route of routes) {
    const res = await fetch(`http://127.0.0.1:${NEXT_PORT}${route}`);
    const hdrs = {};
    for (const key of [
      "strict-transport-security",
      "content-security-policy",
      "x-content-type-options",
      "x-frame-options",
      "referrer-policy",
      "permissions-policy",
      "cache-control",
      "content-type",
    ]) {
      hdrs[key] = res.headers.get(key);
    }
    results[route] = { status: res.status, headers: hdrs };
  }
  return results;
}

async function runAxeOnRoute(cdp, axeSource, route, darkMode = false) {
  await cdp.send("Page.navigate", { url: `${BASE_URL}${route}` });
  await waitForPageReady(cdp);
  await sleep(350);

  if (darkMode) {
    await cdp.send("Runtime.evaluate", {
      expression: "document.documentElement.classList.add('dark')",
    });
  } else {
    await cdp.send("Runtime.evaluate", {
      expression: "document.documentElement.classList.remove('dark')",
    });
  }
  await sleep(150);

  await cdp.send("Runtime.evaluate", { expression: axeSource });
  const axeRes = await cdp.send("Runtime.evaluate", {
    expression: `(async () => {
      const results = await window.axe.run(document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
        }
      });
      return {
        violations: results.violations.map(v => ({
          id: v.id,
          impact: v.impact,
          description: v.description,
          helpUrl: v.helpUrl,
          nodes: v.nodes.slice(0, 5).map(n => ({
            html: n.html.slice(0, 180),
            target: n.target,
            failureSummary: n.failureSummary
          }))
        })),
        passesCount: results.passes.length,
        incompleteCount: results.incomplete.length
      };
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  return axeRes.result?.value;
}

async function main() {
  const report = {
    browsers: detectBrowsers(),
    securityHeaders: null,
    accessibility: {
      axeScans: [],
      keyboardNavigation: null,
      reducedMotion: null,
      formValidationAnnouncement: null,
    },
    pwaLifecycle: {
      firstInstall: null,
      multiTabUpdate: null,
      offlineToOnline: null,
    },
    performance: [],
    privacy: null,
  };

  if (!report.browsers.chrome.available) {
    throw new Error("Chrome is required to run G.24 browser verification.");
  }

  const fixtures = await buildFixtures();
  const swOverrideState = { mode: "v2", failAsset: false };
  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(NEXT_PORT), "-H", "127.0.0.1"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const proxyServer = await startTestProxy(swOverrideState);

  let chrome;
  let cdp;
  try {
    await waitForHttp(`http://127.0.0.1:${NEXT_PORT}/`);
    report.securityHeaders = await auditSecurityHeaders();

    chrome = spawn(
      report.browsers.chrome.path,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${PROFILE_DIR}`,
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1365,900",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    const target = await waitForCdpTarget(CDP_PORT);
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Network.enable");
    await cdp.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: DOWNLOADS_DIR,
    });

    // 1. Accessibility: axe-core scans across representative routes (light & dark)
    const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
    const axeRoutes = [
      { route: "/", dark: false },
      { route: "/", dark: true },
      { route: "/merge-pdf", dark: false },
      { route: "/merge-pdf", dark: true },
      { route: "/compress-pdf-kb", dark: false },
      { route: "/jpg-to-pdf", dark: false },
      { route: "/edit-pdf", dark: false },
      { route: "/redact-pdf", dark: false },
      { route: "/sign-pdf", dark: false },
      { route: "/ocr-pdf", dark: false },
      { route: "/offline", dark: false },
      { route: "/privacy", dark: false },
      { route: "/about", dark: false },
      { route: "/contact", dark: false },
    ];
    for (const item of axeRoutes) {
      const scan = await runAxeOnRoute(cdp, axeSource, item.route, item.dark);
      report.accessibility.axeScans.push({
        route: item.route,
        theme: item.dark ? "dark" : "light",
        violationsCount: scan.violations.length,
        violations: scan.violations,
        passesCount: scan.passesCount,
      });
    }

    // 2. Accessibility: Keyboard-only navigation & skip link
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await waitForPageReady(cdp);
    const focusTrail = [];
    for (let i = 0; i < 6; i++) {
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await sleep(80);
      const active = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const el = document.activeElement;
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 50),
            visibleRect: r.width > 0 && r.height > 0
          };
        })()`,
        returnByValue: true,
      });
      focusTrail.push(active.result?.value);
    }
    report.accessibility.keyboardNavigation = {
      tabSteps: focusTrail.length,
      distinctFocusedElements: new Set(focusTrail.map((f) => `${f?.tag}:${f?.text}`)).size,
      trail: focusTrail,
    };

    // 3. Accessibility: Reduced Motion
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await sleep(100);
    const reducedMotionEval = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const matches = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const link = document.querySelector('a');
        const style = link ? getComputedStyle(link) : null;
        return {
          matches,
          scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
          transitionDuration: style ? style.transitionDuration : null,
          animationDuration: style ? style.animationDuration : null
        };
      })()`,
      returnByValue: true,
    });
    report.accessibility.reducedMotion = reducedMotionEval.result?.value;
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });

    // 4. Accessibility: Form validation announcement on /merge-pdf with invalid file
    await cdp.send("Page.navigate", { url: `${BASE_URL}/merge-pdf` });
    await waitForPageReady(cdp);
    const docNode = await cdp.send("DOM.getDocument", { depth: -1 });
    const inputNode = await cdp.send("DOM.querySelector", {
      nodeId: docNode.root.nodeId,
      selector: "input[type='file']",
    });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: inputNode.nodeId,
      files: [fixtures.emptyPdfPath],
    });
    await sleep(500);
    const alertEval = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const el = Array.from(document.querySelectorAll('[role="alert"]')).find(e => e.id !== '__next-route-announcer__');
        return el ? {
          present: true,
          role: el.getAttribute('role'),
          ariaLive: el.getAttribute('aria-live') || 'assertive (implicit)',
          text: el.innerText.trim()
        } : { present: false };
      })()`,
      returnByValue: true,
    });
    report.accessibility.formValidationAnnouncement = alertEval.result?.value;

    // 5. Performance: LCP, CLS, INP, FCP, TTFB & JS bundle transfer on representative routes
    const perfRoutes = ["/", "/merge-pdf", "/compress-pdf-kb", "/jpg-to-pdf", "/ocr-pdf"];
    for (const route of perfRoutes) {
      await cdp.send("Page.navigate", { url: `${BASE_URL}${route}` });
      await waitForPageReady(cdp);
      await sleep(700);
      // Trigger a real interaction for INP measurement (click heading or search/button)
      await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          window.__g24Perf = { lcp: null, cls: 0, inp: null };
          try {
            new PerformanceObserver((list) => {
              const entries = list.getEntries();
              if (entries.length) window.__g24Perf.lcp = Math.round(entries[entries.length - 1].startTime);
            }).observe({ type: 'largest-contentful-paint', buffered: true });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) window.__g24Perf.cls += entry.value;
              }
            }).observe({ type: 'layout-shift', buffered: true });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (window.__g24Perf.inp === null || entry.duration > window.__g24Perf.inp) {
                  window.__g24Perf.inp = Math.round(entry.duration);
                }
              }
            }).observe({ type: 'event', durationThreshold: 16, buffered: true });
          } catch {}
        })()`,
      });
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 20, y: 200, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 20, y: 200, button: "left", clickCount: 1 });
      await sleep(350);

      const perfEval = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const fcp = performance.getEntriesByName('first-contentful-paint')[0];
          const resources = performance.getEntriesByType('resource');
          const jsResources = resources.filter(r => r.initiatorType === 'script' || r.name.endsWith('.js'));
          const totalJsTransferKB = Math.round(jsResources.reduce((acc, r) => acc + (r.transferSize || 0), 0) / 1024 * 10) / 10;
          const totalJsDecodedKB = Math.round(jsResources.reduce((acc, r) => acc + (r.decodedBodySize || 0), 0) / 1024 * 10) / 10;
          return {
            ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
            fcpMs: fcp ? Math.round(fcp.startTime) : null,
            lcpMs: window.__g24Perf?.lcp ?? null,
            cls: Math.round((window.__g24Perf?.cls ?? 0) * 10000) / 10000,
            inpMs: window.__g24Perf?.inp ?? null,
            jsRequests: jsResources.length,
            totalJsTransferKB,
            totalJsDecodedKB
          };
        })()`,
        returnByValue: true,
      });
      report.performance.push({ route, ...perfEval.result?.value });
    }

    // 6. Privacy & Blob URL cleanup during real PDF merge workflow
    const networkRequests = [];
    const consoleErrors = [];
    const onReq = (p) => networkRequests.push(p.request?.url || "");
    const onConsole = (p) => {
      if (p.type === "error") consoleErrors.push(JSON.stringify(p.args));
    };
    cdp.on("Network.requestWillBeSent", onReq);
    cdp.on("Runtime.consoleAPICalled", onConsole);

    await cdp.send("Page.navigate", { url: `${BASE_URL}/merge-pdf` });
    await waitForPageReady(cdp);
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        window.__g24BlobLog = { created: 0, revoked: 0 };
        const origCreate = URL.createObjectURL.bind(URL);
        const origRevoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (obj) => { window.__g24BlobLog.created++; return origCreate(obj); };
        URL.revokeObjectURL = (url) => { window.__g24BlobLog.revoked++; return origRevoke(url); };
      })()`,
    });

    const mergeDoc = await cdp.send("DOM.getDocument", { depth: -1 });
    const mergeInput = await cdp.send("DOM.querySelector", {
      nodeId: mergeDoc.root.nodeId,
      selector: "input[type='file']",
    });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: mergeInput.nodeId,
      files: [fixtures.pdf1Path, fixtures.pdf2Path],
    });
    await sleep(600);
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /Merge/i.test(b.innerText));
        if (btn) btn.click();
      })()`,
    });
    await sleep(1500);
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('a, button')).find(b => /Download/i.test(b.innerText));
        if (btn) btn.click();
      })()`,
    });
    await sleep(1250);

    cdp.off("Network.requestWillBeSent", onReq);
    cdp.off("Runtime.consoleAPICalled", onConsole);

    const privacyStorage = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const lsKeys = Object.keys(localStorage);
        const ssKeys = Object.keys(sessionStorage);
        const idbDbs = indexedDB.databases ? await indexedDB.databases() : [];
        const cacheKeys = await caches.keys();
        return {
          localStorageKeys: lsKeys,
          sessionStorageKeys: ssKeys,
          indexedDbCount: idbDbs.length,
          cacheNames: cacheKeys,
          blobLog: window.__g24BlobLog
        };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    const externalRequests = networkRequests.filter(
      (u) => !u.startsWith(BASE_URL) && !u.startsWith("blob:") && !u.startsWith("data:")
    );
    report.privacy = {
      totalNetworkRequestsDuringWorkflow: networkRequests.length,
      externalRequests,
      consoleErrors,
      storage: privacyStorage.result?.value,
    };

    // 7. PWA Lifecycle: First install + Multi-Tab Update (v2 -> v3) + Cache Cleanup + Offline-to-Online
    await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
    await waitForPageReady(cdp);
    await sleep(1500);
    const swInstallEval = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const cacheKeys = await caches.keys();
        const v2Cache = await caches.open('kagojkit-shell-v2');
        const cachedUrls = (await v2Cache.keys()).map(r => new URL(r.url).pathname);
        return {
          registered: Boolean(reg),
          scope: reg ? new URL(reg.scope).pathname : null,
          activeState: reg?.active?.state || null,
          cacheKeys,
          cachedUrls
        };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    report.pwaLifecycle.firstInstall = swInstallEval.result?.value;

    // Open second tab for multi-tab update test
    const tab2Target = await cdp.send("Target.createTarget", { url: `${BASE_URL}/merge-pdf` });
    const listRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const allTargets = await listRes.json();
    const tab2Info = allTargets.find((t) => t.id === tab2Target.targetId);
    const cdpTab2 = new CdpClient(tab2Info.webSocketDebuggerUrl);
    await cdpTab2.connect();
    await cdpTab2.send("Runtime.enable");
    await waitForPageReady(cdpTab2);
    await sleep(1250);

    // Switch proxy to serve v3 SW, then trigger update() in Tab 1
    swOverrideState.mode = "v3";
    const updateFoundEval = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        await reg.update();
        for (let i = 0; i < 20; i++) {
          if (reg.waiting) break;
          await new Promise(r => setTimeout(r, 150));
        }
        return {
          hasWaiting: Boolean(reg.waiting),
          bannerVisible: document.body.innerText.includes('A new version of KagojKit is available')
        };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    // Click Update button in Tab 1
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Update');
        if (btn) btn.click();
      })()`,
    });
    await sleep(1800);
    await waitForPageReady(cdp);
    await waitForPageReady(cdpTab2);

    const postUpdateTab1 = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const cacheKeys = await caches.keys();
        const reg = await navigator.serviceWorker.getRegistration('/');
        return { cacheKeys, activeScript: reg?.active?.scriptURL || null };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    const postUpdateTab2 = await cdpTab2.send("Runtime.evaluate", {
      expression: `(async () => {
        const cacheKeys = await caches.keys();
        return { readyState: document.readyState, cacheKeys, hasH1: Boolean(document.querySelector('h1')) };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    cdpTab2.close();

    report.pwaLifecycle.multiTabUpdate = {
      updateDetected: updateFoundEval.result?.value,
      tab1AfterUpdate: postUpdateTab1.result?.value,
      tab2AfterUpdate: postUpdateTab2.result?.value,
    };

    // Offline-to-online recovery:
    // 1) Uncached route (/protect-pdf) should render /offline fallback
    // 2) Cached route (/redact-pdf) should still render offline from cache
    // 3) Reconnect online and verify /protect-pdf loads normally
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.send("Page.navigate", { url: `${BASE_URL}/protect-pdf` });
    let offlineFallbackShown = false;
    for (let i = 0; i < 15; i++) {
      await sleep(200);
      try {
        const check = await cdp.send("Runtime.evaluate", {
          expression: `document.body && document.body.innerText.includes('You are currently offline')`,
          returnByValue: true,
        });
        if (check.result?.value) {
          offlineFallbackShown = true;
          break;
        }
      } catch {}
    }
    await cdp.send("Page.navigate", { url: `${BASE_URL}/redact-pdf` });
    await sleep(600);
    const offlineCachedRouteEval = await cdp.send("Runtime.evaluate", {
      expression: `Boolean(document.querySelector('h1')) && !document.body.innerText.includes('You are currently offline')`,
      returnByValue: true,
    });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.send("Page.navigate", { url: `${BASE_URL}/protect-pdf` });
    await waitForPageReady(cdp);
    const onlineRecoveredEval = await cdp.send("Runtime.evaluate", {
      expression: `Boolean(document.querySelector('h1')) && !document.body.innerText.includes('You are currently offline')`,
      returnByValue: true,
    });
    report.pwaLifecycle.offlineToOnline = {
      offlineFallbackShown,
      offlineCachedRouteWorked: Boolean(offlineCachedRouteEval.result?.value),
      onlineRecovered: Boolean(onlineRecoveredEval.result?.value),
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (cdp) {
      try { cdp.close(); } catch {}
    }
    if (chrome) {
      try { chrome.kill("SIGKILL"); } catch {}
    }
    try { proxyServer.close(); } catch {}
    try { serverProc.kill("SIGKILL"); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

