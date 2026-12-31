import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = 3299;
const FIXTURES_DIR = "C:/pdfnova/scripts/__g665_fixtures";
const PDFMJS = "C:/pdfnova/node_modules/pdfjs-dist/build/pdf.mjs";
const PDFWORKER = "C:/pdfnova/node_modules/pdfjs-dist/build/pdf.worker.min.mjs";

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://localhost");
      let filePath;
      if (url.pathname === "/pdf.mjs") filePath = PDFMJS;
      else if (url.pathname === "/pdf.worker.min.mjs") filePath = PDFWORKER;
      else if (url.pathname === "/analysis.html") filePath = path.join(FIXTURES_DIR, "analysis.html");
      else filePath = path.join(FIXTURES_DIR, url.pathname.slice(1));
      if (!fs.existsSync(filePath)) { res.writeHead(404); res.end("nf"); return; }
      const ct = filePath.endsWith(".mjs") ? "application/javascript" : filePath.endsWith(".pdf") ? "application/pdf" : filePath.endsWith(".html") ? "text/html" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": ct });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
    server.on("error", reject);
  });
}

const HTML = `<!doctype html><html><body><pre id="out"></pre><script type="module">
import * as pdfjsLib from "/pdf.mjs";
const params = new URLSearchParams(location.search);
const pdfUrl = params.get("pdf");
const scale = Number(params.get("scale")||2);
pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
const out=document.getElementById("out");
(async () => {
  try {
    const res = await fetch(pdfUrl);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1.0 });
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    const img = ctx.getImageData(0,0,canvas.width,canvas.height);
    const W=canvas.width, H=canvas.height;
    function scan(pred){
      let minX=W,minY=H,maxX=0,maxY=0,c=0;
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        const i=(y*W+x)*4; const r=img.data[i],g=img.data[i+1],b=img.data[i+2];
        if(pred(r,g,b)){ if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y; c++; }
      }
      return c===0?null:{x:minX/W,y:minY/H,x2:maxX/W,y2:maxY/H,w:(maxX-minX+1)/W,h:(maxY-minY+1)/H,c};
    }
    const dark = scan((r,g,b)=>r<110&&g<110&&b<110);
    const red = scan((r,g,b)=>r>120&&r>g+60&&r>b+60);
    const green = scan((r,g,b)=>g>80&&g>r+40&&g>b+40);
    const blue = scan((r,g,b)=>b>120&&b>r+60&&b>g+60);
    out.textContent = JSON.stringify({W,H,vp1:{w:vp1.width,h:vp1.height},scale,dark,red,green,blue});
  } catch (e) {
    out.textContent = "ERROR: " + String(e);
  }
})();
</script></body></html>`;

(async () => {
  try {
    const server = await startServer();
    fs.writeFileSync(path.join(FIXTURES_DIR, "analysis.html"), HTML);
    const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true, args: ["--disable-gpu","--no-sandbox"] });

    const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR,"manifest.json"),"utf8"));
    for (const [name,p] of Object.entries(manifest)) {
      if (!name.endsWith('pdf')) continue;
      const page = await browser.newPage();
      const fname = path.basename(p);
      await page.goto(`http://127.0.0.1:${PORT}/analysis.html?pdf=${encodeURIComponent(fname)}&scale=2`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(6000);
      const text = await page.locator("#out").textContent();
      process.stdout.write(`\n=== ${name} (${fname}) ===\n`);
      process.stdout.write(text + "\n");
      await page.close();
    }
    await browser.close();
    server.close();
    fs.unlinkSync(path.join(FIXTURES_DIR,"analysis.html"));
    console.log("DONE");
  } catch (e) {
    console.error("FATAL", e);
    process.exit(1);
  }
})();
