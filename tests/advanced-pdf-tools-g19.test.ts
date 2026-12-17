import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  fillPdfFormBytes,
  inspectPdfFormBytes,
} from "@/lib/processors/pdf/fill-pdf-forms";
import {
  flattenPdfBytes,
  inspectPdfForFlattenBytes,
} from "@/lib/processors/pdf/flatten-pdf";
import {
  A4_PAGE_SIZE,
  createPdfFormBytes,
  validateFormFieldSpecs,
  type FormFieldSpec,
} from "@/lib/processors/pdf/pdf-form-creator";
import {
  alignDocumentPages,
  buildComparisonReport,
  inspectPdfForCompare,
} from "@/lib/processors/pdf/compare-pdf";
import { repairPdfBytes } from "@/lib/processors/pdf/repair-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSampleFormPdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page1 = doc.addPage([595, 842]);
  const page2 = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  page1.drawText("Existing Static Header", {
    x: 50,
    y: 780,
    size: 14,
    font,
    color: rgb(0, 0, 0),
  });
  page2.drawText("Page 2 Static Content", {
    x: 50,
    y: 780,
    size: 14,
    font,
    color: rgb(0, 0, 0),
  });

  const form = doc.getForm();

  const fullName = form.createTextField("full_name");
  fullName.setText("Initial Name");
  fullName.setMaxLength(40);
  fullName.addToPage(page1, { x: 50, y: 700, width: 220, height: 26 });

  const acceptTerms = form.createCheckBox("accept_terms");
  acceptTerms.addToPage(page1, { x: 50, y: 650, width: 18, height: 18 });

  const plan = form.createRadioGroup("plan");
  plan.addOptionToPage("basic", page1, { x: 50, y: 600, width: 16, height: 16 });
  plan.addOptionToPage("pro", page1, { x: 120, y: 600, width: 16, height: 16 });
  plan.select("basic");

  const country = form.createDropdown("country");
  country.setOptions(["Bangladesh", "India", "Japan"]);
  country.select("Bangladesh");
  country.addToPage(page2, { x: 50, y: 700, width: 180, height: 26 });

  // Unsupported field type for Fill PDF Forms (PDFOptionList)
  const tags = form.createOptionList("tags");
  tags.setOptions(["alpha", "beta"]);
  tags.addToPage(page2, { x: 50, y: 620, width: 180, height: 50 });

  return doc.save();
}

async function createPdfWithAnnotations(): Promise<Uint8Array> {
  const bytes = await createSampleFormPdfBytes();
  const doc = await PDFDocument.load(bytes);
  const page1 = doc.getPage(0);

  // Add a /Link annotation and a /Text markup annotation
  const linkAnnot = doc.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [50, 500, 200, 520],
    Border: [0, 0, 0],
    A: {
      Type: "Action",
      S: "URI",
      URI: "https://kagojkit.in",
    },
  });
  const textAnnot = doc.context.obj({
    Type: "Annot",
    Subtype: "Text",
    Rect: [250, 500, 270, 520],
    Contents: "Review note",
  });

  const existingAnnots = page1.node.lookup(PDFName.of("Annots"));
  if (existingAnnots && "push" in existingAnnots) {
    const pushFn = (existingAnnots as { push: (v: unknown) => void }).push.bind(
      existingAnnots
    );
    pushFn(doc.context.register(linkAnnot));
    pushFn(doc.context.register(textAnnot));
  }

  return doc.save();
}

describe("Phase G.19 Advanced PDF Tools", () => {
  describe("Feature A — Fill PDF Forms", () => {
    it("detects text, checkbox, radio, dropdown, and unsupported fields across multiple pages", async () => {
      const bytes = await createSampleFormPdfBytes();
      const inspected = await inspectPdfFormBytes(bytes, "Application Form.pdf");

      expect(inspected.hasForm).toBe(true);
      expect(inspected.pageCount).toBe(2);
      expect(inspected.supportedCount).toBe(4);
      expect(inspected.unsupportedCount).toBe(1);

      const byName = new Map(inspected.fields.map((f) => [f.name, f]));
      expect(byName.get("full_name")?.kind).toBe("text");
      expect(byName.get("full_name")?.value).toBe("Initial Name");
      expect(byName.get("accept_terms")?.kind).toBe("checkbox");
      expect(byName.get("accept_terms")?.value).toBe(false);
      expect(byName.get("plan")?.kind).toBe("radio");
      expect(byName.get("plan")?.value).toBe("basic");
      expect(byName.get("country")?.kind).toBe("dropdown");
      expect(byName.get("country")?.value).toBe("Bangladesh");
      expect(byName.get("tags")?.kind).toBe("unsupported");
    });

    it("fills supported fields, preserves existing content and unsupported fields, and handles Unicode filenames", async () => {
      const bytes = await createSampleFormPdfBytes();
      const res = await fillPdfFormBytes(bytes, "আবেদনপত্র-২০২৬.pdf", {
        full_name: "Ananya Sen",
        accept_terms: true,
        plan: "pro",
        country: "India",
        tags: "alpha",
      });

      expect(res.appliedCount).toBe(4);
      expect(res.skippedFields).toEqual(["tags"]);
      expect(res.result.blob.type).toBe("application/pdf");
      expect(res.result.filename.endsWith("-filled.pdf")).toBe(true);

      const outBytes = new Uint8Array(await res.result.blob.arrayBuffer());
      const outDoc = await PDFDocument.load(outBytes);
      expect(outDoc.getPageCount()).toBe(2);

      const outForm = outDoc.getForm();
      expect(outForm.getTextField("full_name").getText()).toBe("Ananya Sen");
      expect(outForm.getCheckBox("accept_terms").isChecked()).toBe(true);
      expect(outForm.getRadioGroup("plan").getSelected()).toBe("pro");
      expect(outForm.getDropdown("country").getSelected()).toEqual(["India"]);
    });

    it("rejects empty, corrupted, and formless PDFs gracefully", async () => {
      await expect(
        inspectPdfFormBytes(new Uint8Array(0), "empty.pdf")
      ).rejects.toThrow(ProcessingError);

      await expect(
        inspectPdfFormBytes(new Uint8Array([0x25, 0x50, 0x00]), "corrupt.pdf")
      ).rejects.toThrow(ProcessingError);

      const plainDoc = await PDFDocument.create();
      plainDoc.addPage([595, 842]);
      const plainBytes = await plainDoc.save();

      const inspected = await inspectPdfFormBytes(plainBytes, "plain.pdf");
      expect(inspected.hasForm).toBe(false);
      expect(inspected.fields).toHaveLength(0);

      await expect(
        fillPdfFormBytes(plainBytes, "plain.pdf", { a: "b" })
      ).rejects.toThrow(ProcessingError);
    });
  });

  describe("Feature B — PDF Flatten", () => {
    it("flattens form fields and non-link annotations while preserving links and verifying integrity", async () => {
      const bytes = await createPdfWithAnnotations();
      const before = await inspectPdfForFlattenBytes(bytes, "annotated.pdf");
      expect(before.pageCount).toBe(2);
      expect(before.formFieldCount).toBe(5);
      expect(before.linkAnnotationCount).toBe(1);

      const res = await flattenPdfBytes(bytes, "ফর্ম-২০২৬.pdf", {
        flattenFormFields: true,
        flattenAnnotations: true,
        preserveLinks: true,
      });

      expect(res.summary.verifiedPdfSignature).toBe(true);
      expect(res.summary.verifiedPageCount).toBe(2);
      expect(res.summary.verifiedHasFormFields).toBe(false);
      expect(res.summary.linksPreserved).toBe(1);
      expect(res.summary.verifiedRemainingAnnotations).toBe(1);
      expect(res.result.filename.endsWith("-flattened.pdf")).toBe(true);

      const outBytes = new Uint8Array(await res.result.blob.arrayBuffer());
      const outDoc = await PDFDocument.load(outBytes);
      expect(outDoc.getPageCount()).toBe(2);
    });

    it("removes all annotations including links when preserveLinks is false", async () => {
      const bytes = await createPdfWithAnnotations();
      const res = await flattenPdfBytes(bytes, "strict-flat.pdf", {
        flattenFormFields: true,
        flattenAnnotations: true,
        preserveLinks: false,
      });

      expect(res.summary.linksPreserved).toBe(0);
      expect(res.summary.verifiedRemainingAnnotations).toBe(0);
    });

    it("rejects empty or corrupted PDFs on flatten", async () => {
      await expect(
        flattenPdfBytes(new Uint8Array(0), "empty.pdf")
      ).rejects.toThrow(ProcessingError);

      await expect(
        flattenPdfBytes(new Uint8Array([1, 2, 3, 4]), "bad.pdf")
      ).rejects.toThrow(ProcessingError);
    });
  });

  describe("Feature E — PDF Form Creator", () => {
    it("validates field names, page numbers, bounds, and dropdown options", () => {
      const badSpecs: FormFieldSpec[] = [
        {
          id: "1",
          name: "bad name!",
          type: "text",
          pageNumber: 2,
          x: 500,
          y: 100,
          width: 200,
          height: 26,
        },
        {
          id: "2",
          name: "dup",
          type: "dropdown",
          pageNumber: 1,
          x: 50,
          y: 100,
          width: 150,
          height: 24,
          options: [],
        },
        {
          id: "3",
          name: "dup",
          type: "checkbox",
          pageNumber: 1,
          x: 50,
          y: 150,
          width: 18,
          height: 18,
        },
      ];

      const errors = validateFormFieldSpecs(badSpecs, [A4_PAGE_SIZE]);
      expect(errors.length).toBeGreaterThanOrEqual(4);
    });

    it("creates a standards-compatible multi-page AcroForm PDF from scratch", async () => {
      const specs: FormFieldSpec[] = [
        {
          id: "f1",
          name: "applicant_name",
          type: "text",
          pageNumber: 1,
          x: 50,
          y: 720,
          width: 240,
          height: 26,
          label: "Applicant Name",
          defaultValue: "Rohan Das",
          required: true,
          maxLength: 50,
        },
        {
          id: "f2",
          name: "consent_box",
          type: "checkbox",
          pageNumber: 1,
          x: 50,
          y: 660,
          width: 18,
          height: 18,
          label: "I agree",
          defaultChecked: true,
        },
        {
          id: "f3",
          name: "department",
          type: "dropdown",
          pageNumber: 2,
          x: 50,
          y: 700,
          width: 200,
          height: 26,
          label: "Department",
          options: ["Engineering", "Design", "Operations"],
          defaultValue: "Engineering",
        },
      ];

      const res = await createPdfFormBytes(null, "নতুন-ফর্ম.pdf", specs, {
        width: A4_PAGE_SIZE.width,
        height: A4_PAGE_SIZE.height,
        pageCount: 2,
      });

      expect(res.blob.type).toBe("application/pdf");
      expect(res.filename.endsWith("-form.pdf")).toBe(true);

      const outBytes = new Uint8Array(await res.blob.arrayBuffer());
      const outDoc = await PDFDocument.load(outBytes);
      expect(outDoc.getPageCount()).toBe(2);

      const form = outDoc.getForm();
      expect(form.getTextField("applicant_name").getText()).toBe("Rohan Das");
      expect(form.getTextField("applicant_name").isRequired()).toBe(true);
      expect(form.getCheckBox("consent_box").isChecked()).toBe(true);
      expect(form.getDropdown("department").getSelected()).toEqual([
        "Engineering",
      ]);
    });
  });

  describe("Features C & D — Compare & Repair Integration Checks", () => {
    it("compares two multi-page PDFs and generates a readable report with Unicode filenames", async () => {
      const docA = await PDFDocument.create();
      docA.addPage([595, 842]);
      const docB = await PDFDocument.create();
      docB.addPage([595, 842]);
      docB.addPage([612, 792]);

      const sumA = await inspectPdfForCompare(await docA.save(), "নথি-v1.pdf");
      const sumB = await inspectPdfForCompare(await docB.save(), "নথি-v2.pdf");
      const comparison = alignDocumentPages(
        sumA,
        ["Line 1\nOriginal"],
        sumB,
        ["Line 1\nUpdated", "New Page 2"]
      );

      expect(comparison.counts.modified).toBe(1);
      expect(comparison.counts.added).toBe(1);

      const report = buildComparisonReport(comparison);
      const reportText = await report.blob.text();
      expect(reportText).toContain("নথি-v1.pdf");
      expect(reportText).toContain("নথি-v2.pdf");
    });

    it("returns unrecoverable outcome cleanly when repair fails on corrupt bytes without mutating input", async () => {
      const corrupt = new Uint8Array([0x4e, 0x4f, 0x54, 0x5f, 0x50, 0x44, 0x46]);
      const snapshot = new Uint8Array(corrupt);

      const res = await repairPdfBytes(corrupt, "corrupt-input.pdf", {
        async recoverPages() {
          throw new Error("Invalid PDF structure");
        },
        async verifyOutput() {
          return { pagesRendered: 0, extractableTextPages: 0 };
        },
      });

      expect(res.report.outcome).toBe("unrecoverable");
      expect(res.repairedResult).toBeNull();
      expect(corrupt).toEqual(snapshot);
    });
  });
});

