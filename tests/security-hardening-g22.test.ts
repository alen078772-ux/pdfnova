import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { encryptPDF } from "@pdfsmaller/pdf-encrypt-lite";
import {
  assertSafeImageDimensions,
  MAX_SAFE_IMAGE_DIMENSION,
  sanitizeBaseName,
  sanitizeDownloadFilename,
  validateMagicSignature,
} from "@/lib/processors/shared/files";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import { getErrorMessage, ProcessingError } from "@/lib/processors/shared/errors";
import { validateIncomingFiles } from "@/lib/upload-validation";
import { redactPdfBytes } from "@/lib/processors/pdf/redact-pdf";
import {
  inspectPdfDocumentBytes,
  updatePdfMetadataBytes,
} from "@/lib/processors/pdf/pdf-metadata";
import { flattenPdfBytes } from "@/lib/processors/pdf/flatten-pdf";
import type { ToolUploadConfig } from "@/types/file-tool";

// 1x1 transparent PNG
const VALID_1X1_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const PDF_UPLOAD_CONFIG: ToolUploadConfig = {
  acceptExtensions: [".pdf"],
  acceptMimeTypes: ["application/pdf"],
  maxFileSizeBytes: 10 * 1024 * 1024,
  multiple: false,
  uploadInstruction: "Select PDF",
  inputGuidance: "PDF up to 10 MB",
};

describe("Phase G.22 Security, Privacy & Input Hardening", () => {
  describe("Filename sanitization & path traversal protection", () => {
    it("strips path traversal, control characters, and Windows reserved names", () => {
      expect(sanitizeBaseName("../../etc/passwd.pdf")).toBe("passwd");
      expect(sanitizeBaseName("C:\\Users\\test\\..\\secret\\con.pdf")).toBe(
        "con-file"
      );
      expect(sanitizeBaseName("nul.docx")).toBe("nul-file");
      expect(sanitizeBaseName(".hidden\x00\nfile.pdf")).toBe("hiddenfile");
      expect(sanitizeBaseName("বাংলা-নথি.pdf")).toBe("document");
      expect(sanitizeBaseName("a".repeat(220) + ".pdf").length).toBeLessThanOrEqual(
        120
      );
    });

    it("produces safe download filenames while preserving extensions", () => {
      expect(sanitizeDownloadFilename("../../evil<script>.pdf")).toBe(
        "evilscript.pdf"
      );
      expect(sanitizeDownloadFilename("C:\\temp\\PRN.zip")).toBe("PRN-file.zip");
      expect(sanitizeDownloadFilename("\x00\x1f")).toBe("kagojkit-output.bin");
      expect(sanitizeDownloadFilename("my report (final).docx")).toBe(
        "my-report-final.docx"
      );
    });
  });

  describe("Magic-byte signatures, dimension bombs & upload validation", () => {
    it("validates expected magic-byte signatures accurately", () => {
      expect(
        validateMagicSignature(new TextEncoder().encode("%PDF-1.7\n"), "pdf")
      ).toBe(true);
      expect(
        validateMagicSignature(new TextEncoder().encode("NOTAPDF"), "pdf")
      ).toBe(false);
      expect(validateMagicSignature(VALID_1X1_PNG, "png")).toBe(true);
      expect(validateMagicSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "jpeg")).toBe(true);
      expect(validateMagicSignature(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "zip")).toBe(true);
      expect(
        validateMagicSignature(
          new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
          "webp"
        )
      ).toBe(true);
      expect(
        validateMagicSignature(
          new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
          "ole2"
        )
      ).toBe(true);
      expect(validateMagicSignature(new Uint8Array(0), "pdf")).toBe(false);
    });

    it("rejects image dimension bombs and invalid dimensions", () => {
      expect(() =>
        assertSafeImageDimensions(4000, 3000, "photo.png")
      ).not.toThrow();
      expect(() =>
        assertSafeImageDimensions(0, 100, "zero.png")
      ).toThrowError(ProcessingError);
      expect(() =>
        assertSafeImageDimensions(
          MAX_SAFE_IMAGE_DIMENSION + 1,
          100,
          "wide-bomb.png"
        )
      ).toThrowError(ProcessingError);
      expect(() =>
        assertSafeImageDimensions(15000, 15000, "pixel-bomb.png")
      ).toThrowError(ProcessingError);
    });

    it("sanitizes error messages and upload validation output", () => {
      const longDump = new Error("X".repeat(300));
      expect(getErrorMessage(longDump, "Safe fallback")).toBe("Safe fallback");

      const ctrlFile = new File([], "bad\n\r\x00name.pdf", {
        type: "application/pdf",
      });
      const res = validateIncomingFiles([ctrlFile], [], PDF_UPLOAD_CONFIG);
      expect(res.acceptedCount).toBe(0);
      expect(res.rejectedCount).toBe(1);
      expect(res.errorMessage).not.toContain("\n");
      expect(res.errorMessage).not.toContain("\x00");
    });
  });

  describe("PDF security regression: redaction, forms, metadata, malformed & encrypted", () => {
    it("removes residual text, metadata, XMP, AcroForm, and annotations on redacted pages", async () => {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const page = doc.addPage([612, 792]);
      page.drawText("SECRET-SSN-123-45-6789", { x: 50, y: 700, font, size: 14 });

      doc.setTitle("Confidential Title");
      doc.setAuthor("Sensitive Author");
      doc.setSubject("Private Subject");
      doc.setKeywords(["secret-keyword"]);

      // Add AcroForm field and an XMP Metadata entry + EmbeddedFiles Names entry
      const form = doc.getForm();
      const field = form.createTextField("secret_field");
      field.setText("HiddenFormValue");
      field.addToPage(page, { x: 50, y: 600, width: 150, height: 24 });

      const xmpRef = doc.context.register(
        doc.context.flateStream("<x:xmpmeta>SecretXMP</x:xmpmeta>")
      );
      doc.catalog.set(PDFName.of("Metadata"), xmpRef);

      const embeddedStream = doc.context.flateStream("secret-attachment-bytes");
      const embeddedRef = doc.context.register(embeddedStream);
      const namesDict = doc.context.obj({
        EmbeddedFiles: doc.context.obj({
          Names: [PDFString.of("secret.txt"), embeddedRef],
        }),
      });
      doc.catalog.set(PDFName.of("Names"), doc.context.register(namesDict));

      const sourceBytes = await doc.save({ useObjectStreams: false });

      const result = await redactPdfBytes(
        sourceBytes,
        "confidential.pdf",
        {
          regions: [
            {
              id: "r1",
              pageIndex: 0,
              xNorm: 0.05,
              yNorm: 0.05,
              widthNorm: 0.5,
              heightNorm: 0.2,
              fill: "black",
            },
          ],
          clearMetadata: true,
        },
        async () => ({
          pngBytes: VALID_1X1_PNG,
          visualWidthPt: 612,
          visualHeightPt: 792,
        })
      );

      const outBytes = new Uint8Array(await result.blob.arrayBuffer());
      const outText = new TextDecoder("latin1").decode(outBytes);

      expect(outText.startsWith("%PDF-")).toBe(true);
      expect(outText).not.toContain("SECRET-SSN-123-45-6789");
      expect(outText).not.toContain("Confidential Title");
      expect(outText).not.toContain("Sensitive Author");
      expect(outText).not.toContain("Private Subject");
      expect(outText).not.toContain("secret-keyword");
      expect(outText).not.toContain("HiddenFormValue");
      expect(outText).not.toContain("SecretXMP");

      const reloaded = await PDFDocument.load(outBytes);
      expect(reloaded.getPageCount()).toBe(1);
      expect(reloaded.catalog.has(PDFName.of("Metadata"))).toBe(false);
      expect(reloaded.catalog.has(PDFName.of("AcroForm"))).toBe(false);
      expect(reloaded.catalog.has(PDFName.of("Names"))).toBe(false);

      const inspection = await inspectPdfDocumentBytes(outBytes, result.filename);
      expect(inspection.hasAcroForm).toBe(false);
      expect(inspection.formFieldCount).toBe(0);
      expect(inspection.totalAnnotationCount).toBe(0);
      expect(inspection.metadata.title).toBe("");
      expect(inspection.metadata.author).toBe("");
    });

    it("flattens interactive form fields and removes AcroForm from output", async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([400, 400]);
      const form = doc.getForm();
      const field = form.createTextField("applicant_name");
      field.setText("Jane Doe");
      field.addToPage(page, { x: 40, y: 300, width: 180, height: 24 });

      const sourceBytes = await doc.save();
      const execution = await flattenPdfBytes(sourceBytes, "form.pdf");
      const outBytes = new Uint8Array(await execution.result.blob.arrayBuffer());

      const inspection = await inspectPdfDocumentBytes(
        outBytes,
        execution.result.filename
      );
      expect(inspection.pageCount).toBe(1);
      expect(inspection.formFieldCount).toBe(0);
      expect(inspection.totalAnnotationCount).toBe(0);
    });

    it("clears Info metadata and XMP Metadata stream when clearAll is enabled", async () => {
      const doc = await PDFDocument.create();
      doc.addPage([300, 300]);
      doc.setTitle("Secret Doc");
      doc.setAuthor("Alice");
      doc.catalog.set(
        PDFName.of("Metadata"),
        doc.context.register(doc.context.flateStream("<xmp>hidden</xmp>"))
      );
      const sourceBytes = await doc.save();

      const result = await updatePdfMetadataBytes(sourceBytes, "meta.pdf", {
        title: "",
        author: "",
        subject: "",
        keywords: "",
        creator: "",
        producer: "",
        creationDate: "",
        modificationDate: "",
        language: "",
        clearXmpMetadata: true,
      });

      const outBytes = new Uint8Array(await result.blob.arrayBuffer());
      const reloaded = await PDFDocument.load(outBytes);
      expect(reloaded.catalog.has(PDFName.of("Metadata"))).toBe(false);
      expect(reloaded.getTitle() ?? "").toBe("");
      expect(reloaded.getAuthor() ?? "").toBe("");
    });

    it("rejects empty and malformed PDFs cleanly without leaking parser internals", async () => {
      await expect(
        loadPdfDocument(new Uint8Array(0), "empty.pdf")
      ).rejects.toThrowError(/empty/i);

      await expect(
        loadPdfDocument(new TextEncoder().encode("<html>not pdf</html>"), "fake.pdf")
      ).rejects.toThrowError(/valid PDF document/i);

      await expect(
        loadPdfDocument(
          new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<< /Broken >>\n"),
          "corrupt.pdf"
        )
      ).rejects.toThrowError(ProcessingError);
    });

    it("handles encrypted/password-protected PDFs safely", async () => {
      const doc = await PDFDocument.create();
      doc.addPage([300, 300]);
      const plainBytes = await doc.save();
      const encryptedBytes = await encryptPDF(plainBytes, "user-pass", "owner-pass");

      await expect(
        loadPdfDocument(encryptedBytes, "locked.pdf")
      ).rejects.toThrowError(/password-protected|encrypted/i);

      const report = await inspectPdfDocumentBytes(encryptedBytes, "locked.pdf");
      expect(report.isEncrypted).toBe(true);
      expect(report.warnings.length).toBeGreaterThan(0);
    });
  });
});
