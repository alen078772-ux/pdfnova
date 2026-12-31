import { createRequire } from "node:module";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

const OUT_DIR = path.join(process.cwd(), "scripts", "__g665_fixtures");
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// Build a solid-color PNG buffer (RGBA) to embed as a real image XObject.
function makeSolidPng(width, height, r, g, b, a = 255) {
  const stride = width * 4;
  const raw = Buffer.alloc(stride * height + height); // +1 filter byte per row
  let off = 0;
  for (let row = 0; row < height; row += 1) {
    raw[off++] = 0; // none filter
    for (let col = 0; col < width; col += 1) {
      raw[off++] = r;
      raw[off++] = g;
      raw[off++] = b;
      raw[off++] = a;
    }
  }
  const idat = require("node:zlib").deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(
      crc32(Buffer.concat([Buffer.from(type), data])) >>> 0,
      0
    );
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

async function main() {
  // fontName unused; removed to satisfy lint
  const results = {};

  // ------------------------------------------------------------------
  // Fixture 1: base.pdf — 1 page 595x842, rotation 0, no CropBox offset.
  //   Sensitive text, sensitive red image, non-redacted green marker.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.drawText("SECRET-ALPHA-9928", { x: 120, y: 700, size: 20, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-ME-BASE-7771", { x: 400, y: 740, size: 16, font, color: rgb(0, 0.5, 0) });
    const redImg = await doc.embedPng(makeSolidPng(120, 90, 200, 30, 30));
    page.drawImage(redImg, { x: 120, y: 560, width: 120, height: 90 });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "base.pdf"), Buffer.from(bytes));
    results.base = path.join(OUT_DIR, "base.pdf");
  }

  // ------------------------------------------------------------------
  // Fixture 2: rot90.pdf — rotation 90.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.setRotation(degrees(90));
    page.drawText("SECRET-ROT-90-3312", { x: 100, y: 600, size: 18, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-ME-ROT90-4421", { x: 420, y: 700, size: 14, font, color: rgb(0, 0.5, 0) });
    const redImg = await doc.embedPng(makeSolidPng(100, 70, 200, 30, 30));
    page.drawImage(redImg, { x: 100, y: 480, width: 100, height: 70 });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "rot90.pdf"), Buffer.from(bytes));
    results.rot90 = path.join(OUT_DIR, "rot90.pdf");
  }

  // ------------------------------------------------------------------
  // Fixture 3: rot180.pdf — rotation 180.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.setRotation(degrees(180));
    page.drawText("SECRET-ROT-180-5533", { x: 140, y: 650, size: 18, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-ME-ROT180-6644", { x: 400, y: 720, size: 14, font, color: rgb(0, 0.5, 0) });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "rot180.pdf"), Buffer.from(bytes));
    results.rot180 = path.join(OUT_DIR, "rot180.pdf");
  }

  // ------------------------------------------------------------------
  // Fixture 4: rot270.pdf — rotation 270.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.setRotation(degrees(270));
    page.drawText("SECRET-ROT-270-7755", { x: 110, y: 620, size: 18, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-ME-ROT270-8866", { x: 410, y: 710, size: 14, font, color: rgb(0, 0.5, 0) });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "rot270.pdf"), Buffer.from(bytes));
    results.rot270 = path.join(OUT_DIR, "rot270.pdf");
  }

  // ------------------------------------------------------------------
  // Fixture 5: cropbox.pdf — non-zero CropBox offset.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    // MediaBox 595x842, CropBox offset by (40, 40): visual page starts at (40,40).
    page.setCropBox(40, 40, 515, 762);
    page.drawText("SECRET-CROPBOX-1122", { x: 120, y: 700, size: 18, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-ME-CROP-3344", { x: 400, y: 740, size: 14, font, color: rgb(0, 0.5, 0) });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "cropbox.pdf"), Buffer.from(bytes));
    results.cropbox = path.join(OUT_DIR, "cropbox.pdf");
  }

  // ------------------------------------------------------------------
  // Fixtures C02-C04: non-zero CropBox at rotations 90/180/270.
  // Asymmetric MediaBox (595x842, portrait) so rotation swap is detectable.
  // Non-zero CropBox origin both axes, smaller than MediaBox.
  // ------------------------------------------------------------------
  async function makeCropboxRot(fileName, rot) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.setRotation(degrees(rot));
    page.setCropBox(40, 40, 515, 762);
    page.drawText(`SECRET-CROP${rot}-1122`, { x: 120, y: 700, size: 18, font, color: rgb(0, 0, 0) });
    page.drawText(`KEEP-ME-CROP${rot}-3344`, { x: 400, y: 740, size: 14, font, color: rgb(0, 0.5, 0) });
    const out = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, fileName), Buffer.from(out));
    results[fileName.replace(/\.pdf$/, "")] = path.join(OUT_DIR, fileName);
  }

  await makeCropboxRot("cropbox-rot90.pdf", 90);
  await makeCropboxRot("cropbox-rot180.pdf", 180);
  await makeCropboxRot("cropbox-rot270.pdf", 270);

  // ------------------------------------------------------------------
  // Fixture 6: multi.pdf — 2 pages, mixed dimensions, multiple regions.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p0 = doc.addPage([595, 842]);
    p0.drawText("SECRET-PAGE1-AAAA", { x: 100, y: 700, size: 18, font, color: rgb(0, 0, 0) });
    p0.drawText("KEEP-PAGE1-9999", { x: 420, y: 740, size: 14, font, color: rgb(0, 0.5, 0) });
    const p1 = doc.addPage([700, 500]); // mixed dimension
    p1.drawText("SECRET-PAGE2-BBBB", { x: 120, y: 380, size: 18, font, color: rgb(0, 0, 0) });
    p1.drawText("KEEP-PAGE2-8888", { x: 500, y: 440, size: 14, font, color: rgb(0, 0.5, 0) });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "multi.pdf"), Buffer.from(bytes));
    results.multi = path.join(OUT_DIR, "multi.pdf");
  }

  // ------------------------------------------------------------------
  // Fixture 7: boundary.pdf — redaction near page boundaries.
  // ------------------------------------------------------------------
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.drawText("SECRET-TOP-EDGE-101", { x: 10, y: 820, size: 16, font, color: rgb(0, 0, 0) });
    page.drawText("SECRET-BOTTOM-EDGE-202", { x: 10, y: 20, size: 16, font, color: rgb(0, 0, 0) });
    page.drawText("KEEP-MID-BOUNDARY-303", { x: 250, y: 420, size: 16, font, color: rgb(0, 0.5, 0) });
    const bytes = await doc.save();
    fs.writeFileSync(path.join(OUT_DIR, "boundary.pdf"), Buffer.from(bytes));
    results.boundary = path.join(OUT_DIR, "boundary.pdf");
  }

  fs.writeFileSync(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify(results, null, 2)
  );
  console.log("Fixtures written to", OUT_DIR);
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
