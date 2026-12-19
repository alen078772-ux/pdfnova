import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatUploadBytes,
  isAcceptedUploadFile,
  isDuplicateUploadFile,
  validateIncomingFiles,
} from "@/lib/upload-validation";
import type { SelectedFileItem, ToolUploadConfig } from "@/types/file-tool";

const SINGLE_PDF_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: ["application/pdf"],
  acceptExtensions: [".pdf"],
  multiple: false,
  maxFileSizeBytes: 2 * 1024 * 1024,
  uploadInstruction: "Select or drop a PDF file.",
  inputGuidance: "Single PDF up to 2 MB.",
};

const MULTI_IMAGE_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: ["image/jpeg", "image/png"],
  acceptExtensions: [".jpg", ".jpeg", ".png"],
  multiple: true,
  maxFiles: 3,
  maxFileSizeBytes: 1024 * 1024,
  uploadInstruction: "Select or drop images.",
  inputGuidance: "JPG or PNG up to 1 MB each (max 3 files).",
};

function makeFile(
  name: string,
  size: number,
  type = "application/pdf",
  lastModified = 1000
): File {
  const bytes = new Uint8Array(size);
  return new File([bytes], name, { type, lastModified });
}

describe("Global drag-and-drop upload validation", () => {
  it("accepts valid files and formats sizes cleanly", () => {
    expect(formatUploadBytes(512)).toBe("512 B");
    expect(formatUploadBytes(2048)).toBe("2.0 KB");
    expect(formatUploadBytes(2 * 1024 * 1024)).toBe("2.00 MB");

    const pdf = makeFile("doc.pdf", 1024);
    expect(isAcceptedUploadFile(pdf, SINGLE_PDF_CONFIG)).toBe(true);

    const res = validateIncomingFiles([pdf], [], SINGLE_PDF_CONFIG);
    expect(res.acceptedCount).toBe(1);
    expect(res.rejectedCount).toBe(0);
    expect(res.errorMessage).toBeNull();
    expect(res.nextFiles[0].file.name).toBe("doc.pdf");
  });

  it("handles empty uploads without mutating existing selection", () => {
    const existing: SelectedFileItem[] = [
      { id: "1", file: makeFile("existing.pdf", 500) },
    ];
    const res = validateIncomingFiles([], existing, SINGLE_PDF_CONFIG);
    expect(res.acceptedCount).toBe(0);
    expect(res.nextFiles).toHaveLength(1);
    expect(res.errorMessage).toBeNull();
  });

  it("rejects invalid file types, empty 0-byte files, and oversized files", () => {
    const badType = makeFile("script.exe", 500, "application/octet-stream");
    const emptyFile = makeFile("empty.pdf", 0);
    const oversized = makeFile("huge.pdf", 3 * 1024 * 1024);

    const resType = validateIncomingFiles([badType], [], SINGLE_PDF_CONFIG);
    expect(resType.acceptedCount).toBe(0);
    expect(resType.errorMessage).toMatch(/not a supported file type/i);

    const resEmpty = validateIncomingFiles([emptyFile], [], SINGLE_PDF_CONFIG);
    expect(resEmpty.acceptedCount).toBe(0);
    expect(resEmpty.errorMessage).toMatch(/empty \(0 bytes\)/i);

    const resOversized = validateIncomingFiles(
      [oversized],
      [],
      SINGLE_PDF_CONFIG
    );
    expect(resOversized.acceptedCount).toBe(0);
    expect(resOversized.errorMessage).toMatch(/exceeds/i);
  });

  it("enforces single-file tool restriction when multiple files are dropped", () => {
    const first = makeFile("one.pdf", 400);
    const second = makeFile("two.pdf", 400);
    const res = validateIncomingFiles([first, second], [], SINGLE_PDF_CONFIG);

    expect(res.acceptedCount).toBe(1);
    expect(res.nextFiles).toHaveLength(1);
    expect(res.nextFiles[0].file.name).toBe("one.pdf");
    expect(res.errorMessage).toMatch(/Only one file is supported/i);
  });

  it("preserves multi-file ordering, detects duplicates, and enforces maxFiles", () => {
    const a = makeFile("a.jpg", 200, "image/jpeg", 10);
    const b = makeFile("b.png", 300, "image/png", 20);
    const dupA = makeFile("a.jpg", 200, "image/jpeg", 10);
    const c = makeFile("c.jpg", 250, "image/jpeg", 30);
    const d = makeFile("d.jpg", 250, "image/jpeg", 40);

    const pass1 = validateIncomingFiles([a, b, dupA], [], MULTI_IMAGE_CONFIG);
    expect(pass1.nextFiles.map((f) => f.file.name)).toEqual(["a.jpg", "b.png"]);
    expect(pass1.duplicateCount).toBe(1);
    expect(pass1.errorMessage).toMatch(/Skipped duplicate/i);

    expect(isDuplicateUploadFile(dupA, pass1.nextFiles)).toBe(true);

    const pass2 = validateIncomingFiles(
      [c, d],
      pass1.nextFiles,
      MULTI_IMAGE_CONFIG
    );
    expect(pass2.nextFiles.map((f) => f.file.name)).toEqual([
      "a.jpg",
      "b.png",
      "c.jpg",
    ]);
    expect(pass2.errorMessage).toMatch(/up to 3 files/i);
  });

  it("includes native keyboard accessibility and ARIA live error/loading semantics in FileUploadZone", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/components/tools/FileUploadZone.tsx"),
      "utf8"
    );
    expect(src).toContain('id={inputId}');
    expect(src).toContain("htmlFor={inputId}");
    expect(src).toContain('className="peer sr-only"');
    expect(src).toContain('role="alert"');
    expect(src).toContain("aria-busy={isBusy || undefined}");
    expect(src).toContain("aria-label={`Remove ${item.file.name}`}");
    expect(src).not.toContain('role="region"');
  });
});

