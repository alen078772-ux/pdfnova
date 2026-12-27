import {
  Archive,
  Code2,
  CreditCard,
  Crop,
  EyeOff,
  FileDiff,
  FileDown,
  FileImage,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Hash,
  Layers,
  LayoutGrid,
  Lock,
  Minimize2,
  PenLine,
  PenTool,
  Presentation,
  RefreshCw,
  RotateCw,
  ScanText,
  Scissors,
  Stamp,
  Trash2,
  Unlock,
  UserCheck,
  Wrench,
} from "lucide-react";
import type { ToolCategory, ToolDefinition } from "@/types/tool";

const CATEGORY_COLORS: Record<ToolCategory, string> = {
  pdf: "text-accent-pdf bg-accent-pdf/10",
  image: "text-accent-image bg-accent-image/10",
  smart: "text-accent-smart bg-accent-smart/10",
};

const VALID_CATEGORIES: ReadonlySet<ToolCategory> = new Set<ToolCategory>([
  "pdf",
  "image",
  "smart",
]);

/**
 * Single source of truth for all 45 KagojKit tools.
 */
export const tools: readonly ToolDefinition[] = [
  {
    id: "merge-pdf",
    name: "Merge PDF",
    description: "Combine multiple PDF documents into a single ordered file.",
    href: "/merge-pdf",
    category: "pdf",
    icon: Layers,
    keywords: ["merge", "combine", "join", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "split-pdf",
    name: "Split PDF",
    description: "Separate a PDF into individual pages or custom page ranges.",
    href: "/split-pdf",
    category: "pdf",
    icon: Scissors,
    keywords: ["split", "separate", "extract", "pages"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "extract-pdf-pages",
    name: "Extract PDF Pages",
    description:
      "Select, invert, or exclude PDF pages visually and export as one PDF, individual PDFs, or ZIP.",
    href: "/extract-pdf-pages",
    category: "pdf",
    icon: FilePlus,
    keywords: ["extract", "pages", "select", "zip", "odd", "even", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "rotate-pdf",
    name: "Rotate PDF",
    description: "Turn specific pages or an entire PDF to the right orientation.",
    href: "/rotate-pdf",
    category: "pdf",
    icon: RotateCw,
    keywords: ["rotate", "turn", "orientation", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "delete-pdf-pages",
    name: "Delete PDF Pages",
    description: "Remove unwanted pages from any PDF document in seconds.",
    href: "/delete-pdf-pages",
    category: "pdf",
    icon: Trash2,
    keywords: ["delete", "remove", "pages", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "organize-pdf",
    name: "Organize PDF",
    description:
      "Visually reorder, rotate, duplicate, and delete PDF pages right in your browser.",
    href: "/organize-pdf",
    category: "pdf",
    icon: LayoutGrid,
    keywords: ["organize", "reorder", "arrange", "pages", "rotate", "duplicate", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "pdf-metadata-editor",
    name: "PDF Metadata Editor",
    description:
      "Inspect, edit, or clear PDF title, author, subject, keywords, creator, producer, and dates locally.",
    href: "/pdf-metadata-editor",
    category: "pdf",
    icon: FileText,
    keywords: ["metadata", "title", "author", "keywords", "properties", "pdf", "info"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "pdf-to-jpg",
    name: "PDF to JPG",
    description: "Convert PDF pages into crisp, high-resolution JPG images.",
    href: "/pdf-to-jpg",
    category: "pdf",
    icon: FileImage,
    keywords: ["pdf", "jpg", "jpeg", "image", "convert"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "jpg-to-pdf",
    name: "JPG to PDF",
    description: "Turn JPG and JPEG images into a clean, shareable PDF file.",
    href: "/jpg-to-pdf",
    category: "pdf",
    icon: FilePlus,
    keywords: ["jpg", "jpeg", "image", "pdf", "convert"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "protect-pdf",
    name: "Protect PDF",
    description: "Lock your PDF with a strong password to prevent unauthorized access.",
    href: "/protect-pdf",
    category: "pdf",
    icon: Lock,
    keywords: ["protect", "password", "lock", "secure", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "unlock-pdf",
    name: "Unlock PDF",
    description: "Remove password restrictions from PDFs you are authorized to open.",
    href: "/unlock-pdf",
    category: "pdf",
    icon: Unlock,
    keywords: ["unlock", "remove password", "decrypt", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "watermark-pdf",
    name: "Add Watermark",
    description: "Stamp custom text watermarks across PDF pages with full control.",
    href: "/watermark-pdf",
    category: "pdf",
    icon: Stamp,
    keywords: ["watermark", "text", "stamp", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "page-numbers",
    name: "Add Page Numbers",
    description: "Insert clean, customizable page numbering into PDF footers or headers.",
    href: "/page-numbers",
    category: "pdf",
    icon: Hash,
    keywords: ["page number", "numbering", "footer", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "crop-pdf",
    name: "Crop PDF",
    description: "Visually crop PDF pages with presets, custom dimensions, and precise margin controls.",
    href: "/crop-pdf",
    category: "pdf",
    icon: Crop,
    keywords: ["crop", "trim", "resize", "pages", "pdf", "margins"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "sign-pdf",
    name: "Sign PDF",
    description: "Draw, type, or upload electronic signature graphics and flatten them onto PDF pages locally.",
    href: "/sign-pdf",
    category: "pdf",
    icon: PenTool,
    keywords: ["sign", "signature", "esign", "draw", "type", "pdf", "flatten"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "edit-pdf",
    name: "Edit PDF",
    description: "Add text, shapes, highlights, freehand drawings, images, and visual whiteout covers locally.",
    href: "/edit-pdf",
    category: "pdf",
    icon: PenLine,
    keywords: ["edit", "annotate", "text", "highlight", "draw", "shapes", "whiteout", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "redact-pdf",
    name: "Redact PDF",
    description: "Permanently remove sensitive text and regions by flattening affected pages in your browser.",
    href: "/redact-pdf",
    category: "pdf",
    icon: EyeOff,
    keywords: ["redact", "sanitize", "remove", "blackout", "privacy", "sensitive", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "fill-pdf-forms",
    name: "Fill PDF Forms",
    description: "Detect and fill interactive AcroForm text, checkbox, radio, and dropdown fields locally.",
    href: "/fill-pdf-forms",
    category: "pdf",
    icon: PenLine,
    keywords: ["fill", "form", "acroform", "checkbox", "radio", "dropdown", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "flatten-pdf",
    name: "Flatten PDF",
    description: "Permanently flatten form fields and annotations into static PDF page content locally.",
    href: "/flatten-pdf",
    category: "pdf",
    icon: Layers,
    keywords: ["flatten", "lock", "acroform", "annotations", "static", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "pdf-form-creator",
    name: "PDF Form Creator",
    description: "Create fillable AcroForm PDFs with positioned text fields, checkboxes, and dropdowns.",
    href: "/pdf-form-creator",
    category: "pdf",
    icon: FilePlus,
    keywords: ["form", "creator", "acroform", "fillable", "checkbox", "dropdown", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "compare-pdf",
    name: "Compare PDF",
    description: "Compare two PDF versions side by side with text diffs, page alignment, and visual pixel overlays.",
    href: "/compare-pdf",
    category: "pdf",
    icon: FileDiff,
    keywords: ["compare", "diff", "difference", "changes", "versions", "side by side", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "repair-pdf",
    name: "Repair PDF",
    description: "Inspect damaged PDFs, recover pages locally, verify rendering, and export a clean PDF.",
    href: "/repair-pdf",
    category: "pdf",
    icon: Wrench,
    keywords: ["repair", "fix", "recover", "corrupt", "damaged", "xref", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "html-to-pdf",
    name: "HTML & Text to PDF",
    description: "Convert sanitized HTML, plain text, and Bengali/Unicode documents to multi-page PDF locally.",
    href: "/html-to-pdf",
    category: "pdf",
    icon: Code2,
    keywords: ["html", "text", "txt", "convert", "unicode", "bengali", "webpage", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "ocr-pdf",
    name: "OCR PDF",
    description: "Recognize text from scanned PDFs in English, Bengali, or Hindi and create searchable PDFs locally.",
    href: "/ocr-pdf",
    category: "pdf",
    icon: ScanText,
    keywords: ["ocr", "scanned", "searchable", "tesseract", "bengali", "hindi", "text", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "pdf-to-word",
    name: "PDF to Word (DOCX)",
    description: "Extract text, headings, and basic tables from PDFs into editable Word (.docx) files locally.",
    href: "/pdf-to-word",
    category: "pdf",
    icon: FileText,
    keywords: ["pdf", "word", "docx", "doc", "convert", "extract", "editable", "ocr"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "word-to-pdf",
    name: "Word to PDF (DOCX)",
    description: "Convert Word (.docx) documents with headings, tables, lists, images, and Unicode text to PDF locally.",
    href: "/word-to-pdf",
    category: "pdf",
    icon: FileText,
    keywords: ["word", "docx", "pdf", "convert", "document", "bengali", "unicode"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "pdf-to-excel",
    name: "PDF to Excel (XLSX)",
    description: "Detect tables and structured text in PDFs and export editable .xlsx spreadsheets locally.",
    href: "/pdf-to-excel",
    category: "pdf",
    icon: FileSpreadsheet,
    keywords: ["pdf", "excel", "xlsx", "spreadsheet", "table", "extract", "csv", "convert"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "excel-to-pdf",
    name: "Excel to PDF (XLSX)",
    description: "Convert Excel (.xlsx) workbooks with multiple sheets, styles, merged cells, and Unicode to PDF locally.",
    href: "/excel-to-pdf",
    category: "pdf",
    icon: FileSpreadsheet,
    keywords: ["excel", "xlsx", "xls", "pdf", "spreadsheet", "convert", "print", "sheets"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "pdf-to-powerpoint",
    name: "PDF to PowerPoint (PPTX)",
    description: "Convert every PDF page into a crisp, proportioned PowerPoint (.pptx) slide locally in your browser.",
    href: "/pdf-to-powerpoint",
    category: "pdf",
    icon: Presentation,
    keywords: ["pdf", "powerpoint", "pptx", "slides", "presentation", "convert"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "powerpoint-to-pdf",
    name: "PowerPoint to PDF (PPTX)",
    description: "Convert PowerPoint (.pptx) slides, shapes, tables, images, and Unicode text to PDF locally.",
    href: "/powerpoint-to-pdf",
    category: "pdf",
    icon: Presentation,
    keywords: ["powerpoint", "pptx", "ppt", "slides", "pdf", "convert", "presentation"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: true,
  },
  {
    id: "pdf-to-pdfa",
    name: "PDF to PDF/A",
    description: "Prepare PDF/A-1b and PDF/A-2b compatible archival PDFs with XMP metadata and sRGB OutputIntent locally.",
    href: "/pdf-to-pdfa",
    category: "pdf",
    icon: Archive,
    keywords: ["pdfa", "pdf/a", "archive", "iso 19005", "xmp", "icc", "compliance", "pdf"],
    color: CATEGORY_COLORS.pdf,
    status: "available",
    popular: false,
  },
  {
    id: "resize-image-kb",
    name: "Resize Image to KB",
    description: "Compress and resize photos to an exact target KB file size.",
    href: "/resize-image-kb",
    category: "image",
    icon: Minimize2,
    keywords: ["resize", "image", "kb", "20kb", "50kb", "100kb", "compress", "photo"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: true,
  },
  {
    id: "image-converter",
    name: "Image Format Converter",
    description: "Convert images between WebP, JPG, and PNG locally.",
    href: "/image-converter",
    category: "image",
    icon: RefreshCw,
    keywords: ["convert", "webp", "jpg", "jpeg", "png", "image"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "compress-pdf-kb",
    name: "Compress PDF to KB",
    description: "Shrink PDF file size to meet strict portal upload limits.",
    href: "/compress-pdf-kb",
    category: "smart",
    icon: FileDown,
    keywords: ["compress", "pdf", "kb", "mb", "reduce", "size"],
    color: CATEGORY_COLORS.smart,
    status: "available",
    popular: true,
  },
  {
    id: "photo-signature-maker",
    name: "Photo & Signature Maker",
    description: "Prepare exam-ready photos and signatures for SSC, UPSC, and PAN forms.",
    href: "/photo-signature-maker",
    category: "smart",
    icon: UserCheck,
    keywords: ["exam", "photo", "signature", "ssc", "upsc", "pan", "passport", "government"],
    color: CATEGORY_COLORS.smart,
    status: "available",
    popular: false,
  },
  {
    id: "id-card-combiner",
    name: "ID Card Combiner",
    description: "Place front and back sides of an ID card neatly onto one printable page.",
    href: "/id-card-combiner",
    category: "smart",
    icon: CreditCard,
    keywords: ["id card", "aadhaar", "aadhar", "voter", "pan", "front", "back", "combine"],
    color: CATEGORY_COLORS.smart,
    status: "available",
    popular: false,
  },
  {
    id: "passport-photo-sheet",
    name: "Passport Photo Sheet",
    description: "Arrange passport-size photos onto a ready-to-print A4 sheet.",
    href: "/passport-photo-sheet",
    category: "smart",
    icon: LayoutGrid,
    keywords: ["passport", "photo", "print", "sheet", "a4", "4x6", "copies"],
    color: CATEGORY_COLORS.smart,
    status: "available",
    popular: false,
  },
  {
    id: "exam-photo-maker",
    name: "Exam Photo Maker",
    description:
      "Crop portrait photos to exact pixel dimensions with an optional Name & Date strip.",
    href: "/exam-photo-maker",
    category: "smart",
    icon: UserCheck,
    keywords: ["exam", "photo", "ssc", "upsc", "name", "date", "strip", "crop"],
    color: CATEGORY_COLORS.smart,
    status: "available",
    popular: true,
  },
  {
    id: "webp-heic-converter",
    name: "WebP / HEIC Converter",
    description:
      "Convert JPG, PNG, WebP, and HEIC/HEIF images locally with quality and transparency support.",
    href: "/webp-heic-converter",
    category: "image",
    icon: RefreshCw,
    keywords: ["webp", "heic", "heif", "jpg", "png", "convert", "image"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: true,
  },
  {
    id: "compress-image",
    name: "Compress Image",
    description:
      "Compress and resize photos to target KB size with multiple quality modes.",
    href: "/compress-image",
    category: "image",
    icon: Minimize2,
    keywords: ["compress", "image", "kb", "reduce", "size", "quality"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "crop-image",
    name: "Crop Image",
    description:
      "Crop images with freeform selection or aspect-ratio presets.",
    href: "/crop-image",
    category: "image",
    icon: Crop,
    keywords: ["crop", "trim", "resize", "image", "selection"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "rotate-image",
    name: "Rotate and Flip Image",
    description:
      "Rotate (90/180/270 degrees) and flip (horizontal/vertical) images.",
    href: "/rotate-image",
    category: "image",
    icon: RotateCw,
    keywords: ["rotate", "flip", "transform", "image"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "remove-image-metadata",
    name: "Remove Image Metadata",
    description:
      "Remove EXIF, GPS, camera, and other metadata from images locally.",
    href: "/remove-image-metadata",
    category: "image",
    icon: EyeOff,
    keywords: ["metadata", "exif", "gps", "privacy", "strip"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "watermark-image",
    name: "Watermark Image",
    description:
      "Add text or image watermarks with customizable placement, opacity, and rotation.",
    href: "/watermark-image",
    category: "image",
    icon: Stamp,
    keywords: ["watermark", "text", "logo", "brand", "protect"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
  {
    id: "change-image-dpi",
    name: "Change Image DPI",
    description:
      "Adjust DPI metadata or resample image for print dimensions.",
    href: "/change-image-dpi",
    category: "image",
    icon: FilePlus,
    keywords: ["dpi", "print", "resolution", "metadata"],
    color: CATEGORY_COLORS.image,
    status: "available",
    popular: false,
  },
];

function validateToolsRegistry(entries: readonly ToolDefinition[]): void {
  const seenIds = new Set<string>();
  const seenRoutes = new Set<string>();

  for (const tool of entries) {
    if (seenIds.has(tool.id)) {
      throw new Error(`Duplicate tool ID detected: "${tool.id}"`);
    }
    seenIds.add(tool.id);

    if (seenRoutes.has(tool.href)) {
      throw new Error(`Duplicate tool route detected: "${tool.href}"`);
    }
    seenRoutes.add(tool.href);

    if (!tool.href.startsWith("/")) {
      throw new Error(`Tool route must start with "/": "${tool.href}"`);
    }

    if (!VALID_CATEGORIES.has(tool.category)) {
      throw new Error(`Invalid tool category: "${tool.category}"`);
    }

    if (tool.keywords.length === 0) {
      throw new Error(`Tool "${tool.id}" must have at least one keyword`);
    }

    if (!tool.icon) {
      throw new Error(`Tool "${tool.id}" must have a valid Lucide icon`);
    }
  }
}

if (process.env.NODE_ENV === "development") {
  validateToolsRegistry(tools);
}

/**
 * Look up a single tool definition by its unique ID.
 */
export function getToolById(id: string): ToolDefinition | undefined {
  return tools.find((tool) => tool.id === id);
}

/**
 * Return all tools belonging to a given category.
 */
export function getToolsByCategory(
  category: ToolCategory
): readonly ToolDefinition[] {
  return tools.filter((tool) => tool.category === category);
}

/**
 * Return all tools marked as popular.
 */
export function getPopularTools(): readonly ToolDefinition[] {
  return tools.filter((tool) => tool.popular);
}

