
import { PDFDocument } from 'pdf-lib';
import fs from 'node:fs';

async function test() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  
  // Draw a red square at the TOP (PDF y=150)
  page.drawRectangle({ x: 50, y: 150, width: 50, height: 50, color: { type: 'RGB', red: 1, green: 0, blue: 0 } });
  
  const bytes = await doc.save();
  fs.writeFileSync('test-orig.pdf', bytes);
  
  // Now simulate what redactPdfBytes does:
  // 1. Embed the page as an image (simulated)
  // 2. Draw it at 0,0
  
  // We can't easily rasterize here without a browser, but we can just use another image.
  // Actually, the easiest way to see if it flips is to look at another tool that does the same.
  // In unlock-pdf.ts, it also does:
  // outPage.drawImage(embedded, { x: 0, y: 0, width: visualWidthPt, height: visualHeightPt });
}
