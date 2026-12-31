
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import http from 'node:http';

async function main() {
  const fixturesDir = path.join(process.cwd(), 'scripts', '__g665_fixtures');
  const staticDir = path.join(process.cwd(), 'scripts', '__g665_static');
  const manifest = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'manifest.json'), 'utf8'));

  const server = http.createServer((req, res) => {
    let p;
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <!doctype html>
        <html>
        <body>
          <canvas id="canvas"></canvas>
          <script type="module">
            import * as pdfjsLib from "/pdf.mjs";
            pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
            
            window.analyze = async (url) => {
              const loadingTask = pdfjsLib.getDocument(url);
              const doc = await loadingTask.promise;
              const page = await doc.getPage(1);
              const viewport = page.getViewport({ scale: 1.0 });
              const canvas = document.getElementById('canvas');
              canvas.width = viewport.width;
              canvas.height = viewport.height;
              const ctx = canvas.getContext('2d');
              await page.render({ canvasContext: ctx, viewport }).promise;
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              
              const results = {
                width: canvas.width,
                height: canvas.height,
                redPixels: [],
                darkPixels: [],
                greenPixels: []
              };
              
              for (let y = 0; y < canvas.height; y++) {
                for (let x = 0; x < canvas.width; x++) {
                  const i = (y * canvas.width + x) * 4;
                  const r = imgData.data[i];
                  const g = imgData.data[i+1];
                  const b = imgData.data[i+2];
                  
                  if (r > 120 && r > g + 60 && r > b + 60) results.redPixels.push({x, y});
                  if (r < 110 && g < 110 && b < 110) results.darkPixels.push({x, y});
                  if (g > 80 && g > r + 40 && g > b + 40) results.greenPixels.push({x, y});
                }
              }
              
              const getBounds = (pixels) => {
                if (pixels.length === 0) return null;
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                for (const p of pixels) {
                  if (p.x < minX) minX = p.x;
                  if (p.x > maxX) maxX = p.x;
                  if (p.y < minY) minY = p.y;
                  if (p.y > maxY) maxY = p.y;
                }
                return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, count: pixels.length };
              };
              
              return {
                width: results.width,
                height: results.height,
                red: getBounds(results.redPixels),
                dark: getBounds(results.darkPixels),
                green: getBounds(results.greenPixels)
              };
            };
            window.ready = true;
          </script>
        </body>
        </html>
      `);
      return;
    } else if (req.url.startsWith('/fixtures/')) {
      p = path.join(fixturesDir, req.url.slice(10));
    } else {
      p = path.join(staticDir, req.url);
    }

    if (fs.existsSync(p)) {
      res.writeHead(200);
      fs.createReadStream(p).pipe(res);
    } else {
      res.writeHead(404);
      res.end();
    }
  }).listen(3184);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  const analysis = {};
  for (const [id, fixturePath] of Object.entries(manifest)) {
    await page.goto('http://127.0.0.1:3184/');
    await page.waitForFunction(() => window.ready);
    const result = await page.evaluate(async (url) => {
      return await window.analyze(url);
    }, '/fixtures/' + path.basename(fixturePath));
    analysis[id] = result;
    console.log(id, JSON.stringify(result));
  }
  
  fs.writeFileSync('scripts/__g665_analysis.json', JSON.stringify(analysis, null, 2));
  
  await browser.close();
  server.close();
}

main().catch(console.error);
