import type { ToolUploadConfig } from "@/types/file-tool";

const MB = 1024 * 1024;

const DEFAULT_UPLOAD_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: ["application/pdf"],
  acceptExtensions: [".pdf"],
  multiple: false,
  maxFileSizeBytes: 50 * MB,
  uploadInstruction: "Select or drop a PDF file to inspect locally.",
  inputGuidance: "Accepted format: PDF up to 50 MB.",
};

/**
 * Per-tool upload and input guidance configuration, kept separate from the core tool registry.
 */
export const toolUploadConfigs: Readonly<Record<string, ToolUploadConfig>> = {
  "merge-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: true,
    maxFiles: 20,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop multiple PDF files to prepare for merging.",
    inputGuidance: "Accepted format: PDF (up to 20 files, 50 MB each).",
  },
  "split-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to prepare page splitting.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "extract-pdf-pages": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction:
      "Select or drop a PDF file to preview thumbnails and extract pages locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "rotate-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to prepare page rotation.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "delete-pdf-pages": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to choose pages to remove.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "organize-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction:
      "Select or drop a PDF file to preview thumbnails and reorder, rotate, duplicate, or delete pages.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "pdf-metadata-editor": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction:
      "Select or drop a PDF file to view, edit, or clear document metadata locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "pdf-to-jpg": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to convert pages to JPG.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "jpg-to-pdf": {
    acceptMimeTypes: ["image/jpeg"],
    acceptExtensions: [".jpg", ".jpeg"],
    multiple: true,
    maxFiles: 30,
    maxFileSizeBytes: 20 * MB,
    uploadInstruction: "Select or drop JPG/JPEG images to combine into a PDF.",
    inputGuidance: "Accepted formats: JPG, JPEG (up to 30 images, 20 MB each).",
  },
  "protect-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop an unencrypted PDF to password-protect.",
    inputGuidance:
      "Accepted format: Single PDF up to 50 MB. Uses RC4 128-bit standard PDF encryption.",
  },
  "unlock-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction:
      "Select or drop a password-protected PDF you are authorized to open.",
    inputGuidance:
      "Accepted format: Single PDF up to 50 MB. Existing password is required.",
  },
  "watermark-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to prepare text watermarking.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "page-numbers": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to prepare page numbering.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "crop-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to crop pages visually.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "resize-image-kb": {
    acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: false,
    maxFileSizeBytes: 20 * MB,
    uploadInstruction: "Select or drop an image to resize to a target KB size.",
    inputGuidance: "Accepted formats: JPG, PNG, WebP up to 20 MB.",
  },
  "image-converter": {
    acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: true,
    maxFiles: 25,
    maxFileSizeBytes: 25 * MB,
    uploadInstruction:
      "Select or drop images to convert between JPG, PNG, and WebP.",
    inputGuidance:
      "Accepted formats: JPG, PNG, WebP (up to 25 files, 25 MB each).",
  },
  "compress-pdf-kb": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file to prepare KB compression.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "photo-signature-maker": {
    acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: true,
    maxFiles: 2,
    maxFileSizeBytes: 15 * MB,
    uploadInstruction:
      "Select or drop your photo and signature images (up to 2 files).",
    inputGuidance: "Accepted formats: JPG, PNG, WebP (up to 2 files, 15 MB each).",
  },
  "id-card-combiner": {
    acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: true,
    maxFiles: 2,
    maxFileSizeBytes: 15 * MB,
    uploadInstruction:
      "Select or drop front and back ID card images (up to 2 files).",
    inputGuidance: "Accepted formats: JPG, PNG, WebP (up to 2 files, 15 MB each).",
  },
  "passport-photo-sheet": {
    acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: false,
    maxFileSizeBytes: 15 * MB,
    uploadInstruction:
      "Select or drop a portrait photo to arrange on an A4 or 4×6 print sheet.",
    inputGuidance: "Accepted formats: JPG, PNG, WebP up to 15 MB.",
  },
  "exam-photo-maker": {
    acceptMimeTypes: ["image/jpeg", "image/png"],
    acceptExtensions: [".jpg", ".jpeg", ".png"],
    multiple: false,
    maxFileSizeBytes: 15 * MB,
    uploadInstruction:
      "Select or drop your portrait photo (JPG, JPEG, or PNG).",
    inputGuidance: "Accepted formats: JPG, JPEG, PNG up to 15 MB.",
  },
  "webp-heic-converter": {
    acceptMimeTypes: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/heic",
      "image/heif",
    ],
    acceptExtensions: [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"],
    multiple: true,
    maxFiles: 25,
    maxFileSizeBytes: 25 * MB,
    uploadInstruction:
      "Select or drop one or more JPG, PNG, WebP, or HEIC/HEIF images to convert locally.",
    inputGuidance:
      "Accepted formats: JPG, PNG, WebP, HEIC, HEIF (up to 25 files, 25 MB each). HEIC decoding runs in your browser via heic2any.",
  },
  "sign-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF document to sign locally in your browser.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "edit-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF document to annotate and edit locally in your browser.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "redact-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF document to permanently redact sensitive regions locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "compare-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF file for this comparison slot.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB per version.",
  },
  "repair-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a damaged or malformed PDF to inspect and repair locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "html-to-pdf": {
    acceptMimeTypes: ["text/html", "text/plain"],
    acceptExtensions: [".html", ".htm", ".txt"],
    multiple: true,
    maxFileSizeBytes: 20 * MB,
    uploadInstruction: "Select or drop HTML (.html, .htm) or plain text (.txt) files to convert to PDF locally.",
    inputGuidance: "Accepted formats: HTML or TXT files up to 20 MB each.",
  },
  "ocr-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a scanned PDF to run browser-side OCR and make it searchable.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "pdf-to-word": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF to convert into an editable Word (.docx) document locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "word-to-pdf": {
    acceptMimeTypes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    acceptExtensions: [".docx"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a Word (.docx) file to convert to PDF locally.",
    inputGuidance: "Accepted format: Single DOCX file up to 50 MB.",
  },
  "pdf-to-excel": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF to detect tables and export an editable Excel (.xlsx) workbook locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "excel-to-pdf": {
    acceptMimeTypes: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    acceptExtensions: [".xlsx"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop an Excel (.xlsx) workbook to convert worksheets to PDF locally.",
    inputGuidance: "Accepted format: Single .xlsx file up to 50 MB.",
  },
  "pdf-to-powerpoint": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF to convert each page into a PowerPoint (.pptx) slide locally.",
    inputGuidance: "Accepted format: Single PDF up to 50 MB.",
  },
  "powerpoint-to-pdf": {
    acceptMimeTypes: [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.ms-powerpoint",
    ],
    acceptExtensions: [".pptx", ".ppt"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PowerPoint (.pptx) file to convert slides to PDF locally.",
    inputGuidance: "Accepted format: Single .pptx file up to 50 MB (legacy .ppt is detected with guidance to save as .pptx).",
  },
  "pdf-to-pdfa": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF to inspect and prepare PDF/A-compatible archival output locally.",
    inputGuidance: "Accepted format: Single unencrypted PDF up to 50 MB.",
  },
  "fill-pdf-forms": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF with interactive AcroForm fields to fill locally.",
    inputGuidance: "Accepted format: Single unencrypted PDF up to 50 MB.",
  },
  "flatten-pdf": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Select or drop a PDF to permanently flatten form fields and annotations locally.",
    inputGuidance: "Accepted format: Single unencrypted PDF up to 50 MB.",
  },
  "pdf-form-creator": {
    acceptMimeTypes: ["application/pdf"],
    acceptExtensions: [".pdf"],
    multiple: false,
    maxFileSizeBytes: 50 * MB,
    uploadInstruction: "Optionally select or drop an existing PDF to place interactive AcroForm fields onto its pages.",
    inputGuidance: "Accepted format: Single unencrypted PDF up to 50 MB (or create a blank form PDF).",
  },
};

/**
 * Retrieve upload configuration for a tool ID with a safe fallback.
 */
export function getToolUploadConfig(toolId: string): ToolUploadConfig {
  return toolUploadConfigs[toolId] ?? DEFAULT_UPLOAD_CONFIG;
}

