import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const PORT = 3171;
const STATIC_PORT = 3172;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const staticServer = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${STATIC_PORT}`);
  let filePath = path.join(process.cwd(), "scripts", "__g665_static", url.pathname.slice(1) || "index.html");
  if (!fs.existsSync(filePath)) res.writeHead(404), res.end("nf");
  else {
    const ext = path.extname(filePath).toLowerCase();
    const ct = ext === ".html" ? "text/html" : ext === ".mjs" ? "application/javascript" : "application/octet-stream";
    res.writeHead(200, { "Content-Type": ct }); fs.createReadStream(filePath).pipe(res);
  }
});
staticServer.listen(PORT);

const server = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)], { stdio: "ignore" });

const FIXTURES = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "__g665_fixtures", "manifest.json"), "utf8"));

(async () => {
  for (let i=0;i<60;i+=1){ try{ const r=await fetch(`${BASE_URL}/`); if(r.ok) break; }catch{}; await new Promise(r=>setTimeout(r,500)); }

  const browser = await chromium.launch({ headless: true, executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", args: ["--disable-gpu", "--no-sandbox"] });
  const page = await browser.newPage();
  const errors = [];
  page.on("console", (m) => errors.push(`CONSOLE: ${m.type()} ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));

  await page.goto(`${BASE_URL}/redact-pdf`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));

  const input = page.locator('input[type="file"]').first();
  console.log("input count:", await input.count(), "visible:", await input.isVisible());

  await input.setInputFiles(FIXTURES.base);
  await new Promise(r => setTimeout(r, 4000));

  const bodyText = await page.locator("body").textContent();
  console.log("=== BODY TEXT ===");
  console.log(bodyText.slice(0, 4000));

  console.log("=== imgs:", await page.locator('img').count());
  const imgs = await page.locator('img').all();
  for (const img of imgs) console.log("img alt:", await img.getAttribute("alt"), "src:", (await img.getAttribute("src")).slice(0, 60));
  console.log("=== stage divs:", await page.locator('div:has(img)').count());

  console.log("=== ERRORS ===");
  console.log(errors.slice(0, 30).join("\n"));

  await browser.close();
  staticServer.close();
  server.kill();
})();
