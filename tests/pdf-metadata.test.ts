import { degrees, PDFDocument, PDFName, PDFString, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  EMPTY_PDF_METADATA,
  inspectPdfMetadataBytes,
  normalizeBcp47LanguageTag,
  updatePdfMetadataBytes,
} from "@/lib/processors/pdf/pdf-metadata";
import { protectPdfBytes } from "@/lib/processors/pdf/protect-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSampleMetadataPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page1 = doc.addPage([300, 400]);
  page1.drawRectangle({ x: 20, y: 20, width: 50, height: 50, color: rgb(0, 0.5, 0.3) });
  page1.setRotation(degrees(90));
  const page2 = doc.addPage([500, 700]);
  page2.setRotation(degrees(180));

  doc.setTitle("Original Title");
  doc.setAuthor("Original Author");
  doc.setSubject("Original Subject");
  doc.setKeywords(["alpha", "beta"]);
  doc.setCreator("Original Creator");
  doc.setProducer("Original Producer");
  doc.setCreationDate(new Date("2025-01-15T10:30:00.000Z"));
  doc.setModificationDate(new Date("2025-02-20T14:45:00.000Z"));

  return doc.save();
}

describe("PDF Metadata Editor processor", () => {
  it("extracts existing metadata and page count accurately", async () => {
    const bytes = await createSampleMetadataPdf();
    const inspected = await inspectPdfMetadataBytes(bytes, "doc.pdf");

    expect(inspected.filename).toBe("doc.pdf");
    expect(inspected.pageCount).toBe(2);
    expect(inspected.metadata.title).toBe("Original Title");
    expect(inspected.metadata.author).toBe("Original Author");
    expect(inspected.metadata.subject).toBe("Original Subject");
    expect(inspected.metadata.keywords).toContain("alpha");
    expect(inspected.metadata.creator).toBe("Original Creator");
    expect(inspected.metadata.producer).toBe("Original Producer");
    expect(inspected.metadata.creationDate).toBe("2025-01-15T10:30");
    expect(inspected.metadata.modificationDate).toBe("2025-02-20T14:45");
  });

  it("updates only requested fields while preserving untouched metadata, dimensions, and rotation", async () => {
    const bytes = await createSampleMetadataPdf();
    const snapshot = new Uint8Array(bytes);

    const res = await updatePdfMetadataBytes(bytes, "report.pdf", {
      title: "Updated Title",
      author: "Updated Author",
    });

    expect(bytes).toEqual(snapshot);
    expect(res.filename).toBe("report-metadata.pdf");

    const outBytes = new Uint8Array(await res.blob.arrayBuffer());
    const inspected = await inspectPdfMetadataBytes(outBytes, res.filename);
    expect(inspected.metadata.title).toBe("Updated Title");
    expect(inspected.metadata.author).toBe("Updated Author");
    expect(inspected.metadata.subject).toBe("Original Subject");
    expect(inspected.metadata.creator).toBe("Original Creator");
    expect(inspected.metadata.producer).toBe("Original Producer");
    expect(inspected.metadata.creationDate).toBe("2025-01-15T10:30");

    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 300, height: 400 });
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 500, height: 700 });
    expect(outDoc.getPage(1).getRotation().angle).toBe(180);
  });

  it("edits subject, keywords, creator, producer, dates, language, and Unicode text", async () => {
    const bytes = await createSampleMetadataPdf();
    const res = await updatePdfMetadataBytes(bytes, "unicode.pdf", {
      title: "কাগজকিট নথি • KagojKit",
      author: "আরিফ রহমান",
      subject: "প্রবেশপত্র ও নথি",
      keywords: "pdf, বাংলা, metadata",
      creator: "KagojKit Studio",
      producer: "KagojKit Client Engine",
      creationDate: "2026-05-01T08:15",
      modificationDate: "2026-06-10T16:40",
      language: "bn-IN",
    });

    const outBytes = new Uint8Array(await res.blob.arrayBuffer());
    const inspected = await inspectPdfMetadataBytes(outBytes, res.filename);
    expect(inspected.metadata.title).toBe("কাগজকিট নথি • KagojKit");
    expect(inspected.metadata.author).toBe("আরিফ রহমান");
    expect(inspected.metadata.subject).toBe("প্রবেশপত্র ও নথি");
    expect(inspected.metadata.keywords).toContain("বাংলা");
    expect(inspected.metadata.creator).toBe("KagojKit Studio");
    expect(inspected.metadata.producer).toBe("KagojKit Client Engine");
    expect(inspected.metadata.creationDate).toBe("2026-05-01T08:15");
    expect(inspected.metadata.modificationDate).toBe("2026-06-10T16:40");
    expect(inspected.metadata.language).toBe("bn-IN");
  });

  it("clears all metadata fields safely when empty values are applied", async () => {
    const bytes = await createSampleMetadataPdf();
    const res = await updatePdfMetadataBytes(
      bytes,
      "cleaned.pdf",
      EMPTY_PDF_METADATA
    );

    const outBytes = new Uint8Array(await res.blob.arrayBuffer());
    const inspected = await inspectPdfMetadataBytes(outBytes, res.filename);
    expect(inspected.metadata).toEqual(EMPTY_PDF_METADATA);
    expect(inspected.pageCount).toBe(2);
  });

  it("rejects corrupt, invalid-date, and encrypted PDFs gracefully", async () => {
    await expect(
      inspectPdfMetadataBytes(new Uint8Array([1, 2, 3, 4]), "bad.pdf")
    ).rejects.toThrow(ProcessingError);

    const bytes = await createSampleMetadataPdf();
    await expect(
      updatePdfMetadataBytes(bytes, "doc.pdf", {
        creationDate: "not-a-valid-date",
      })
    ).rejects.toThrow(ProcessingError);

    const protectedRes = await protectPdfBytes(bytes, "locked.pdf", {
      password: "secret",
      confirmPassword: "secret",
    });
    const lockedBytes = new Uint8Array(await protectedRes.blob.arrayBuffer());
    await expect(
      inspectPdfMetadataBytes(lockedBytes, "locked.pdf")
    ).rejects.toThrow(ProcessingError);
  });

  it("validates and canonicalizes BCP-47 language tags and rejects malformed tags", () => {
    const validCases: Array<[string, string]> = [
      ["en", "en"],
      ["en-us", "en-US"],
      ["bn-in", "bn-IN"],
      ["hi-in", "hi-IN"],
      ["zh-hans", "zh-Hans"],
      ["zh-hant-tw", "zh-Hant-TW"],
      ["sr-latn-rs", "sr-Latn-RS"],
      ["es-419", "es-419"],
    ];

    for (const [input, expected] of validCases) {
      expect(normalizeBcp47LanguageTag(input)).toBe(expected);
    }

    expect(normalizeBcp47LanguageTag("")).toBeNull();
    expect(normalizeBcp47LanguageTag("   ")).toBeNull();

    const invalidCases = [
      "en US",
      "en--US",
      "invalid_tag",
      "spaces",
      "en-",
      "-en",
      "123",
      "a",
    ];
    for (const bad of invalidCases) {
      expect(() => normalizeBcp47LanguageTag(bad)).toThrow(ProcessingError);
    }
  });

  it("canonicalizes Bengali/Hindi language tags, clears empty /Lang, and preserves existing unusual /Lang on unrelated updates", async () => {
    const bytes = await createSampleMetadataPdf();

    // Hindi canonicalization
    const hiRes = await updatePdfMetadataBytes(bytes, "hi.pdf", {
      language: "hi-in",
    });
    const hiInspected = await inspectPdfMetadataBytes(
      new Uint8Array(await hiRes.blob.arrayBuffer()),
      "hi.pdf"
    );
    expect(hiInspected.metadata.language).toBe("hi-IN");

    // Bengali canonicalization
    const bnRes = await updatePdfMetadataBytes(bytes, "bn.pdf", {
      language: "bn-in",
    });
    const bnInspected = await inspectPdfMetadataBytes(
      new Uint8Array(await bnRes.blob.arrayBuffer()),
      "bn.pdf"
    );
    expect(bnInspected.metadata.language).toBe("bn-IN");

    // Reject invalid tag on update
    await expect(
      updatePdfMetadataBytes(bytes, "bad-lang.pdf", { language: "invalid_tag" })
    ).rejects.toThrow(ProcessingError);

    // Clear /Lang with empty string
    const clearedRes = await updatePdfMetadataBytes(
      new Uint8Array(await bnRes.blob.arrayBuffer()),
      "cleared.pdf",
      { language: "" }
    );
    const clearedInspected = await inspectPdfMetadataBytes(
      new Uint8Array(await clearedRes.blob.arrayBuffer()),
      "cleared.pdf"
    );
    expect(clearedInspected.metadata.language).toBe("");

    // Preserve existing unusual /Lang when performing an unrelated partial update
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    doc.catalog.set(PDFName.of("Lang"), PDFString.of("legacy_custom_lang"));
    const unusualBytes = await doc.save();

    const partialRes = await updatePdfMetadataBytes(unusualBytes, "partial.pdf", {
      title: "New Title Only",
    });
    const partialInspected = await inspectPdfMetadataBytes(
      new Uint8Array(await partialRes.blob.arrayBuffer()),
      "partial.pdf"
    );
    expect(partialInspected.metadata.title).toBe("New Title Only");
    expect(partialInspected.metadata.language).toBe("legacy_custom_lang");
  });
});
