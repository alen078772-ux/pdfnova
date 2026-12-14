import { inflateSync } from "node:zlib";
import { PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  OCR_LOCAL_CORE_PATH,
  OCR_LOCAL_LANG_PATH,
  OCR_LOCAL_WORKER_PATH,
  OCR_QUALITY_PRESETS,
  resolveOcrRenderScale,
  runEnhancedOcrPdfBytes,
  type OcrBackend,
} from "@/lib/ocr-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSamplePdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("OCR PDF (local WASM & lang-data wrapper)", () => {
  it("configures local worker, core, and language-data paths plus DPI quality presets", () => {
    expect(OCR_LOCAL_WORKER_PATH).toBe("/tesseract/worker.min.js");
    expect(OCR_LOCAL_CORE_PATH).toBe("/tesseract");
    expect(OCR_LOCAL_LANG_PATH).toBe("/tesseract/lang-data");
    expect(OCR_QUALITY_PRESETS.map((p) => p.id)).toEqual([
      "standard",
      "high",
      "ultra",
    ]);
    expect(resolveOcrRenderScale({ language: "eng", qualityPreset: "standard" })).toBe(1.5);
    expect(resolveOcrRenderScale({ language: "eng", qualityPreset: "high" })).toBe(2.0);
    expect(resolveOcrRenderScale({ language: "eng", qualityPreset: "ultra" })).toBe(2.5);
  });

  it("performs multipage English & Bengali OCR, builds searchable PDF, and cleans up workers/canvases", async () => {
    const pdfBytes = await createSamplePdfBytes(2);
    const releaseSpy = vi.fn();
    const terminateSpy = vi.fn(async () => {});

    const mockBackend: OcrBackend = {
      async createWorker() {
        return {
          async recognize(canvas) {
            const p = (canvas as Uint8Array)[0];
            return p === 1
              ? {
                  text: "English OCR Verified",
                  confidence: 94,
                  words: [
                    {
                      text: "English",
                      confidence: 95,
                      bbox: { x0: 40, y0: 40, x1: 120, y1: 70 },
                    },
                    {
                      text: "Verified",
                      confidence: 93,
                      bbox: { x0: 130, y0: 40, x1: 220, y1: 70 },
                    },
                  ],
                }
              : {
                  text: "বাংলা ওসিআর",
                  confidence: 88,
                  words: [
                    {
                      text: "বাংলা",
                      confidence: 88,
                      bbox: { x0: 40, y0: 40, x1: 100, y1: 70 },
                    },
                  ],
                };
          },
          terminate: terminateSpy,
        };
      },
      async renderPdfPages(_bytes, targetPages) {
        return {
          totalPages: 2,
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
            if (resolved instanceof PDFRawStream) streams.push(resolved);
          }
        }
        const joined = streams
          .map((s) => inflateSync(s.contents).toString("latin1"))
          .join("\n");
        const hexDecoded = [...joined.matchAll(/<([0-9a-fA-F]+)>/g)]
          .map((m) => Buffer.from(m[1], "hex").toString("latin1"))
          .join(" ");
        return `${joined}\n${hexDecoded}`.includes("Verified")
          ? "English Verified"
          : "";
      },
    };

    const result = await runEnhancedOcrPdfBytes(
      pdfBytes,
      "ScannedMix.pdf",
      { language: "eng+ben", qualityPreset: "high" },
      mockBackend
    );

    expect(result.processedPagesCount).toBe(2);
    expect(result.verifiedSearchable).toBe(true);
    expect(result.extractedText).toContain("English OCR Verified");
    expect(result.extractedText).toContain("বাংলা ওসিআর");
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

    const outDoc = await PDFDocument.load(
      new Uint8Array(await result.searchablePdf.blob.arrayBuffer())
    );
    expect(outDoc.getPageCount()).toBe(2);
  });

  it("rejects invalid/empty PDFs and supports AbortController cancellation", async () => {
    await expect(
      runEnhancedOcrPdfBytes(new Uint8Array(0), "empty.pdf", { language: "eng" })
    ).rejects.toThrow(ProcessingError);

    await expect(
      runEnhancedOcrPdfBytes(new TextEncoder().encode("BAD"), "bad.pdf", {
        language: "eng",
      })
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      runEnhancedOcrPdfBytes(
        await createSamplePdfBytes(1),
        "ok.pdf",
        { language: "eng", signal: controller.signal }
      )
    ).rejects.toThrow("cancelled");
  });
});

