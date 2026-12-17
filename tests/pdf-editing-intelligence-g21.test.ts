import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  EDIT_PDF_DISCLOSURE,
  editPdfBytes,
  hasNonWinAnsiCharacters,
} from "@/lib/processors/pdf/edit-pdf";
import {
  SIGN_PDF_DISCLOSURE,
  signPdfBytes,
  visualNormToPdfRect,
} from "@/lib/processors/pdf/sign-pdf";
import {
  REDACT_PDF_DISCLOSURE,
  redactPdfBytes,
} from "@/lib/processors/pdf/redact-pdf";
import {
  inspectPdfDocumentBytes,
  inspectPdfMetadataBytes,
  updatePdfMetadataBytes,
} from "@/lib/processors/pdf/pdf-metadata";
import { protectPdfBytes } from "@/lib/processors/pdf/protect-pdf";

const ONE_BY_ONE_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0,
  0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156,
  99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66,
  96, 130,
]);

async function createMultiPageMixedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Page 1: A4 Portrait, 0 deg
  const p1 = doc.addPage([595, 842]);
  p1.drawText("SECRET-SSN-999-88-7777", { x: 50, y: 750, size: 14, font });

  // Page 2: US Letter, rotated 90 deg
  const p2 = doc.addPage([612, 792]);
  p2.setRotation(degrees(90));
  p2.drawText("PUBLIC-PAGE-TWO-CONTENT", { x: 50, y: 700, size: 12, font });

  // Page 3: Landscape, rotated 270 deg
  const p3 = doc.addPage([842, 595]);
  p3.setRotation(degrees(270));
  p3.drawText("PAGE-THREE-INTACT", { x: 50, y: 500, size: 12, font });

  doc.setTitle("Confidential Source");
  doc.setAuthor("Alice Secret");
  return doc.save();
}

describe("Phase G.21: Advanced PDF Editing & Document Intelligence", () => {
  describe("Edit PDF Reliability", () => {
    it("preserves page dimensions, rotation, and unaffected pages while handling NaN coordinates and Unicode", async () => {
      expect(EDIT_PDF_DISCLOSURE.length).toBeGreaterThanOrEqual(2);
      expect(hasNonWinAnsiCharacters("Hello World")).toBe(false);
      expect(hasNonWinAnsiCharacters("বাংলা টেক্সট")).toBe(true);

      const srcBytes = await createMultiPageMixedPdf();
      const res = await editPdfBytes(srcBytes, "mixed.pdf", {
        annotations: [
          {
            id: "t1",
            type: "text",
            pageIndex: 1,
            xNorm: Number.NaN,
            yNorm: 0.2,
            widthNorm: 0.3,
            heightNorm: 0.1,
            text: "Approved বাংলা",
            fontSize: 14,
            color: "#111827",
            fontFamily: "sans",
          },
          {
            id: "h1",
            type: "highlight",
            pageIndex: 2,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.25,
            heightNorm: 0.08,
            color: "#fef08a",
            opacity: Number.POSITIVE_INFINITY,
          },
          {
            id: "i1",
            type: "image",
            pageIndex: 0,
            xNorm: 0.5,
            yNorm: 0.5,
            widthNorm: 0.2,
            heightNorm: 0.2,
            imageBytes: ONE_BY_ONE_PNG,
            format: "png",
            opacity: 0.9,
          },
        ],
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);
      expect(outDoc.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
      expect(outDoc.getPage(1).getRotation().angle).toBe(90);
      expect(outDoc.getPage(2).getRotation().angle).toBe(270);
    });
  });

  describe("Sign PDF Reliability & Disclosures", () => {
    it("distinguishes visual signing from cryptographic signing and handles rotated/non-standard angles", async () => {
      expect(SIGN_PDF_DISCLOSURE.some((d) => d.includes("NOT apply a cryptographic"))).toBe(
        true
      );

      const snapped = visualNormToPdfRect(
        { xNorm: 0.1, yNorm: 0.1, widthNorm: 0.2, heightNorm: 0.1 },
        600,
        800,
        88
      );
      expect(snapped.rotateDegrees).toBe(90);

      const srcBytes = await createMultiPageMixedPdf();
      const signed = await signPdfBytes(
        srcBytes,
        "contract.pdf",
        {
          preserveAspectRatio: true,
          placements: [
            {
              id: "sig-1",
              pageIndex: 1,
              xNorm: 0.2,
              yNorm: 0.7,
              widthNorm: 0.3,
              heightNorm: 0.15,
              imageBytes: ONE_BY_ONE_PNG,
              format: "png",
            },
          ],
        }
      );

      const outDoc = await PDFDocument.load(await signed.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);
      expect(outDoc.getPage(1).getRotation().angle).toBe(90);
    });
  });

  describe("Redact PDF Sanitization & Residual Data Verification", () => {
    it("removes sensitive text and metadata irreversibly from redacted pages while preserving unaffected pages", async () => {
      expect(REDACT_PDF_DISCLOSURE.length).toBeGreaterThanOrEqual(2);

      const srcBytes = await createMultiPageMixedPdf();
      const redacted = await redactPdfBytes(
        srcBytes,
        "sensitive.pdf",
        {
          clearMetadata: true,
          regions: [
            {
              id: "r1",
              pageIndex: 0,
              xNorm: 0.05,
              yNorm: 0.05,
              widthNorm: 0.5,
              heightNorm: 0.1,
              fill: "black",
              label: "REDACTED",
            },
          ],
        },
        async () => ({
          pngBytes: ONE_BY_ONE_PNG,
          visualWidthPt: 595,
          visualHeightPt: 842,
        })
      );

      const outBytes = new Uint8Array(await redacted.blob.arrayBuffer());
      const rawLatin = new TextDecoder("latin1").decode(outBytes);
      // Sensitive text and metadata from page 1 must NOT exist anywhere in output bytes
      expect(rawLatin).not.toContain("SECRET-SSN-999-88-7777");
      expect(rawLatin).not.toContain("Confidential Source");
      expect(rawLatin).not.toContain("Alice Secret");

      const outDoc = await PDFDocument.load(outBytes);
      expect(outDoc.getPageCount()).toBe(3);
      expect(outDoc.getTitle() ?? "").toBe("");
      expect(outDoc.getAuthor() ?? "").toBe("");
      // Unaffected pages preserve rotation & dimensions
      expect(outDoc.getPage(1).getRotation().angle).toBe(90);
      expect(outDoc.getPage(2).getRotation().angle).toBe(270);
    });
  });

  describe("Document Inspection & Metadata Edge Cases", () => {
    it("inspects page dimensions, rotation, annotations, AcroForm, and malformed dates without mutating source", async () => {
      const doc = await PDFDocument.create();
      const p1 = doc.addPage([595, 842]);
      p1.setRotation(degrees(90));
      const p2 = doc.addPage([612, 792]);
      const form = doc.getForm();
      const tf = form.createTextField("applicant_name");
      tf.addToPage(p2, { x: 50, y: 700, width: 200, height: 24 });

      // Inject malformed CreationDate into Info dict
      const infoDict = (
        doc as unknown as { getInfoDict: () => { set: (k: PDFName, v: PDFString) => void } }
      ).getInfoDict();
      infoDict.set(PDFName.of("CreationDate"), PDFString.of("D:not-a-valid-date"));
      doc.setTitle("Inspection Test");

      const srcBytes = await doc.save();
      const snapshotBefore = srcBytes.slice();

      const report = await inspectPdfDocumentBytes(srcBytes, "inspect.pdf");
      expect(report.pageCount).toBe(2);
      expect(report.isEncrypted).toBe(false);
      expect(report.hasRotatedPages).toBe(true);
      expect(report.hasMixedDimensions).toBe(true);
      expect(report.hasAcroForm).toBe(true);
      expect(report.formFieldCount).toBe(1);
      expect(report.pages[0].rotation).toBe(90);
      expect(report.metadata.title).toBe("Inspection Test");
      expect(report.metadata.creationDate).toBe("");
      // Non-destructive: source bytes untouched
      expect(srcBytes).toEqual(snapshotBefore);

      const updated = await updatePdfMetadataBytes(srcBytes, "inspect.pdf", {
        title: "Clean\x00Title",
        language: "bn-IN",
      });
      const inspectedUpdated = await inspectPdfMetadataBytes(
        new Uint8Array(await updated.blob.arrayBuffer()),
        "updated.pdf"
      );
      expect(inspectedUpdated.metadata.title).toBe("CleanTitle");
      expect(inspectedUpdated.metadata.language).toBe("bn-IN");
    });

    it("detects encrypted PDFs during inspection and rejects empty/corrupt inputs cleanly", async () => {
      const srcBytes = await createMultiPageMixedPdf();
      const encryptedRes = await protectPdfBytes(srcBytes, "enc.pdf", {
        password: "secret",
        confirmPassword: "secret",
      });
      const encBytes = new Uint8Array(await encryptedRes.blob.arrayBuffer());
      const encReport = await inspectPdfDocumentBytes(encBytes, "enc.pdf");
      expect(encReport.isEncrypted).toBe(true);
      expect(encReport.warnings.length).toBeGreaterThan(0);

      await expect(
        inspectPdfDocumentBytes(new Uint8Array(0), "empty.pdf")
      ).rejects.toThrow();
      await expect(
        inspectPdfDocumentBytes(new Uint8Array([1, 2, 3, 4]), "corrupt.pdf")
      ).rejects.toThrow();
    });
  });
});
