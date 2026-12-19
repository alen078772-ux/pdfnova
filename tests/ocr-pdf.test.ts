import { existsSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDocument, PDFRawStream, degrees } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  OCR_LANGUAGE_OPTIONS,
  OCR_LOCAL_CORE_PATH,
  OCR_LOCAL_LANG_PATH,
  OCR_LOCAL_WORKER_PATH,
  createBrowserOcrBackend,
  mapOcrBboxToPdfPlacement,
  normalizeTesseractData,
  runOcrPdfBytes,
  validateOcrLanguage,
  validateOcrPdfInput,
  type OcrBackend,
} from "@/lib/processors/pdf/ocr-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSamplePdfBytes(
  pageCount = 2,
  rotationAngle = 0
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([595, 842]);
    if (rotationAngle !== 0) {
      page.setRotation(degrees(rotationAngle));
    }
  }
  return doc.save();
}

describe("OCR PDF processor", () => {
  it("validates OCR languages and configures local worker/core paths", () => {
    expect(OCR_LANGUAGE_OPTIONS.map((o) => o.code)).toEqual([
      "eng",
      "ben",
      "hin",
      "eng+ben",
      "eng+hin",
    ]);
    expect(validateOcrLanguage("eng")).toBe("eng");
    expect(validateOcrLanguage("ben")).toBe("ben");
    expect(validateOcrLanguage("hin")).toBe("hin");
    expect(() => validateOcrLanguage("xyz")).toThrow(ProcessingError);
    expect(OCR_LOCAL_WORKER_PATH).toBe("/tesseract/worker.min.js");
    expect(OCR_LOCAL_CORE_PATH).toBe("/tesseract");
  });

  it("rejects empty, malformed, and encrypted PDFs", async () => {
    await expect(
      validateOcrPdfInput(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateOcrPdfInput(
        new TextEncoder().encode("NOT A PDF"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateOcrPdfInput(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);
  });

  it("normalizes Tesseract blocks/words and maps bounding boxes across rotations", () => {
    const normalized = normalizeTesseractData({
      text: "Hello KagojKit",
      confidence: 88.5,
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    {
                      text: "Hello",
                      confidence: 91,
                      bbox: { x0: 100, y0: 50, x1: 200, y1: 80 },
                    },
                    {
                      text: "KagojKit",
                      confidence: 86,
                      bbox: { x0: 210, y0: 50, x1: 350, y1: 80 },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(normalized.text).toBe("Hello KagojKit");
    expect(normalized.words).toHaveLength(2);
    expect(normalized.confidence).toBe(88.5);

    const rot0 = mapOcrBboxToPdfPlacement(
      { x0: 100, y0: 100, x1: 300, y1: 140 },
      1000,
      1000,
      500,
      800,
      0
    );
    expect(rot0.x).toBeCloseTo(50, 1);
    expect(rot0.y).toBeCloseTo(688, 1);
    expect(rot0.rotateDeg).toBe(0);

    const rot90 = mapOcrBboxToPdfPlacement(
      { x0: 100, y0: 100, x1: 300, y1: 140 },
      1000,
      1000,
      500,
      800,
      90
    );
    expect(rot90.rotateDeg).toBe(90);

    const rot180 = mapOcrBboxToPdfPlacement(
      { x0: 100, y0: 100, x1: 300, y1: 140 },
      1000,
      1000,
      500,
      800,
      180
    );
    expect(rot180.rotateDeg).toBe(180);

    const rot270 = mapOcrBboxToPdfPlacement(
      { x0: 100, y0: 100, x1: 300, y1: 140 },
      1000,
      1000,
      500,
      800,
      270
    );
    expect(rot270.rotateDeg).toBe(270);
  });

  it("processes multipage PDFs, handles empty/low-confidence pages, cleans up workers/canvases, and verifies searchable text", async () => {
    const pdfBytes = await createSamplePdfBytes(3, 90);
    const releaseSpy = vi.fn();
    const terminateSpy = vi.fn(async () => {});
    let extractedOverlayCheck = "";

    const mockBackend: OcrBackend = {
      async createWorker() {
        return {
          async recognize(canvas) {
            const marker = (canvas as Uint8Array)[0];
            if (marker === 1) {
              return {
                text: "Invoice Number 402",
                confidence: 92,
                words: [
                  {
                    text: "Invoice",
                    confidence: 94,
                    bbox: { x0: 50, y0: 50, x1: 150, y1: 80 },
                  },
                  {
                    text: "402",
                    confidence: 90,
                    bbox: { x0: 160, y0: 50, x1: 220, y1: 80 },
                  },
                ],
              };
            }
            if (marker === 2) {
              return { text: "", confidence: 0, words: [] };
            }
            return {
              text: "বাংলা টেক্সট",
              confidence: 48,
              words: [
                {
                  text: "বাংলা",
                  confidence: 48,
                  bbox: { x0: 40, y0: 40, x1: 120, y1: 70 },
                },
              ],
            };
          },
          terminate: terminateSpy,
        };
      },
      async renderPdfPages(_bytes, targetPages) {
        return {
          totalPages: 3,
          pages: targetPages.map((p) => ({
            pageNumber: p,
            canvas: new Uint8Array([p]),
            width: 1000,
            height: 1400,
            release: releaseSpy,
          })),
        };
      },
      async extractTextFromPdfBytes(outBytes) {
        const doc = await PDFDocument.load(outBytes);
        const contents = doc.getPage(0).node.Contents();
        const streams: PDFRawStream[] = [];
        if (contents instanceof PDFRawStream) {
          streams.push(contents);
        } else if (contents instanceof PDFArray) {
          for (let i = 0; i < contents.size(); i += 1) {
            const resolved = doc.context.lookup(contents.get(i));
            if (resolved instanceof PDFRawStream) {
              streams.push(resolved);
            }
          }
        }
        const decodedChunks = streams.map((s) =>
          inflateSync(s.contents).toString("latin1")
        );
        const joined = decodedChunks.join("\n");
        const hexMatches = [...joined.matchAll(/<([0-9a-fA-F]+)>/g)].map((m) =>
          Buffer.from(m[1], "hex").toString("latin1")
        );
        extractedOverlayCheck = `${joined}\n${hexMatches.join(" ")}`;
        return extractedOverlayCheck.includes("Invoice")
          ? "Invoice 402"
          : "";
      },
    };

    const result = await runOcrPdfBytes(
      pdfBytes,
      "scan.pdf",
      { language: "eng+ben" },
      mockBackend
    );

    expect(result.totalPagesInPdf).toBe(3);
    expect(result.processedPagesCount).toBe(3);
    expect(result.pageSummaries[0].status).toBe("ocr_ok");
    expect(result.pageSummaries[1].status).toBe("no_text");
    expect(result.pageSummaries[2].status).toBe("low_confidence");
    expect(result.extractedText).toContain("Invoice Number 402");
    expect(result.extractedText).toContain("বাংলা টেক্সট");
    expect(result.verifiedSearchable).toBe(true);
    expect(result.warnings.some((w) => w.includes("low OCR confidence"))).toBe(
      true
    );
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalled();

    const outBytes = new Uint8Array(
      await result.searchablePdf.blob.arrayBuffer()
    );
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
  });

  it("handles worker initialization errors and cancellation cleanly", async () => {
    const pdfBytes = await createSamplePdfBytes(1);

    const failingBackend: OcrBackend = {
      async createWorker() {
        throw new ProcessingError("Failed to initialize OCR language data.");
      },
      async renderPdfPages() {
        return { totalPages: 1, pages: [] };
      },
      async extractTextFromPdfBytes() {
        return "";
      },
    };

    await expect(
      runOcrPdfBytes(pdfBytes, "scan.pdf", { language: "eng" }, failingBackend)
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();

    await expect(
      runOcrPdfBytes(
        pdfBytes,
        "scan.pdf",
        { language: "eng", signal: controller.signal },
        failingBackend
      )
    ).rejects.toThrow("cancelled");
  });

  it("bundles local eng/ben/hin OCR assets and reports local-asset errors without misleading network wording", async () => {
    const publicDir = path.resolve(process.cwd(), "public");
    expect(existsSync(path.join(publicDir, OCR_LOCAL_WORKER_PATH))).toBe(true);
    expect(existsSync(path.join(publicDir, OCR_LOCAL_CORE_PATH))).toBe(true);
    for (const lang of ["eng", "ben", "hin"]) {
      const trainedDataPath = path.join(
        publicDir,
        OCR_LOCAL_LANG_PATH,
        `${lang}.traineddata.gz`
      );
      expect(existsSync(trainedDataPath)).toBe(true);
    }

    const createWorkerMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("simulated wasm init failure"));
    vi.doMock("tesseract.js", () => ({
      createWorker: createWorkerMock,
    }));

    try {
      const backend = createBrowserOcrBackend();
      let caught: unknown;
      try {
        await backend.createWorker("ben");
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ProcessingError);
      const message = (caught as Error).message;
      expect(message).toContain(`bundled local OCR assets for language "ben"`);
      expect(message).toContain(OCR_LOCAL_LANG_PATH);
      expect(message).toContain("simulated wasm init failure");
      expect(message.toLowerCase()).not.toContain("ensure network access");
      expect(createWorkerMock).toHaveBeenCalledWith(
        "ben",
        undefined,
        expect.objectContaining({
          workerPath: OCR_LOCAL_WORKER_PATH,
          corePath: OCR_LOCAL_CORE_PATH,
          langPath: OCR_LOCAL_LANG_PATH,
          workerBlobURL: false,
        })
      );
    } finally {
      vi.doUnmock("tesseract.js");
      vi.resetModules();
    }
  });
});

