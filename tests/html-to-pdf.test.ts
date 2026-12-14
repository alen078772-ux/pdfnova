import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HTML_TO_PDF_OPTIONS,
  convertHtmlSourcesToPdf,
  createDeterministicTextBackend,
  paginateLayoutBlocks,
  parseSanitizedHtmlToBlocks,
  plainTextToSafeHtml,
  resolvePageDimensionsPt,
  sanitizeHtmlInput,
} from "@/lib/processors/pdf/html-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

describe("HTML / Text to PDF processor", () => {
  it("sanitizes scripts, dangerous tags, event handlers, and blocks external/unsafe URLs while keeping safe data images", () => {
    const dirtyHtml = `
      <h1 onclick="alert('xss')">Report</h1>
      <script>window.evil = true;</script>
      <iframe src="https://evil.example.com"></iframe>
      <p style="background-image: url('https://tracker.example.com/pixel.png'); color: #112233;">
        Safe text <a href="javascript:alert(1)">bad link</a>
        <a href="file:///C:/Windows/win.ini">local file</a>
      </p>
      <img src="https://remote.example.com/a.png" alt="remote" />
      <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" alt="safe" />
    `;

    const report = sanitizeHtmlInput(dirtyHtml);
    expect(report.removedScripts).toBeGreaterThanOrEqual(1);
    expect(report.removedDangerousTags).toBeGreaterThanOrEqual(1);
    expect(report.removedEventHandlers).toBeGreaterThanOrEqual(1);
    expect(report.blockedExternalUrls).toBeGreaterThanOrEqual(2);
    expect(report.blockedUnsafeUrls).toBeGreaterThanOrEqual(2);
    expect(report.sanitizedHtml).not.toMatch(/<script/i);
    expect(report.sanitizedHtml).not.toMatch(/<iframe/i);
    expect(report.sanitizedHtml).not.toMatch(/onclick=/i);
    expect(report.sanitizedHtml).not.toMatch(/javascript:/i);
    expect(report.sanitizedHtml).not.toMatch(/file:\/\//i);
    expect(report.sanitizedHtml).toContain("data:image/png;base64,");
  });

  it("parses HTML blocks and converts plain text including Bengali & Unicode safely", () => {
    const html = `<h1>শিরোনাম</h1><p>বাংলা <strong>ইউনিকোড</strong> টেক্সট &amp; English.</p><ul><li>Item 1</li></ul>`;
    const sanitized = sanitizeHtmlInput(html);
    const blocks = parseSanitizedHtmlToBlocks(sanitized.sanitizedHtml, "#111827");

    expect(blocks.length).toBeGreaterThanOrEqual(3);
    expect(blocks[0].type).toBe("heading");
    expect(blocks[1].type).toBe("paragraph");
    expect(blocks[2].type).toBe("list-item");

    const plainHtml = plainTextToSafeHtml("Line 1 <script>\nLine 2 বাংলা");
    expect(plainHtml).toContain("&lt;script&gt;");
    expect(plainHtml).toContain("<br />");
    expect(plainHtml).toContain("বাংলা");
  });

  it("resolves A4, Letter, and Legal dimensions in Portrait and Landscape", () => {
    const a4Portrait = resolvePageDimensionsPt("a4", "portrait");
    const a4Landscape = resolvePageDimensionsPt("a4", "landscape");
    expect(a4Portrait.widthPt).toBeCloseTo(595.28, 1);
    expect(a4Portrait.heightPt).toBeCloseTo(841.89, 1);
    expect(a4Landscape.widthPt).toBeCloseTo(841.89, 1);
    expect(a4Landscape.heightPt).toBeCloseTo(595.28, 1);

    const letter = resolvePageDimensionsPt("letter", "portrait");
    expect(letter.widthPt).toBe(612);
    expect(letter.heightPt).toBe(792);

    const legal = resolvePageDimensionsPt("legal", "portrait");
    expect(legal.widthPt).toBe(612);
    expect(legal.heightPt).toBe(1008);
  });

  it("generates a valid multi-page PDF with %PDF- signature from multiple HTML/TXT sources and Bengali text", async () => {
    const longParagraphs = Array.from(
      { length: 45 },
      (_, idx) =>
        `<p>Paragraph ${idx + 1}: আমার সোনার বাংলা, আমি তোমায় ভালোবাসি। Multi-page layout verification paragraph with sufficient text to wrap across lines.</p>`
    ).join("\n");

    const result = await convertHtmlSourcesToPdf(
      [
        {
          id: "doc-1",
          name: "Bengali-Report.html",
          kind: "html",
          content: `<h1>প্রতিবেদন</h1>${longParagraphs}<script>alert(1)</script>`,
        },
        {
          id: "doc-2",
          name: "Notes.txt",
          kind: "text",
          content: "Second document plain text.\nবাংলা দ্বিতীয় নথি।",
        },
      ],
      {
        ...DEFAULT_HTML_TO_PDF_OPTIONS,
        pageSize: "letter",
        orientation: "landscape",
        marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
        headerText: "KagojKit Header",
        footerText: "Offline Footer",
        includePageNumbers: true,
      },
      createDeterministicTextBackend()
    );

    expect(result.summary.pageCount).toBeGreaterThan(1);
    expect(result.summary.sanitization.removedScripts).toBe(1);
    expect(result.processingResult.filename).toBe("Bengali-Report-converted.pdf");

    const bytes = new Uint8Array(await result.processingResult.blob.arrayBuffer());
    const signature = new TextDecoder().decode(bytes.slice(0, 5));
    expect(signature).toBe("%PDF-");

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(result.summary.pageCount);
    const firstPageSize = loaded.getPage(0).getSize();
    expect(firstPageSize.width).toBeCloseTo(792, 1);
    expect(firstPageSize.height).toBeCloseTo(612, 1);
  });

  it("rejects empty content, script-only content, and invalid margins", async () => {
    await expect(
      convertHtmlSourcesToPdf(
        [],
        DEFAULT_HTML_TO_PDF_OPTIONS,
        createDeterministicTextBackend()
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertHtmlSourcesToPdf(
        [
          {
            id: "only-script",
            name: "evil.html",
            kind: "html",
            content: "<script>console.log('xss')</script>",
          },
        ],
        DEFAULT_HTML_TO_PDF_OPTIONS,
        createDeterministicTextBackend()
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertHtmlSourcesToPdf(
        [
          {
            id: "ok",
            name: "ok.txt",
            kind: "text",
            content: "Hello",
          },
        ],
        {
          ...DEFAULT_HTML_TO_PDF_OPTIONS,
          marginsMm: { top: 200, right: 10, bottom: 10, left: 10 },
        },
        createDeterministicTextBackend()
      )
    ).rejects.toThrow(ProcessingError);
  });

  it("paginates explicit page breaks cleanly", () => {
    const blocks = parseSanitizedHtmlToBlocks(
      `<p>First page</p><div class="page-break"></div><p>Second page</p>`,
      "#111827"
    );
    const pages = paginateLayoutBlocks(
      blocks,
      DEFAULT_HTML_TO_PDF_OPTIONS,
      resolvePageDimensionsPt("a4", "portrait"),
      createDeterministicTextBackend()
    );
    expect(pages).toHaveLength(2);
  });
});

