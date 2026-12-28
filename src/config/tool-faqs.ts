export interface ToolFaqItem {
  readonly question: string;
  readonly answer: string;
}

export interface ToolSeoDetail {
  readonly faqs: readonly ToolFaqItem[];
  readonly relatedToolIds: readonly string[];
}

/**
 * Tool-specific FAQs and related tool links for all 45 KagojKit tools.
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
          "You can rotate all pages or selected page ranges by 90°, 180°, or 270° clockwise. Rotation updates page /Rotate metadata, normalizes existing page rotation, preserves page order, dimensions, and boxes, and never rasterizes page content.",
      },
      {
        question: "Is text quality preserved when rotating?",
        answer:
          "Yes. Rotation only updates the PDF page rotation metadata without re-rasterizing text or images, and the original input file remains unchanged on your device.",
      },
      {
        question: "Can I rotate multiple PDFs at once?",
        answer:
          "Yes. Switch to Batch Queue (ZIP) mode to add up to 25 PDFs (50 MB each), apply one shared angle and page selection sequentially, download individual outputs, retry failures, cancel safely, and download all successful rotations as a ZIP with a manifest. Invalid page selections or malformed PDFs fail independently without blocking other files.",
      },
      {
        question: "Are my PDFs uploaded when rotating or using batch mode?",
        answer:
          "No. Single and batch rotation runs 100% locally in your browser with no server uploads, external APIs, or telemetry. Batch mode enforces file-count, per-file, total input (250 MB), accumulated output (500 MB), and ZIP (250 MB) memory safeguards.",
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
    relatedToolIds: ["pdf-to-png", "pdf-to-webp", "jpg-to-pdf", "resize-image-kb", "compress-pdf-kb"],
  },
  "pdf-to-png": {
    faqs: [
      {
        question: "Does this support transparent backgrounds?",
        answer:
          "Yes. You can choose a transparent background in the conversion settings, which is ideal if you need images without a solid background color.",
      },
      {
        question: "Can I specify the output resolution?",
        answer:
          "Yes, you can set the DPI to 72, 96, 150, 200, 300, or 600 depending on your needs for quality versus file size.",
      },
    ],
    relatedToolIds: ["pdf-to-jpg", "pdf-to-webp", "jpg-to-pdf"],
  },
  "pdf-to-webp": {
    faqs: [
      {
        question: "Why use WebP over JPEG or PNG?",
        answer:
          "WebP typically offers superior compression compared to JPEG and PNG, resulting in significantly smaller file sizes without sacrificing quality.",
      },
      {
        question: "Are these WebP images standard?",
        answer:
          "Yes. These are standard WebP files that work in all modern browsers and image viewers.",
      },
    ],
    relatedToolIds: ["pdf-to-png", "pdf-to-jpg", "image-converter"],
  },
  "pdf-to-text": {
    faqs: [
      {
        question: "How is the text extracted?",
        answer:
          "We extract text directly from the PDF's internal text stream. You can choose a layout-aware mode to maintain structure or a raw mode for continuous text.",
      },
      {
        question: "Does it support non-English languages?",
        answer:
          "Yes, it supports Unicode text extraction, including languages like Bengali, Hindi, and others, provided the PDF contains embedded text content.",
      },
    ],
    relatedToolIds: ["ocr-pdf", "pdf-to-word"],
  },
  "pdf-to-svg": {
    faqs: [
      {
        question: "Is the output genuine vector data?",
        answer:
          "This tool generates raster-backed SVG files. It renders PDF pages as high-quality images and embeds them within an SVG wrapper for easy use in web design or documentation.",
      },
      {
        question: "Are these SVG files secure?",
        answer:
          "Yes, we sanitize the generated SVG to remove scripts, event handlers, and external references, ensuring they are safe for web use.",
      },
    ],
    relatedToolIds: ["pdf-to-jpg", "pdf-to-png"],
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
      {
        question: "Can I password-protect multiple PDFs in one batch?",
        answer:
          "Yes. Switch to Batch Queue (ZIP) mode to encrypt multiple PDFs locally in one queue and download the protected files in a single ZIP archive.",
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
          "It uses HTML5 Canvas to iteratively adjust JPEG/WebP quality and dimensions locally until the output fits at or below your target KB or MB size. If the target cannot be reached, the tool reports the actual smallest output size instead of claiming success.",
      },
      {
        question: "Can I preserve transparency or set custom dimensions?",
        answer:
          "Yes. PNG and WebP outputs preserve transparency, and you can set custom max width/height with aspect ratio locking plus before/after previews.",
      },
      {
        question: "Can I resize multiple images at once?",
        answer:
          "Yes. Switch to Batch Queue to add up to 25 images, apply shared resize settings sequentially, download individual outputs, retry failures, and download successful results as a ZIP. Items that cannot reach the target KB size are reported as failed with their actual output size.",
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
        question: "What are the compression presets and how do they differ?",
        answer:
          "High Quality applies lossless structural optimization with zero visual loss. Recommended balances size and clarity, trying lossless optimization first and only re-encoding if needed. Maximum Compression prioritizes the smallest size with aggressive JPEG downscaling. Custom exposes strategy, JPEG quality, render scale, metadata removal, and optional target KB controls.",
      },
      {
        question: "Why do some PDFs show no size reduction?",
        answer:
          "Already-compact text or vector PDFs cannot be shrunk further by JPEG re-encoding without bloating size. When no optimization reduces file size, KagojKit returns your original PDF unchanged instead of inflating it.",
      },
      {
        question: "What happens if my target KB is too small?",
        answer:
          "KagojKit reports the actual output size and compression percentage and never claims the target was reached when the generated PDF still exceeds it. In Batch Queue, files that cannot meet the requested target are marked failed with their closest achievable size and are excluded from the successful ZIP archive.",
      },
      {
        question: "Can I compress multiple PDFs at once?",
        answer:
          "Yes. Switch to Batch Queue (ZIP) mode to add up to 25 PDFs (50 MB each), apply one shared preset, quality, and optional target-KB setting sequentially, and get per-file status, individual downloads, retry, cancellation, and a ZIP with successful outputs plus a manifest. Malformed or encrypted files fail independently, and original inputs are preserved.",
      },
      {
        question: "Are my PDFs uploaded to a server for compression?",
        answer:
          "No. All structural optimization, page rendering, and JPEG re-encoding run 100% locally in your browser with zero server uploads or telemetry. Batch mode enforces file-count, per-file, total input (250 MB), accumulated output (500 MB), and ZIP (250 MB) safeguards, and sequential processing releases PDF workers and canvases as it goes.",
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
          "When you select a HEIC or HEIF file, KagojKit lazy-loads heic2any locally in your browser to decode it before exporting to WebP, JPG, or PNG. Conversion outputs never claim HEIC encoding; some newer or proprietary HEIC variants may not be supported by all browsers.",
      },
      {
        question: "Is transparency preserved when converting images?",
        answer:
          "Yes. Converting to WebP or PNG preserves alpha transparency, while JPG uses a clean white background.",
      },
      {
        question: "Can I convert multiple images at once?",
        answer:
          "Yes. Batch Queue accepts up to 25 JPG, PNG, WebP, HEIC, or HEIF files (25 MB each), converts them sequentially in your browser with shared format and quality settings, reports per-file failures for corrupted or unsupported inputs, and lets you download individual outputs or all successful outputs as a ZIP.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "jpg-to-pdf"],
  },
  "organize-pdf": {
    faqs: [
      {
        question: "How does Organize PDF work without uploading my file?",
        answer:
          "KagojKit renders page thumbnails locally in your browser using pdfjs-dist and assembles your reordered, rotated, or duplicated pages using pdf-lib in browser memory."
      },
      {
        question: "Does organizing pages reduce PDF text or vector quality?",
        answer:
          "No. Organize PDF copies your original PDF pages directly without rasterizing them, preserving existing text, links, and page dimensions."
      },
      {
        question: "Can I insert blank pages into my PDF?",
        answer:
          "Yes. Use the Insert Blank button to add blank pages at the beginning, end, before selected pages, or after selected pages. Choose from A4, A3, A5, US Letter, or US Legal sizes."
      },
      {
        question: "Can I reverse the order of pages?",
        answer:
          "Yes. Click the Reverse button to reverse all pages in the document, or use Reverse Selected to flip only the pages you've selected."
      },
      {
        question: "Do inserted blank pages affect my original PDF?",
        answer:
          "No. All modifications are performed in browser memory using pdf-lib. Your original file remains unchanged in your device's memory."
      },
      {
        question: "Can I select and reorder multiple pages at once?",
        answer:
          "Yes. Click thumbnails to select multiple non-consecutive pages, then drag them to reorder or use selection-based operations like Duplicate, Rotate, or Delete."
      },
      {
        question: "How do I start with a clean page order?",
        answer:
          "Use the Reset Order button to return pages to their original PDF sequence."
      },
      {
        question: "Can I export pages with N-up layout (multiple pages per sheet)?",
        answer:
          "Yes, use the N-up layout option to arrange 1, 2, 4, 6, 9, or 16 pages per sheet with customizable orientation and output size (A4, A3, A5, LETTER, or LEGAL)."
      },
      {
        question: "Can I mix pages from multiple PDF documents?",
        answer:
          "Yes. Use the Mix Pages feature to combine pages from multiple PDFs in an alternating or stacked pattern, creating a single organized PDF locally in your browser."
      },
      {
        question: "Can I normalize page sizes to a target dimension?",
        answer:
          "Yes. Use the Page Normalization feature to scale all pages to fit, fill, or match a target size (A4, A3, A5, LETTER, or LEGAL) while preserving content quality."
      },
      {
        question: "Can I undo or redo my changes?",
        answer:
          "Yes. KagojKit maintains an undo/redo history stack for all page operations (rotate, duplicate, delete, reverse, reorder, blank page insertion, N-up, and mix). You can undo up to 50 previous operations and redo them in order."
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
  "sign-pdf": {
    faqs: [
      {
        question: "Are my PDF and signature uploaded to any server?",
        answer:
          "No. Your PDF and signature are processed entirely in your browser. Files are never uploaded to our servers.",
      },
      {
        question: "Does Sign PDF flatten signatures into the exported PDF?",
        answer:
          "Yes. Signatures are embedded and flattened directly into the PDF page content as graphics, leaving no editable HTML overlays. Note that this provides visual electronic signature graphics rather than cryptographic certificate-based digital signatures.",
      },
      {
        question: "Can I place signatures on multiple pages and rotated PDFs?",
        answer:
          "Yes. You can navigate across pages, place multiple signatures, resize them while preserving aspect ratio, and export PDFs with 0°, 90°, 180°, or 270° page rotations.",
      },
    ],
    relatedToolIds: ["watermark-pdf", "page-numbers", "protect-pdf", "crop-pdf"],
  },
  "edit-pdf": {
    faqs: [
      {
        question: "What annotations can I add with Edit PDF?",
        answer:
          "You can add multiline text boxes, rectangles and ellipses, transparent highlights, freehand drawings, PNG/JPEG images, and opaque whiteout cover annotations directly on PDF pages in your browser.",
      },
      {
        question: "Is the whiteout tool a permanent secure redaction?",
        answer:
          "No. Whiteout places an opaque white visual cover rectangle over page graphics. It is a visual cover annotation only and is not guaranteed permanent or cryptographic redaction.",
      },
      {
        question: "Are my PDF and annotations uploaded to a server?",
        answer:
          "No. All PDF rendering, annotation placement, and PDF flattening occur 100% locally in your browser with zero server uploads.",
      },
    ],
    relatedToolIds: ["sign-pdf", "watermark-pdf", "page-numbers", "crop-pdf"],
  },
  "redact-pdf": {
    faqs: [
      {
        question: "How does Redact PDF permanently remove sensitive information?",
        answer:
          "Unlike drawing an overlay box, Redact PDF rasterizes each affected page to a canvas, burns the black or white redaction fill directly into the pixel data, and rebuilds a fresh PDF page with zero original text, vectors, links, annotations, or form fields.",
      },
      {
        question: "Are unaffected pages kept intact?",
        answer:
          "Yes. Pages without redaction regions are copied to the output PDF without rasterizing, while affected pages become flattened image-backed pages and lose selectable text.",
      },
      {
        question: "Are my files uploaded for redaction?",
        answer:
          "No. Everything runs 100% locally in your browser with zero server uploads or localStorage persistence.",
      },
    ],
    relatedToolIds: ["protect-pdf", "pdf-metadata-editor", "edit-pdf", "delete-pdf-pages"],
  },
  "compare-pdf": {
    faqs: [
      {
        question: "How does Compare PDF detect changes between two documents?",
        answer:
          "Compare PDF extracts and normalizes text per page, aligns added, removed, reordered, and modified pages, computes line-level text diffs, and renders pages to normalized canvases to highlight visual pixel differences.",
      },
      {
        question: "Can I compare PDFs with different page counts or page sizes?",
        answer:
          "Yes. The alignment engine identifies inserted and deleted pages, and visual comparison normalizes page dimensions before computing pixel differences.",
      },
      {
        question: "Are my PDFs uploaded for comparison?",
        answer:
          "No. Both PDFs and the generated comparison report stay 100% in your browser with zero server uploads.",
      },
    ],
    relatedToolIds: ["merge-pdf", "organize-pdf", "edit-pdf", "extract-pdf-pages"],
  },
  "repair-pdf": {
    faqs: [
      {
        question: "What PDF issues can Repair PDF recover?",
        answer:
          "Repair PDF inspects headers, cross-reference tables, trailers, and EOF markers. It can trim leading non-PDF bytes, rebuild clean structure with pdf-lib, or fall back to tolerant PDF.js page recovery when xref/trailer structures are damaged.",
      },
      {
        question: "Can Repair PDF fix every corrupted or encrypted PDF?",
        answer:
          "No. Severely truncated files, destroyed object streams, or encrypted PDFs without a password cannot be repaired. Unrecoverable files are reported honestly without exporting misleading output.",
      },
      {
        question: "Will interactive forms or bookmarks be preserved?",
        answer:
          "Rebuilding or rasterizing a damaged PDF may drop interactive forms, annotations, bookmarks, or source metadata. A detailed repair report lists all stages and warnings.",
      },
    ],
    relatedToolIds: ["unlock-pdf", "pdf-metadata-editor", "organize-pdf", "compress-pdf-kb"],
  },
  "html-to-pdf": {
    faqs: [
      {
        question: "Does HTML & Text to PDF support Bengali and Unicode text?",
        answer:
          "Yes. KagojKit renders HTML and plain text using your browser's native Unicode and Bengali text shaping engine, preserving conjuncts and formatting without uploading anything.",
      },
      {
        question: "Are scripts and external URLs blocked for security?",
        answer:
          "Yes. All <script>, <iframe>, <object>, inline event handlers (onclick, onload, etc.), and external http/https/file URLs are stripped before previewing or generating the PDF.",
      },
      {
        question: "Can I customize page size, margins, headers, and page numbers?",
        answer:
          "Yes. You can choose A4, Letter, or Legal sizes, Portrait or Landscape orientation, custom margins in millimeters, optional header and footer text, and automatic page numbers.",
      },
    ],
    relatedToolIds: ["merge-pdf", "page-numbers", "watermark-pdf", "compress-pdf-kb"],
  },
  "ocr-pdf": {
    faqs: [
      {
        question: "How does OCR PDF work without uploading my files?",
        answer:
          "KagojKit runs Tesseract.js WebAssembly (WASM) locally in your browser. Your PDF pages are rendered on an in-browser canvas and recognized on your device without sending document bytes to any server.",
      },
      {
        question: "Which OCR languages are supported?",
        answer:
          "English (eng), Bengali (ben), Hindi (hin), and bilingual combinations (eng+ben, eng+hin). On first use of a language, read-only traineddata model files are cached in your browser's IndexedDB.",
      },
      {
        question: "Is OCR 100% accurate on every scan?",
        answer:
          "No. Low-resolution scans, skewed pages, handwriting, or noisy backgrounds can reduce accuracy. KagojKit reports per-page confidence scores and flags low-confidence pages.",
      },
    ],
    relatedToolIds: ["repair-pdf", "compress-pdf-kb", "edit-pdf", "extract-pdf-pages"],
  },
  "pdf-to-word": {
    faqs: [
      {
        question: "Does PDF to Word create a real editable .docx file?",
        answer:
          "Yes. KagojKit builds a standard OpenXML (.docx) archive in your browser containing structured paragraphs, headings, basic tables, and page breaks that open in Microsoft Word, Google Docs, and LibreOffice.",
      },
      {
        question: "Can it convert scanned PDFs or Bengali/Hindi documents?",
        answer:
          "Yes. Unicode text (English, Bengali, Hindi) is preserved in UTF-8 XML. For scanned PDFs without selectable text, you can enable the optional local Tesseract OCR fallback.",
      },
      {
        question: "Will complex PDF layouts look 100% identical in Word?",
        answer:
          "No. PDF is a fixed-layout format while Word is reflowable. Headings, paragraphs, and simple tables are reconstructed, but complex multi-column magazine layouts may be simplified.",
      },
    ],
    relatedToolIds: ["ocr-pdf", "html-to-pdf", "extract-pdf-pages", "edit-pdf"],
  },
  "word-to-pdf": {
    faqs: [
      {
        question: "Does Word to PDF work offline without uploading my .docx file?",
        answer:
          "Yes. KagojKit unpacks and parses the .docx OpenXML archive directly in your browser using JSZip and renders pages locally to PDF.",
      },
      {
        question: "Which Word features and languages are supported?",
        answer:
          "Headings, paragraphs, bold/italic/underline, colors, alignment, tables, bulleted/numbered lists, embedded images, page breaks, and English/Bengali/Hindi Unicode text are supported.",
      },
      {
        question: "Are macros or external links executed?",
        answer:
          "No. Embedded VBA macros and external relationship targets are blocked for security, and ZIP-bomb size/ratio guards protect your browser.",
      },
    ],
    relatedToolIds: ["pdf-to-word", "html-to-pdf", "merge-pdf", "compress-pdf-kb"],
  },
  "pdf-to-excel": {
    faqs: [
      {
        question: "How does PDF to Excel detect tables without uploading my PDF?",
        answer:
          "KagojKit inspects text item coordinates, row baselines, and horizontal column gaps directly in your browser using PDF.js, grouping multi-column rows into worksheets inside a valid .xlsx archive.",
      },
      {
        question: "Are leading zeros and formula-like cells handled safely?",
        answer:
          "Yes. Cells are preserved as text by default so leading zeros (such as 00123 or IDs) are not stripped, and values starting with =, +, -, or @ are always stored as literal strings to prevent formula injection.",
      },
      {
        question: "What happens if I upload a scanned PDF?",
        answer:
          "If no selectable text is found, KagojKit warns that OCR is needed instead of exporting an empty spreadsheet, and lets you opt into local Tesseract OCR fallback.",
      },
    ],
    relatedToolIds: ["pdf-to-word", "ocr-pdf", "extract-pdf-pages", "repair-pdf"],
  },
  "excel-to-pdf": {
    faqs: [
      {
        question: "Does Excel to PDF process my .xlsx file without uploading it?",
        answer:
          "Yes. KagojKit unpacks and parses .xlsx worksheets directly in your browser using JSZip and renders printable PDF pages locally.",
      },
      {
        question: "Are legacy .xls files, macros, or formulas supported?",
        answer:
          "Modern .xlsx (OpenXML) workbooks are supported locally. Legacy binary .xls files and password-protected/encrypted files are rejected safely, and macros or formulas are never executed—cached values or literal formula text are shown.",
      },
      {
        question: "How does KagojKit handle wide spreadsheets?",
        answer:
          "You can choose Landscape orientation, Fit Sheet Width to Page, Fit Entire Sheet on 1 Page, or Actual Size (which splits wide columns across pages) with automatic wide-sheet warnings.",
      },
    ],
    relatedToolIds: ["pdf-to-excel", "word-to-pdf", "merge-pdf", "compress-pdf-kb"],
  },
  "pdf-to-powerpoint": {
    faqs: [
      {
        question: "How does PDF to PowerPoint preserve page layout?",
        answer:
          "KagojKit renders every PDF page in your browser using PDF.js at high resolution and places each page as a full-bleed or proportionally centered image inside a .pptx presentation.",
      },
      {
        question: "Are portrait, landscape, and mixed page sizes supported?",
        answer:
          "Yes. Slide dimensions match page 1 in inches, and pages with different aspect ratios are proportionally fitted and centered without distortion.",
      },
      {
        question: "Are my PDFs uploaded to any server?",
        answer:
          "No. Rendering and .pptx generation happen 100% in browser memory using PDF.js and PptxGenJS.",
      },
      {
        question: "Can I convert multiple PDFs to PowerPoint in a batch?",
        answer:
          "Yes. Switch to Batch Queue (ZIP) mode to queue multiple PDFs sequentially in the browser and download all generated .pptx decks in one ZIP file.",
      },
    ],
    relatedToolIds: ["pdf-to-jpg", "pdf-to-word", "jpg-to-pdf", "organize-pdf"],
  },
  "powerpoint-to-pdf": {
    faqs: [
      {
        question: "Does PowerPoint to PDF work offline without uploading my .pptx?",
        answer:
          "Yes. KagojKit unpacks and renders .pptx slides directly in your browser using JSZip, Canvas2D, and pdf-lib.",
      },
      {
        question: "Which slide elements are preserved?",
        answer:
          "Slide dimensions, backgrounds, shapes, bulleted/numbered text, Bengali/Hindi/English Unicode, tables, and embedded PNG/JPEG/GIF/WebP images are preserved.",
      },
      {
        question: "Are legacy .ppt files or VBA macros supported?",
        answer:
          "Modern .pptx files are supported. Legacy binary .ppt files are detected with guidance to save as .pptx, and macros/external links are never executed.",
      },
    ],
    relatedToolIds: ["pdf-to-powerpoint", "word-to-pdf", "excel-to-pdf", "compress-pdf-kb"],
  },
  "pdf-to-pdfa": {
    faqs: [
      {
        question: "What is the difference between PDF/A-compatible output and formally validated PDF/A?",
        answer:
          "KagojKit embeds XMP pdfaid metadata, an sRGB ICC OutputIntent, and strips unsafe JavaScript/OpenAction triggers locally. However, pdf-lib cannot retroactively subset-embed missing fonts in Preserve Vectors mode; formal ISO 19005 certification requires an independent validator such as veraPDF.",
      },
      {
        question: "Should I choose PDF/A-1b or PDF/A-2b?",
        answer:
          "PDF/A-2b is recommended for modern documents because it supports transparency and JPEG2000/object streams, whereas PDF/A-1b is stricter for legacy archival workflows.",
      },
      {
        question: "What does Flatten Pages to sRGB Images mode do?",
        answer:
          "It renders each page to an sRGB image so unembedded fonts and unsupported transparency are eliminated, at the cost of making text non-selectable unless OCR is run.",
      },
      {
        question: "Can I batch-prepare multiple PDFs for PDF/A?",
        answer:
          "Yes. Switch to Batch Queue (ZIP) mode to process multiple PDFs locally with progress tracking, per-file retry, and combined ZIP download.",
      },
    ],
    relatedToolIds: ["pdf-metadata-editor", "repair-pdf", "ocr-pdf", "unlock-pdf"],
  },
  "fill-pdf-forms": {
    faqs: [
      {
        question: "Which PDF form field types are supported?",
        answer:
          "KagojKit detects and edits standard AcroForm text fields (single-line and multiline), checkboxes, radio button groups, and dropdown lists. Unsupported or read-only fields are preserved without crashing.",
      },
      {
        question: "Are my filled form values uploaded to a server?",
        answer:
          "No. Form inspection, filling, and optional flattening run 100% client-side in your browser using pdf-lib.",
      },
      {
        question: "Can I lock the form after filling it?",
        answer:
          "Yes. Enable 'Flatten form fields after filling' before exporting to convert filled values into static PDF text.",
      },
    ],
    relatedToolIds: ["flatten-pdf", "pdf-form-creator", "sign-pdf", "edit-pdf"],
  },
  "flatten-pdf": {
    faqs: [
      {
        question: "What does flattening a PDF do?",
        answer:
          "Flattening permanently merges interactive AcroForm fields and annotations into static page content so values remain visible but can no longer be edited or extracted as form data.",
      },
      {
        question: "Is flattening reversible?",
        answer:
          "No. Once flattened, form fields and removed annotation objects cannot be restored to interactive fields. Always keep a copy of your original editable PDF.",
      },
      {
        question: "Are clickable links preserved when flattening?",
        answer:
          "By default, KagojKit preserves clickable hyperlink annotations while flattening form fields and markup annotations. You can uncheck that option if you want all annotations removed.",
      },
    ],
    relatedToolIds: ["fill-pdf-forms", "redact-pdf", "sign-pdf", "pdf-to-pdfa"],
  },
  "pdf-form-creator": {
    faqs: [
      {
        question: "Can I create a fillable form from scratch or on an existing PDF?",
        answer:
          "Both. You can generate a blank A4 or US Letter form PDF or upload an existing PDF and place text fields, checkboxes, and dropdowns at exact page coordinates.",
      },
      {
        question: "Are the generated forms compatible with Adobe Acrobat and browser PDF viewers?",
        answer:
          "Yes. Fields are created using standard PDF AcroForm dictionaries and appearance streams via pdf-lib, with built-in validation for field names, bounds, and dropdown options.",
      },
    ],
    relatedToolIds: ["fill-pdf-forms", "flatten-pdf", "edit-pdf", "sign-pdf"],
  },
  "compress-image": {
    faqs: [
      {
        question: "How does compression mode work?",
        answer:
          "Recommended mode balances file size and quality. High quality preserves more detail. Maximum compression reduces size the most. Custom quality lets you set a specific level. Target size attempts to reach a specific KB goal, with dimension reduction as fallback.",
      },
      {
        question: "Will reducing KB always succeed?",
        answer:
          "No. Very small targets may require reducing dimensions. If the target cannot be reached, the tool shows the smallest achievable result with original dimensions preserved when possible.",
      },
      {
        question: "Does compression preserve transparency?",
        answer:
          "PNG and WebP transparency is preserved. JPEG does not support transparency - converting transparent images to JPEG will remove the alpha channel and warn the user.",
      },
      {
        question: "Are my images uploaded for compression?",
        answer:
          "No. Compression runs completely inside your browser. Your files never leave your device.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
  "crop-image": {
    faqs: [
      {
        question: "What crop presets are available?",
        answer:
          "Original, 1:1, 3:2, 2:3, 4:3, 3:4, 4:5, 5:4, 16:9, 9:16, and custom crop ratios.",
      },
      {
        question: "Can I enter exact pixel coordinates for cropping?",
        answer:
          "Crop position and size are entered as percentages of the image width and height (X, Y, width, height), which map to pixel bounds for any image dimension.",
      },
      {
        question: "How does EXIF orientation affect cropping?",
        answer:
          "The browser decodes the image into its displayed orientation before cropping, and the output is written as a fresh canvas without an orientation tag, so the visible orientation is preserved.",
      },
      {
        question: "Can I crop to specific pixel dimensions?",
        answer:
          "Yes. Optional output width and height fields resize the cropped region. Leave 'Preserve cropped aspect ratio' enabled to avoid stretching, or disable it to force exact dimensions.",
      },
      {
        question: "Are cropped images uploaded to a server?",
        answer:
          "No. Cropping runs completely inside your browser. Your files never leave your device.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
  "rotate-image": {
    faqs: [
      {
        question: "What rotation angles are supported?",
        answer:
          "90° clockwise, 90° counterclockwise, 180°, and any custom finite angle. Rotation and horizontal/vertical flips can be combined in one pass.",
      },
      {
        question: "Does rotation preserve image quality?",
        answer:
          "No. Rotation and flipping redraw pixels on a fresh canvas and re-encode the image in JPEG, PNG, or WebP, so lossy formats may change slightly. PNG output avoids lossy compression.",
      },
      {
        question: "What happens when I rotate 90 or 270 degrees?",
        answer:
          "Width and height swap. The canvas is resized to the rotated bounding box so the whole image is preserved; custom angles use the same bounding-box calculation.",
      },
      {
        question: "Can I rotate and then flip?",
        answer:
          "Yes. Rotation and horizontal/vertical flips are applied together around the image center in a single processing pass.",
      },
      {
        question: "Are my images uploaded for rotation/flip?",
        answer:
          "No. Rotation and flip run completely inside your browser. Your files never leave your device.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
  "remove-image-metadata": {
    faqs: [
      {
        question: "What metadata can be removed?",
        answer:
          "The output is redrawn on a fresh canvas and re-encoded, removing EXIF/GPS, XMP, IPTC, embedded thumbnails, PNG text chunks, and comments from the decoded image. ICC color profiles embedded in the original file are not carried over, so colors may shift slightly. Proprietary or application-specific metadata outside these containers is not separately inspected.",
      },
      {
        question: "Will removing metadata reduce file size?",
        answer:
          "Often yes, especially if EXIF GPS data or embedded thumbnails are present, but not always. Because the image is re-encoded, the output can also be larger depending on the chosen format and quality.",
      },
      {
        question: "Does removing orientation metadata affect visual orientation?",
        answer:
          "The browser decodes the image into its displayed orientation before redrawing, so the output pixels keep the visible orientation without needing an EXIF orientation tag.",
      },
      {
        question: "Are images re-encoded when stripping metadata?",
        answer:
          "Yes. Every file is redrawn and re-encoded, so JPEG and WebP output may be lossy and color profiles are not retained. PNG output preserves transparency; JPEG flattens transparency onto white.",
      },
      {
        question: "Is metadata removed externally or transmitted?",
        answer:
          "No. Metadata inspection and stripping run entirely inside your browser. No metadata is transmitted externally or logged.",
      },
      {
        question: "Can I preserve some metadata while removing other fields?",
        answer:
          "No. This tool removes all detected metadata from the re-encoded output; selective metadata editing is not offered. If you need metadata kept, do not run the output through this tool.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
  "watermark-image": {
    faqs: [
      {
        question: "What watermark types are supported?",
        answer:
          "Text watermarks (custom text, font size, color, opacity, rotation, margin, placement or tiling) and image watermarks (PNG, JPEG, or WebP logo with width scaling, opacity, rotation, placement or tiling).",
      },
      {
        question: "Are local fonts used for text watermarks?",
        answer:
          "Yes. Text is drawn with the browser's local fonts. No external font requests are made during processing.",
      },
      {
        question: "Can I place watermarks at specific positions?",
        answer:
          "Yes. Placement options include: top left, top center, top right, center left, center, center right, bottom left, bottom center, bottom right, and a repeated tiled pattern across the image. Drag placement is not supported; use the placement grid and margin controls.",
      },
      {
        question: "Will watermark logos be uploaded externally?",
        answer:
          "No. Watermark logos are processed locally in your browser. No logos are uploaded to external services.",
      },
      {
        question: "Can I add both text and image watermarks?",
        answer:
          "The tool supports either text or image watermarks per operation. For combined watermarks, process sequentially using the output from one as input to the other.",
      },
      {
        question: "Are watermarked images uploaded to a server?",
        answer:
          "No. Watermarking runs completely inside your browser. Your files never leave your device.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
  "change-image-dpi": {
    faqs: [
      {
        question: "What DPI presets are available?",
        answer:
          "72 DPI, 96 DPI, 150 DPI, 200 DPI, 300 DPI, 600 DPI, and custom DPI values.",
      },
      {
        question: "What is the difference between the two DPI modes?",
        answer:
          "'Change resolution metadata' keeps pixel dimensions unchanged and writes the target DPI into the file; when the output format matches the source, the compressed image data is patched without re-encoding. 'Resample pixels' resizes the image so it prints at the requested physical size at the target DPI. Resampling up does not create additional original detail.",
      },
      {
        question: "Can I print at 300 DPI without changing pixel dimensions?",
        answer:
          "Yes. Change resolution metadata keeps pixel dimensions and updates the DPI metadata. The physical print size changes accordingly (for example, a 3000×2000px image at 72 DPI prints at ~41.7×27.8 inches; at 300 DPI it prints at 10×6.7 inches).",
      },
      {
        question: "Which formats support DPI metadata?",
        answer:
          "JPEG uses JFIF APP0 density (existing EXIF resolution tags are kept in sync). PNG uses the pHYs chunk in pixels per metre. WebP stores DPI in an EXIF chunk with the VP8X EXIF flag; some printing applications do not honor WebP EXIF resolution consistently, and WebP EXIF without resolution tags is replaced with a minimal resolution block. Not every application reads embedded DPI the same way.",
      },
      {
        question: "Will DPI changes affect image quality?",
        answer:
          "Change-resolution mode with a matching output format patches metadata without recompressing pixels. Choosing a different output format re-encodes the image. Resample mode redraws pixels at the new dimensions and may affect quality, especially when upscaling. The tool explains this trade-off in the result summary.",
      },
      {
        question: "Are DPI changes processed externally?",
        answer:
          "No. DPI adjustment runs completely inside your browser. No data is transmitted externally.",
      },
    ],
    relatedToolIds: ["image-converter", "resize-image-kb", "webp-heic-converter"],
  },
};

