import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { getToolUploadConfig } from "@/config/tool-configs";
import { mergePdfBytes } from "@/lib/processors/pdf/merge-pdf";
import { splitPdfBytes } from "@/lib/processors/pdf/split-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import {
  buildSoftwareApplicationSchema,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";
import { validateIncomingFiles } from "@/lib/upload-validation";

async function createSizedPdfFile(
  name: string,
  targetBytes: number
): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(`KagojKit Large File Test: ${name}`, {
    x: 40,
    y: 780,
    size: 16,
    font,
    color: rgb(0.1, 0.1, 0.1),
  });

  // Pad with a harmless PDF comment block after %%EOF? No, embed a binary stream
  // or metadata/raw attachment so PDFDocument.load/save preserves exact size cleanly.
  const baseBytes = await doc.save();
  if (targetBytes > baseBytes.byteLength) {
    const padSize = targetBytes - baseBytes.byteLength;
    const pad = new Uint8Array(padSize);
    pad.fill(0x20); // spaces
    const payload = new Uint8Array(baseBytes.byteLength + padSize);
    payload.set(baseBytes, 0);
    // Insert comment padding before %%EOF so PDF remains 100% valid
    const eofMarker = new TextEncoder().encode("%%EOF");
    let eofIdx = -1;
    for (let i = baseBytes.byteLength - 10; i >= 0; i -= 1) {
      if (
        baseBytes[i] === eofMarker[0] &&
        baseBytes[i + 1] === eofMarker[1] &&
        baseBytes[i + 2] === eofMarker[2] &&
        baseBytes[i + 3] === eofMarker[3] &&
        baseBytes[i + 4] === eofMarker[4]
      ) {
        eofIdx = i;
        break;
      }
    }
    if (eofIdx > 0) {
      const commentPrefix = new TextEncoder().encode("\n%");
      const tail = baseBytes.subarray(eofIdx);
      const out = new Uint8Array(
        eofIdx + commentPrefix.byteLength + padSize + 1 + tail.byteLength
      );
      out.set(baseBytes.subarray(0, eofIdx), 0);
      out.set(commentPrefix, eofIdx);
      out.set(pad, eofIdx + commentPrefix.byteLength);
      out[eofIdx + commentPrefix.byteLength + padSize] = 0x0a;
      out.set(tail, eofIdx + commentPrefix.byteLength + padSize + 1);
      return new File([out], name, { type: "application/pdf" });
    }
    payload.set(pad, baseBytes.byteLength);
    return new File([payload], name, { type: "application/pdf" });
  }
  return new File([new Uint8Array(baseBytes)], name, {
    type: "application/pdf",
  });
}

describe("Phase G.25 SEO & Structured Data", () => {
  it("builds valid SoftwareApplication and static BreadcrumbList schemas", () => {
    const app = buildSoftwareApplicationSchema({
      name: "KagojKit",
      description: "Client-side PDF and image tools",
      url: "https://kagojkit.in",
      featureList: ["100% client-side"],
    });
    expect(app["@context"]).toBe("https://schema.org");
    expect(app["@type"]).toBe("SoftwareApplication");
    expect(app.isAccessibleForFree).toBe(true);
    expect(app.offers.price).toBe("0");

    const crumb = buildStaticPageBreadcrumb("Help Center", "/help");
    expect(crumb["@type"]).toBe("BreadcrumbList");
    expect(crumb.itemListElement).toHaveLength(2);
    expect(crumb.itemListElement[1].item).toBe("https://kagojkit.in/help");

    const json = serializeJsonLd(app);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it("ensures all public static routes include BreadcrumbList JSON-LD and homepage includes SoftwareApplication", () => {
    const homeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/page.tsx"),
      "utf8"
    );
    expect(homeSrc).toContain("buildSoftwareApplicationSchema");
    expect(homeSrc).toContain('type="application/ld+json"');

    const staticRoutes = [
      "about",
      "contact",
      "donate",
      "help",
      "privacy",
      "software",
      "terms",
      "tutorials",
    ];
    for (const route of staticRoutes) {
      const src = fs.readFileSync(
        path.resolve(process.cwd(), `src/app/${route}/page.tsx`),
        "utf8"
      );
      expect(src, `${route}/page.tsx missing breadcrumb`).toContain(
        "buildStaticPageBreadcrumb"
      );
      expect(src, `${route}/page.tsx missing JSON-LD script`).toContain(
        'type="application/ld+json"'
      );
    }
  });
});

describe("Phase G.25 Large-File & Error Recovery", () => {
  it("processes 1 MB and 10 MB PDFs cleanly via splitPdf and mergePdfs", async () => {
    const smallFile = await createSizedPdfFile("small-1mb.pdf", 1024 * 1024);
    const mediumFile = await createSizedPdfFile(
      "medium-10mb.pdf",
      10 * 1024 * 1024
    );

    const splitResult = await splitPdfBytes(
      new Uint8Array(await smallFile.arrayBuffer()),
      smallFile.name,
      { mode: "range-single", pageRange: "1" }
    );
    expect(splitResult.blob.size).toBeGreaterThan(0);

    const merged = await mergePdfBytes([
      {
        name: smallFile.name,
        bytes: new Uint8Array(await smallFile.arrayBuffer()),
      },
      {
        name: mediumFile.name,
        bytes: new Uint8Array(await mediumFile.arrayBuffer()),
      },
    ]);
    expect(merged.blob.size).toBeGreaterThan(0);
    const mergedDoc = await PDFDocument.load(await merged.blob.arrayBuffer());
    expect(mergedDoc.getPageCount()).toBe(2);
  });

  it("enforces 50 MB boundary and rejects 100 MB oversized files cleanly", async () => {
    const mergeConfig = getToolUploadConfig("merge-pdf");
    const exact50Mb = new File(
      [new Uint8Array(50 * 1024 * 1024)],
      "boundary-50mb.pdf",
      { type: "application/pdf" }
    );
    const over100Mb = new File(
      [new Uint8Array(100 * 1024 * 1024)],
      "stress-100mb.pdf",
      { type: "application/pdf" }
    );

    const okRes = validateIncomingFiles([exact50Mb], [], mergeConfig);
    expect(okRes.acceptedCount).toBe(1);
    expect(okRes.errorMessage).toBeNull();

    const failRes = validateIncomingFiles([over100Mb], [], mergeConfig);
    expect(failRes.acceptedCount).toBe(0);
    expect(failRes.rejectedCount).toBe(1);
    expect(failRes.errorMessage).toContain("exceeds the 50.00 MB size limit");
  });

  it("recovers cleanly from empty, invalid-header, corrupt, and unsupported files", async () => {
    const mergeConfig = getToolUploadConfig("merge-pdf");

    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    const emptyRes = validateIncomingFiles([emptyFile], [], mergeConfig);
    expect(emptyRes.acceptedCount).toBe(0);
    expect(emptyRes.errorMessage).toContain("empty (0 bytes)");

    const exeFile = new File([new Uint8Array([0x4d, 0x5a])], "malware.exe", {
      type: "application/x-msdownload",
    });
    const exeRes = validateIncomingFiles([exeFile], [], mergeConfig);
    expect(exeRes.acceptedCount).toBe(0);
    expect(exeRes.errorMessage).toContain("not a supported file type");

    await expect(
      loadPdfDocument(new TextEncoder().encode("not a pdf"), "fake.pdf")
    ).rejects.toThrow("missing %PDF- header");

    await expect(
      loadPdfDocument(
        new TextEncoder().encode("%PDF-1.7\ncorrupt body"),
        "corrupt.pdf"
      )
    ).rejects.toThrow("could not be parsed as a valid PDF document");

    expect(
      getErrorMessage(new Error("x\u0000\u0007\n".repeat(150)), "Fallback")
    ).toBe("Fallback");
  });
});

