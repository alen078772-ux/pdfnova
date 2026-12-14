export interface ToolFaqItem {
  readonly question: string;
  readonly answer: string;
}

export interface ToolSeoDetail {
  readonly faqs: readonly ToolFaqItem[];
  readonly relatedToolIds: readonly string[];
}

/**
 * Tool-specific FAQs and related tool links for all 18 KagojKit tools.
 */
export const toolSeoDetails: Readonly<Record<string, ToolSeoDetail>> = {
  "merge-pdf": {
    faqs: [
      {
        question: "Are my PDF files uploaded when merging?",
        answer:
          "No. Merging runs completely inside your browser using pdf-lib. Your files never leave your device.",
      },
      {
        question: "In what order are PDFs combined?",
        answer:
          "Pages are merged in the exact order your PDF files appear in the selected file list.",
      },
    ],
    relatedToolIds: ["split-pdf", "delete-pdf-pages", "compress-pdf-kb"],
  },
  "split-pdf": {
    faqs: [
      {
        question: "Can I extract specific page ranges?",
        answer:
          "Yes. You can enter 1-based page numbers and ranges like 1-3, 5 to extract into one PDF or separate PDFs in a ZIP archive.",
      },
      {
        question: "Does splitting modify my original PDF?",
        answer:
          "No. Your original file remains untouched on your device and a new output file is generated locally.",
      },
    ],
    relatedToolIds: ["merge-pdf", "delete-pdf-pages", "rotate-pdf"],
  },
  "rotate-pdf": {
    faqs: [
      {
        question: "Which rotation angles are supported?",
        answer:
          "You can rotate all pages or selected page ranges by 90°, 180°, or 270° clockwise.",
      },
      {
        question: "Is text quality preserved when rotating?",
        answer:
          "Yes. Rotation updates the PDF page rotation metadata directly without re-rasterizing text.",
      },
    ],
    relatedToolIds: ["delete-pdf-pages", "split-pdf", "merge-pdf"],
  },
  "delete-pdf-pages": {
    faqs: [
      {
        question: "Can I delete multiple non-consecutive pages at once?",
        answer:
          "Yes. Enter comma-separated page numbers or ranges such as 2, 4-6 to remove them in one pass.",
      },
      {
        question: "What happens if I try to delete every page?",
        answer:
          "KagojKit prevents creating an empty PDF and displays an error if all pages are marked for removal.",
      },
    ],
    relatedToolIds: ["split-pdf", "rotate-pdf", "merge-pdf"],
  },
  "pdf-to-jpg": {
    faqs: [
      {
        question: "How are multi-page PDFs exported?",
        answer:
          "Single-page PDFs download directly as a JPG image. Multi-page PDFs are bundled into a single ZIP archive.",
      },
      {
        question: "Can I control image resolution and quality?",
        answer:
          "Yes. You can choose a render scale (1x, 1.5x, or 2x) and adjust JPEG compression quality before converting.",
      },
    ],
    relatedToolIds: ["jpg-to-pdf", "resize-image-kb", "compress-pdf-kb"],
  },
  "jpg-to-pdf": {
    faqs: [
      {
        question: "Will my images be stretched or distorted?",
        answer:
          "No. Each image is scaled proportionally to preserve its original aspect ratio within the chosen page size.",
      },
      {
        question: "Which page sizes are available?",
        answer:
          "You can choose A4, US Letter, or Fit to Image Size, along with Auto, Portrait, or Landscape orientation.",
      },
    ],
    relatedToolIds: ["pdf-to-jpg", "merge-pdf", "id-card-combiner"],
  },
  "protect-pdf": {
    faqs: [
      {
        question: "What encryption standard does Protect PDF use?",
        answer:
          "It uses RC4 128-bit standard PDF encryption via @pdfsmaller/pdf-encrypt-lite in your browser. AES-256 and already-encrypted PDFs are not supported.",
      },
      {
        question: "Is my password sent to any server?",
        answer:
          "No. Both the PDF and your password stay strictly inside browser memory during encryption.",
      },
    ],
    relatedToolIds: ["unlock-pdf", "watermark-pdf", "merge-pdf"],
  },
  "unlock-pdf": {
    faqs: [
      {
        question: "Can Unlock PDF remove a password I do not know?",
        answer:
          "No. You must enter the document's authorized password. KagojKit never bypasses or cracks passwords.",
      },
      {
        question: "How is the unlocked PDF generated?",
        answer:
          "Authorized pages are decrypted locally with PDF.js and exported into a new unencrypted PDF.",
      },
    ],
    relatedToolIds: ["protect-pdf", "split-pdf", "rotate-pdf"],
  },
  "watermark-pdf": {
    faqs: [
      {
        question: "Can I customize watermark appearance?",
        answer:
          "Yes. You can configure watermark text, font size, opacity, color, diagonal or horizontal placement, and target pages.",
      },
      {
        question: "Are original page dimensions preserved?",
        answer:
          "Yes. Every page keeps its original size and content with the watermark drawn cleanly on top.",
      },
    ],
    relatedToolIds: ["page-numbers", "protect-pdf", "merge-pdf"],
  },
  "page-numbers": {
    faqs: [
      {
        question: "Can I use a custom numbering format?",
        answer:
          "Yes. Use placeholders like {n} for the current number and {total} for the total page count (for example, Page {n} of {total}).",
      },
      {
        question: "Where can page numbers be placed?",
        answer:
          "You can place numbers at the top or bottom, aligned left, center, or right, starting from any page number.",
      },
    ],
    relatedToolIds: ["watermark-pdf", "merge-pdf", "split-pdf"],
  },
  "resize-image-kb": {
    faqs: [
      {
        question: "How does Resize Image to Exact KB work?",
        answer:
          "It uses HTML5 Canvas to iteratively adjust JPEG/WebP quality and dimensions locally until the output fits at or below your target KB or MB size.",
      },
      {
        question: "Can I preserve transparency or set custom dimensions?",
        answer:
          "Yes. PNG and WebP outputs preserve transparency, and you can set custom max width/height with aspect ratio locking plus before/after previews.",
      },
    ],
    relatedToolIds: ["webp-heic-converter", "exam-photo-maker", "compress-pdf-kb"],
  },
  "image-converter": {
    faqs: [
      {
        question: "Which image formats are supported?",
        answer:
          "You can convert between JPG, PNG, and WebP locally using your browser's native Canvas encoders.",
      },
      {
        question: "Can I convert multiple images at once?",
        answer:
          "Yes. Single-file conversions download directly, and multi-file batches download as a single ZIP archive.",
      },
    ],
    relatedToolIds: ["resize-image-kb", "jpg-to-pdf", "passport-photo-sheet"],
  },
  "compress-pdf-kb": {
    faqs: [
      {
        question: "Why do scanned PDFs compress more than vector PDFs?",
        answer:
          "Scanned or image-heavy PDFs benefit directly from JPEG quality and resolution optimization, whereas already-compact vector PDFs may shrink less.",
      },
      {
        question: "What happens if my target KB is too small?",
        answer:
          "KagojKit warns you when aggressive quality reduction is needed or when the target cannot be met without unreadable output.",
      },
    ],
    relatedToolIds: ["resize-image-kb", "merge-pdf", "pdf-to-jpg"],
  },
  "photo-signature-maker": {
    faqs: [
      {
        question: "Can I set custom dimensions in pixels or millimeters?",
        answer:
          "Yes. You can configure dimensions in px, mm, or cm with custom DPI, white background, and an optional name/date strip.",
      },
      {
        question: "Does this guarantee acceptance by an exam portal?",
        answer:
          "Always verify your target portal's exact pixel, DPI, and KB rules before uploading, as requirements vary by exam.",
      },
    ],
    relatedToolIds: ["resize-image-kb", "passport-photo-sheet", "id-card-combiner"],
  },
  "id-card-combiner": {
    faqs: [
      {
        question: "How are front and back images arranged?",
        answer:
          "Both sides are scaled proportionally without stretching onto an A4 portrait or landscape PDF using jsPDF, in either a vertical or horizontal layout.",
      },
      {
        question: "Are my ID card images stored anywhere?",
        answer:
          "No. Processing happens strictly in browser memory and nothing is uploaded or saved to storage.",
      },
    ],
    relatedToolIds: ["jpg-to-pdf", "passport-photo-sheet", "protect-pdf"],
  },
  "passport-photo-sheet": {
    faqs: [
      {
        question: "Which paper and passport photo sizes are available?",
        answer:
          "You can choose A4, 4×6 inch, or custom millimeter paper sizes, with presets like 35×45 mm, 35×35 mm, and 51×51 mm plus custom rows, columns, spacing, and cut guides.",
      },
      {
        question: "Can I export as both PDF and JPG?",
        answer:
          "Yes. Export a print-ready PDF or JPG with consistent copy dimensions and automatic paper-boundary validation.",
      },
    ],
    relatedToolIds: ["exam-photo-maker", "resize-image-kb", "id-card-combiner"],
  },
  "exam-photo-maker": {
    faqs: [
      {
        question: "Can I add a Name and Date strip below my exam photo?",
        answer:
          "Yes. You can crop your photo interactively, set custom pixel dimensions, and add an editable Name & Date strip with custom colors and font size on HTML5 Canvas.",
      },
      {
        question: "Does this guarantee acceptance by a specific exam portal?",
        answer:
          "No. Always verify your target exam portal's exact pixel, DPI, and KB specifications before submitting.",
      },
    ],
    relatedToolIds: ["resize-image-kb", "passport-photo-sheet", "photo-signature-maker"],
  },
  "webp-heic-converter": {
    faqs: [
      {
        question: "How does HEIC/HEIF conversion work in the browser?",
        answer:
          "When you select a HEIC or HEIF file, KagojKit lazy-loads heic2any locally in your browser to decode it before exporting to WebP, JPG, or PNG. Some newer or proprietary HEIC variants may not be supported by all browsers.",
      },
      {
        question: "Is transparency preserved when converting images?",
        answer:
          "Yes. Converting to WebP or PNG preserves alpha transparency, while JPG uses a clean white background.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "jpg-to-pdf"],
  },
  "organize-pdf": {
    faqs: [
      {
        question: "How does Organize PDF work without uploading my file?",
        answer:
          "KagojKit renders page thumbnails locally in your browser using pdfjs-dist and assembles your reordered, rotated, or duplicated pages using pdf-lib in browser memory.",
      },
      {
        question: "Does organizing pages reduce PDF text or vector quality?",
        answer:
          "No. Organize PDF copies your original PDF pages directly without rasterizing them, preserving existing text, links, and page dimensions.",
      },
    ],
    relatedToolIds: ["merge-pdf", "split-pdf", "delete-pdf-pages"],
  },
  "pdf-metadata-editor": {
    faqs: [
      {
        question: "Which PDF metadata fields can I edit or remove?",
        answer:
          "You can inspect, update, or clear Title, Author, Subject, Keywords, Creator, Producer, Creation Date, Modification Date, and Document Language locally in your browser.",
      },
      {
        question: "Does editing PDF metadata alter pages or upload my file?",
        answer:
          "No. Page content, dimensions, and rotation remain intact, and all metadata inspection and updates run 100% client-side in browser memory.",
      },
    ],
    relatedToolIds: ["protect-pdf", "unlock-pdf", "organize-pdf"],
  },
  "extract-pdf-pages": {
    faqs: [
      {
        question: "How can I export extracted PDF pages?",
        answer:
          "You can export extracted pages combined into a single PDF, as individual per-page PDF downloads, or bundled together inside a ZIP archive.",
      },
      {
        question: "Are rotated pages and mixed page sizes preserved?",
        answer:
          "Yes. KagojKit copies selected pages directly with pdf-lib without rasterizing, preserving original dimensions, rotation metadata, and vector text.",
      },
    ],
    relatedToolIds: ["split-pdf", "organize-pdf", "delete-pdf-pages"],
  },
  "crop-pdf": {
    faqs: [
      {
        question: "Which crop presets are available?",
        answer:
          "You can choose from A4, A5, US Letter, Square, or enter custom dimensions in points, millimeters, or inches.",
      },
      {
        question: "Can I apply different crop margins to different pages?",
        answer:
          "By default, identical margins are applied to all selected pages. You can select specific pages in the thumbnail grid and adjust margins for the selection.",
      },
      {
        question: "Does cropping remove content permanently?",
        answer:
          "Cropping sets the PDF page's CropBox, which controls the visible area when viewed or printed. The original page content remains in the file. Use the Reset button to clear custom margins and presets, returning pages to their full MediaBox dimensions.",
      },
      {
        question: "Are rotated pages and mixed page sizes handled correctly?",
        answer:
          "Yes. Crop PDF accounts for page rotation (0°, 90°, 180°, 270°) and processes each page according to its own dimensions without rasterizing vector content.",
      },
    ],
    relatedToolIds: ["organize-pdf", "rotate-pdf", "delete-pdf-pages", "split-pdf"],
  },
};

