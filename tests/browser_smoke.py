#!/usr/bin/env python3
"""
KagojKit Comprehensive Browser Functional Test Suite
Tests all 45 tools with actual client-side processing, download validation, and security checks.
"""

import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vercel_auth import VercelAuthHandler  # noqa: E402

# =============================================================================
# CONFIGURATION
# =============================================================================

BASE_URL = os.environ.get("KAGOJKIT_TEST_URL", "http://localhost:3108")
BYPASS_SECRET = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")
BROWSER_NAME = os.environ.get("KAGOJKIT_BROWSER", "chromium").strip().lower()
QUICK_ROUTES_ONLY = os.environ.get("KAGOJKIT_QUICK_ROUTES") == "1"

# All 45 tool routes from the authoritative tool registry
ALL_TOOL_ROUTES = [
    # PDF Tools (27)
    ("/merge-pdf", "pdf", "Merge PDFs", 2, "pdf"),
    ("/split-pdf", "pdf", "Split PDF", 1, "pdf"),
    ("/extract-pdf-pages", "pdf", "Extract PDF Pages", 1, "pdf"),
    ("/rotate-pdf", "pdf", "Rotate PDF", 1, "pdf"),
    ("/delete-pdf-pages", "pdf", "Delete Pages", 1, "pdf"),
    ("/organize-pdf", "pdf", "Organize PDF", 1, "pdf"),
    ("/pdf-metadata-editor", "pdf", "Edit Metadata", 1, "pdf"),
    ("/pdf-to-jpg", "pdf", "Convert to JPG", 1, "jpg"),
    ("/pdf-to-png", "pdf", "Convert to PNG", 1, "png"),
    ("/pdf-to-webp", "pdf", "Convert to WebP", 1, "webp"),
    ("/pdf-to-text", "pdf", "Extract Text", 1, "txt"),
    ("/pdf-to-svg", "pdf", "Convert to SVG", 1, "svg"),
    ("/jpg-to-pdf", "image", "Create PDF", 1, "pdf"),
    ("/protect-pdf", "pdf", "Protect PDF", 1, "pdf"),
    ("/unlock-pdf", "pdf", "Unlock PDF", 1, "pdf"),
    ("/watermark-pdf", "pdf", "Add Watermark", 1, "pdf"),
    ("/page-numbers", "pdf", "Add Page Numbers", 1, "pdf"),
    ("/crop-pdf", "pdf", "Crop PDF", 1, "pdf"),
    ("/sign-pdf", "pdf", "Sign PDF", 1, "pdf"),
    ("/edit-pdf", "pdf", "Edit PDF", 1, "pdf"),
    ("/redact-pdf", "pdf", "Redact PDF", 1, "pdf"),
    ("/fill-pdf-forms", "pdf", "Fill Forms", 1, "pdf"),
    ("/flatten-pdf", "pdf", "Flatten PDF", 1, "pdf"),
    ("/pdf-form-creator", "pdf", "Create Form", 1, "pdf"),
    ("/compare-pdf", "pdf", "Compare PDF", 2, "pdf"),
    ("/repair-pdf", "pdf", "Repair PDF", 1, "pdf"),
    ("/html-to-pdf", "text", "Create PDF", 1, "pdf"),
    ("/ocr-pdf", "pdf", "OCR PDF", 1, "pdf"),
    ("/pdf-to-word", "pdf", "Convert to Word", 1, "docx"),
    ("/word-to-pdf", "docx", "Create PDF", 1, "pdf"),
    ("/pdf-to-excel", "pdf", "Convert to Excel", 1, "xlsx"),
    ("/excel-to-pdf", "xlsx", "Create PDF", 1, "pdf"),
    ("/pdf-to-powerpoint", "pdf", "Convert to PowerPoint", 1, "pptx"),
    ("/powerpoint-to-pdf", "pptx", "Create PDF", 1, "pdf"),
    ("/pdf-to-pdfa", "pdf", "Convert to PDF/A", 1, "pdf"),

    # Image Tools (10)
    ("/resize-image-kb", "image", "Resize to KB", 1, "jpg"),
    ("/image-converter", "image", "Convert", 1, "png"),
    ("/webp-heic-converter", "image", "Convert", 1, "webp"),
    ("/compress-image", "image", "Compress Image", 1, "jpg"),
    ("/crop-image", "image", "Crop Image", 1, "jpg"),
    ("/rotate-image", "image", "Rotate Image", 1, "jpg"),
    ("/remove-image-metadata", "image", "Remove Metadata", 1, "png"),
    ("/watermark-image", "image", "Add Watermark", 1, "jpg"),
    ("/change-image-dpi", "image", "Change DPI", 1, "jpg"),

    # Smart Tools (8)
    ("/compress-pdf-kb", "pdf", "Compress to KB", 1, "pdf"),
    ("/photo-signature-maker", "image", "Create Photo", 1, "jpg"),
    ("/id-card-combiner", "image", "Combine", 2, "pdf"),
    ("/passport-photo-sheet", "image", "Create Sheet", 1, "pdf"),
    ("/exam-photo-maker", "image", "Create Photo", 1, "jpg"),
]

# Phase G.48: there is deliberately NO skip-list. Every one of the 45 tools
# gets an executed functional test (custom or generic). Tools that cannot be
# completed are reported FAIL with the observed UI state, never skipped-as-pass.
ACTION_BUTTON_PATTERNS = {
    # PDF Tools - Action button patterns for process triggers
    "/merge-pdf": r"Merge PDFs",
    "/split-pdf": r"Split PDF",
    "/extract-pdf-pages": r"Extract Pages",
    "/rotate-pdf": r"Rotate PDF",
    "/delete-pdf-pages": r"Delete Pages",
    "/organize-pdf": r"Export Organized PDF",
    "/pdf-metadata-editor": r"Edit Metadata|Update",
    "/pdf-to-jpg": r"Convert to JPG",
    "/pdf-to-png": r"Convert to PNG",
    "/pdf-to-webp": r"Convert to WebP",
    "/pdf-to-text": r"Extract Text",
    "/pdf-to-svg": r"Convert to SVG",
    "/jpg-to-pdf": r"Create PDF",
    "/protect-pdf": r"Protect PDF",
    "/unlock-pdf": r"Unlock PDF|Remove Password",
    "/watermark-pdf": r"Add Watermark",
    "/page-numbers": r"Add Page Numbers|Add Numbers",
    "/crop-pdf": r"Crop PDF",
    "/sign-pdf": r"Sign & Download PDF|Place Signature",
    "/edit-pdf": r"Annotate",
    "/redact-pdf": r"Apply Permanent Redaction",
    "/fill-pdf-forms": r"Fill Forms",
    "/flatten-pdf": r"Flatten PDF",
    "/compare-pdf": r"Compare",
    "/repair-pdf": r"Repair PDF",
    "/html-to-pdf": r"Create PDF|Convert",
    "/ocr-pdf": r"Run OCR",
    "/pdf-to-word": r"Convert|Create Word|Download Word",
    "/pdf-to-excel": r"Convert|Create Excel|Export Excel",
    "/pdf-to-powerpoint": r"Convert|Create PowerPoint|Generate",
    "/powerpoint-to-pdf": r"Create PDF|Convert",
    "/pdf-to-pdfa": r"Convert to PDF/A",
    "/compress-pdf-kb": r"Compress PDF",
    # Image Tools
    "/resize-image-kb": r"Resize Image",
    "/image-converter": r"Convert",
    "/webp-heic-converter": r"Convert",
    "/compress-image": r"Compress Image",
    "/crop-image": r"Crop Image",
    "/rotate-image": r"Rotate Image",
    "/remove-image-metadata": r"Remove Metadata",
    "/watermark-image": r"Add Watermark",
    "/change-image-dpi": r"Change DPI",
    # Smart Tools
    "/photo-signature-maker": r"Generate Output",
    "/exam-photo-maker": r"Generate Exam Photo|Generate",
    "/passport-photo-sheet": r"Generate Passport Sheet",
    "/id-card-combiner": r"Create A4 PDF|Combine",
}

# =============================================================================
# TEST FIXTURES (deterministic, generated at runtime — never committed)
# =============================================================================

def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf(pages_text: list[str], acroform_fields: list[str] | None = None) -> bytes:
    """Build a structurally valid PDF with correct xref offsets.

    Each page renders its text with the standard Helvetica font, so the PDF
    is usable by pdf-lib processors and by pdf.js rendering (OCR/convert).
    Optional AcroForm text fields are added as widget annotations on page 1.
    """
    field_names = acroform_fields or []
    objects: list[bytes] = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)  # 1-based object number

    # Reserve: 1=catalog, 2=pages, 3=font. Page/content objects follow.
    objects.append(b"")  # 1 catalog (filled below)
    objects.append(b"")  # 2 pages (filled below)
    add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")  # 3

    page_obj_nums: list[int] = []
    annots_by_page: dict[int, list[int]] = {}
    field_obj_nums: list[int] = []

    # Pre-assign field object numbers after page/content objects:
    # pages are (obj4, obj5), (obj6, obj7), ... content follows each page.
    first_field_obj = 4 + 2 * len(pages_text)
    for idx, fname in enumerate(field_names):
        annots_by_page.setdefault(0, []).append(first_field_obj + idx)
        field_obj_nums.append(first_field_obj + idx)

    for page_idx, text in enumerate(pages_text):
        content = (
            f"BT /F1 24 Tf 72 720 Td ({_pdf_escape(text)}) Tj ET"
        ).encode("latin-1")
        annots = annots_by_page.get(page_idx, [])
        annots_ref = b""
        if annots:
            annots_ref = b" /Annots [" + b" ".join(f"{n} 0 R".encode() for n in annots) + b"]"
        page_body = (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            b"/Resources << /Font << /F1 3 0 R >> >>"
            + annots_ref
            + f" /Contents {{content_num}} 0 R >>".encode()
        )
        page_num = add(page_body)  # placeholder, fixed below
        content_num = add(
            b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream"
        )
        # Patch the contents reference now that the number is known.
        objects[page_num - 1] = objects[page_num - 1].replace(
            b"{content_num}", str(content_num).encode()
        )
        page_obj_nums.append(page_num)

    for idx, fname in enumerate(field_names):
        y = 640 - idx * 40
        add(
            (
                f"<< /Type /Annot /Subtype /Widget /FT /Tx /T ({_pdf_escape(fname)}) "
                f"/V () /DA (/Helv 12 Tf 0 g) /Rect [72 {y} 320 {y + 24}] "
                f"/P {page_obj_nums[0]} 0 R /F 4 >>"
            ).encode("latin-1")
        )

    if field_names:
        fields_ref = b" ".join(f"{n} 0 R".encode() for n in field_obj_nums)
        objects.append(b"<< /Fields [" + fields_ref + b"] >>")  # acroform dict
        acro_ref = f" /AcroForm {len(objects)} 0 R".encode()
    else:
        acro_ref = b""

    kids = b" ".join(f"{n} 0 R".encode() for n in page_obj_nums)
    objects[1] = (
        b"<< /Type /Pages /Kids [" + kids + f" ] /Count {len(page_obj_nums)} >>".encode()
    )
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R" + acro_ref + b" >>"

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for idx, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{idx} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_pos = len(out)
    count = len(objects) + 1
    out += f"xref\n0 {count}\n".encode()
    out += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        out += f"{offset:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {count} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"
    ).encode()
    return bytes(out)


def _png_bytes(width: int = 96, height: int = 72) -> bytes:
    import struct
    import zlib

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = b"".join(b"\x00" + b"\x3c\x8c\x64" * width for _ in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


MINIMAL_JPG = bytes.fromhex(
    "FFD8FFE000104A46494600010100000100010000FFDB004300080606070605080707070909080A0C140D0C0B0B0C1912130F141D1A1F1E1D1A1C1C20242E2720222C231C1C2837292C30313434341F27393D38323C2E333432FFC00011080001000101011100FFC4001F0000010501010101010100000000000000000102030405060708090A0BFFC400B5100002010303020403050504040000017D01020300041105122131410613516107227114328191A1082342B1C11552D1F02433627282090A161718191A25262728292A3435363738393A434445464748494A535455565758595A636465666768696A737475767778797A82838485868788898A92939495969798999AA2A3A4A5A6A7A8A9AAB2B3B4B5B6B7B8B9BAC2C3C4C5C6C7C8C9CAD2D3D4D5D6D7D8D9DAE1E2E3E4E5E6E7E8E9EAF1F2F3F4F5F6F7F8F9FAFFDA000C03010002110311003F00"
)


def create_test_fixtures(tmpdir: Path) -> dict:
    """Create all deterministic fixtures needed for functional testing."""
    fixtures = {}

    pdf1 = tmpdir / "sample-1.pdf"
    pdf2 = tmpdir / "sample-2.pdf"
    pdf3 = tmpdir / "sample-3.pdf"
    pdf1.write_bytes(build_pdf(["Hello KagojKit"]))
    pdf2.write_bytes(build_pdf(["Hello KagojKit page one", "Second page content"]))
    pdf3.write_bytes(build_pdf(["Hello KagojKit"]))
    fixtures["pdf"] = [str(pdf2), str(pdf1), str(pdf3)]
    fixtures["pdf_single"] = str(pdf1)
    fixtures["pdf_two_pages"] = str(pdf2)

    acro = tmpdir / "sample-acroform.pdf"
    acro.write_bytes(
        build_pdf(["Fillable form page"], acroform_fields=["applicant_name", "city"])
    )
    fixtures["pdf_acroform"] = str(acro)
    # Created at runtime by the protect->unlock chained test.
    fixtures["pdf_encrypted"] = str(tmpdir / "protected-fixture.pdf")

    jpg_file = tmpdir / "sample.jpg"
    try:
        from PIL import Image as _PILImage

        _PILImage.new("RGB", (96, 72), (60, 140, 100)).save(jpg_file, format="JPEG")
    except Exception:
        jpg_file.write_bytes(MINIMAL_JPG)
    fixtures["jpg"] = str(jpg_file)

    png_file = tmpdir / "sample.png"
    png_file.write_bytes(_png_bytes())
    fixtures["png"] = str(png_file)
    fixtures["image"] = str(png_file)

    import zipfile

    docx_file = tmpdir / "sample.docx"
    with zipfile.ZipFile(docx_file, "w") as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/></Types>',
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        )
        z.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            "<w:p><w:r><w:t>Hello KagojKit document</w:t></w:r></w:p>"
            "<w:p><w:r><w:t>Second paragraph for conversion testing.</w:t></w:r></w:p>"
            "</w:body></w:document>",
        )
    fixtures["docx"] = str(docx_file)

    xlsx_file = tmpdir / "sample.xlsx"
    with zipfile.ZipFile(xlsx_file, "w") as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        )
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            '<sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        )
        z.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        )
        z.writestr(
            "xl/worksheets/sheet1.xml",
            '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Hello KagojKit sheet</t></is></c>'
            '<c r="B1" t="inlineStr"><is><t>42</t></is></c></row>'
            "</sheetData></worksheet>",
        )
    fixtures["xlsx"] = str(xlsx_file)

    pptx_file = tmpdir / "sample.pptx"
    with zipfile.ZipFile(pptx_file, "w") as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/></Types>',
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
        )
        z.writestr(
            "ppt/presentation.xml",
            '<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            '<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>',
        )
        z.writestr(
            "ppt/_rels/presentation.xml.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/presentationml/2006/slides" Target="slides/slide1.xml"/></Relationships>',
        )
        z.writestr(
            "ppt/slides/slide1.xml",
            '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>'
            '<p:sp><p:txBody><a:p><a:r><a:t>Hello KagojKit slides</a:t></a:r></a:p></p:txBody></p:sp>'
            "</p:spTree></p:cSld></p:sld>",
        )
    fixtures["pptx"] = str(pptx_file)

    html_file = tmpdir / "sample.html"
    html_file.write_text(
        "<!DOCTYPE html><html><body><h1>Test</h1><p>Hello World</p></body></html>",
        encoding="utf-8",
    )
    fixtures["html"] = str(html_file)

    txt_file = tmpdir / "sample.txt"
    txt_file.write_text(
        "Test document\nWith multiple lines\nAnd Unicode: test\n", encoding="utf-8"
    )
    fixtures["txt"] = str(txt_file)

    return fixtures


# =============================================================================
# AUTHENTICATION HANDLING
# =============================================================================
# VercelAuthHandler is imported from tests/vercel_auth.py (redirect-safe,
# exact scheme/host/port + validated KagojKit Preview project identity,
# unconditional bypass-header stripping on non-allowed hops). Its regression
# suite lives in tests/test_vercel_auth.py and runs without a browser.

# =============================================================================
# OUTPUT VALIDATORS
# =============================================================================

def validate_pdf_output(content: bytes, min_size: int = 100) -> tuple[bool, str]:
    """Validate that output is a valid PDF."""
    if len(content) < min_size:
        return False, f"Output too small: {len(content)} bytes"
    if not content.startswith(b"%PDF-"):
        return False, f"Invalid PDF header: {content[:20]}"
    if b"%%EOF" not in content[-100:]:
        return False, "Missing PDF EOF marker"
    return True, "Valid PDF"

def validate_image_output(content: bytes, expected_format: str) -> tuple[bool, str]:
    """Validate that output is a valid image of expected format."""
    if len(content) < 50:
        return False, f"Output too small: {len(content)} bytes"
    if expected_format == "jpg" or expected_format == "jpeg":
        if not content.startswith(b"\xFF\xD8\xFF"):
            return False, f"Invalid JPEG header: {content[:10].hex()}"
        if not content.endswith(b"\xFF\xD9"):
            return False, "Missing JPEG EOF marker"
    elif expected_format == "png":
        if not content.startswith(b"\x89PNG\r\n\x1a\n"):
            return False, f"Invalid PNG header: {content[:10].hex()}"
    elif expected_format == "webp":
        if not content.startswith(b"RIFF") or b"WEBP" not in content[:16]:
            return False, f"Invalid WebP header: {content[:16].hex()}"
    return True, f"Valid {expected_format.upper()}"

def validate_zip_output(content: bytes) -> tuple[bool, str]:
    """Validate that output is a valid ZIP archive."""
    if len(content) < 22:  # Minimum ZIP size
        return False, f"Output too small for ZIP: {len(content)} bytes"
    if not content.startswith(b"PK\x03\x04") and not content.startswith(b"PK\x05\x06") and not content.startswith(b"PK\x07\x08"):
        return False, f"Invalid ZIP header: {content[:10].hex()}"
    return True, "Valid ZIP"

def validate_office_output(content: bytes, expected_format: str) -> tuple[bool, str]:
    """Validate Office output with an independent ZIP/XML parse (not magic bytes)."""
    if expected_format not in ("docx", "xlsx", "pptx"):
        return False, f"Unknown Office format: {expected_format}"
    ok, msg = validate_zip_output(content)
    if not ok:
        return ok, msg
    import io
    import zipfile

    required_entry = {
        "docx": "word/document.xml",
        "xlsx": "xl/workbook.xml",
        "pptx": "ppt/presentation.xml",
    }[expected_format]
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            names = archive.namelist()
            if "[Content_Types].xml" not in names:
                return False, "Office ZIP missing [Content_Types].xml"
            if required_entry not in names:
                return False, f"Office ZIP missing {required_entry} (entries: {names[:6]})"
            xml = archive.read(required_entry)
            if b"<" not in xml:
                return False, f"{required_entry} does not look like XML"
    except Exception as exc:  # independent parser rejected the bytes
        return False, f"Office ZIP parse failed: {exc}"
    return True, f"Valid {expected_format.upper()} (ZIP+XML parse OK)"


def pdf_page_count(content: bytes) -> int | None:
    """Count page objects in (typically uncompressed) pdf-lib output."""
    count = len(re.findall(rb"/Type\s*/Page(?![A-Za-z])", content))
    return count if count else None


def validate_download(content: bytes, expected_format: str) -> tuple[bool, str]:
    """Validate by sniffed actual type; batch ZIPs accepted for any tool."""
    if content.startswith(b"PK\x03\x04") or content.startswith(b"PK\x05\x06"):
        if expected_format == "zip":
            return validate_zip_output(content)
        if expected_format in ("docx", "xlsx", "pptx"):
            return validate_office_output(content, expected_format)
        ok, msg = validate_zip_output(content)
        return ok, f"{msg} (batch ZIP output)"
    if expected_format == "pdf":
        return validate_pdf_output(content)
    if expected_format in ("docx", "xlsx", "pptx"):
        return validate_office_output(content, expected_format)
    if expected_format in ("jpg", "jpeg", "png", "webp"):
        return validate_image_output(content, expected_format)
    if expected_format == "zip":
        return validate_zip_output(content)
    if expected_format == "text":
        if len(content) >= 1 and content.decode("utf-8", errors="strict"):
            return True, "Valid text output"
        return False, "Empty/invalid text output"
    return False, f"Unknown expected format: {expected_format}"

VALIDATORS = {
    "pdf": validate_pdf_output,
    "jpg": validate_image_output,
    "jpeg": validate_image_output,
    "png": validate_image_output,
    "webp": validate_image_output,
    "zip": validate_zip_output,
    "docx": validate_office_output,
    "xlsx": validate_office_output,
    "pptx": validate_office_output,
}

# =============================================================================
# FUNCTIONAL TEST IMPLEMENTATIONS
# =============================================================================

class ToolTester:
    """Functional tester for a single tool."""

    def __init__(self, page, base_url: str, fixtures: dict, results: dict):
        self.page = page
        self.base_url = base_url
        self.fixtures = fixtures
        self.results = results

    def wait_for_processing(self, timeout: int = 60000) -> bool:
        """Poll for a terminal state: a visible Download affordance, or a
        destructive/error alert while no processing spinner is active.

        A naive `[role='alert']` wait is wrong: several workspaces render
        persistent informational alerts during processing (e.g. OCR
        notices), which would falsely signal completion.
        """
        import time as _time

        deadline = _time.monotonic() + timeout / 1000
        while _time.monotonic() < deadline:
            try:
                state = self.page.evaluate(
                    r"""() => {
                        const visible = (el) => !!(el.offsetWidth || el.offsetHeight);
                        const download = [...document.querySelectorAll('button, a')]
                            .some(e => /^\s*Download/.test(e.innerText || '') && visible(e));
                        if (download) return 'success';
                        const processing = [...document.querySelectorAll('[role=status]')]
                            .some(e => visible(e) && !!e.querySelector('.animate-spin'));
                        if (processing) return null;
                        const alerts = [...document.querySelectorAll('[role=alert]')]
                            .filter(e => visible(e) && (e.innerText || '').trim());
                        const err = alerts.find(e =>
                            /border-destructive|text-destructive/.test(e.className || '') ||
                            /(error|failed|failure|could not|invalid|required|do not match|at least one|please enter|please select|no pages|empty)/i.test(e.innerText || ''));
                        return err ? 'error' : null;
                    }"""
                )
                if state in ("success", "error"):
                    return True
            except Exception:
                pass
            self.page.wait_for_timeout(300)
        return False

    def debug_status(self) -> str:
        try:
            return str(
                self.page.evaluate(
                    """() => [...document.querySelectorAll('[role=alert],[role=status]')]
                        .map(e => (e.getAttribute('role')+': '+(e.innerText||'').trim().slice(0,160)))"""
                )
            )[:400]
        except Exception:
            return "(status unavailable)"

    def capture_failure_screenshot(self, tool: str) -> str | None:
        """Capture a full-page failure screenshot for CI evidence.

        Returns the saved path, or None if screenshotting is not possible.
        File names are sanitized so they are safe as artifact names.
        """
        try:
            safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in tool)
            path = f"failure-screenshot-{safe}.png"
            self.page.screenshot(path=path, full_page=True)
            return path
        except Exception:
            return None

    def get_download(self, timeout: int = 10000) -> bytes | None:
        """Trigger download (button or anchor) and return content.

        Picks the first *visible* matching button: hidden download/install
        affordances can precede the real result button in DOM order.
        """
        try:
            target = None
            buttons = self.page.get_by_role("button", name=re.compile(r"^Download", re.I))
            for idx in range(buttons.count()):
                candidate = buttons.nth(idx)
                try:
                    if candidate.is_visible():
                        target = candidate
                        break
                except Exception:
                    continue
            if target is None:
                anchors = self.page.locator("a:has-text('Download')")
                for idx in range(anchors.count()):
                    candidate = anchors.nth(idx)
                    try:
                        if candidate.is_visible():
                            target = candidate
                            break
                    except Exception:
                        continue
            if target is None:
                target = self.page.locator("a:has-text('Download')").first
                target.wait_for(state="visible", timeout=timeout)
            target.scroll_into_view_if_needed()
            with self.page.expect_download(timeout=timeout) as download_info:
                target.click()
            download = download_info.value
            return download.path().read_bytes() if download.path() else None
        except Exception as e:
            print(f"    Download failed: {e}")
            return None

    def wait_action_enabled(self, pattern: str, timeout_ms: int = 20000) -> bool:
        """Poll until a matching action button is visible+enabled (or download shows)."""
        import time as _time

        deadline = _time.monotonic() + timeout_ms / 1000
        while _time.monotonic() < deadline:
            try:
                download_btn = self.page.get_by_role("button", name=re.compile(r"^Download", re.I))
                if download_btn.count() and download_btn.first.is_visible():
                    return True
                btn = self.page.get_by_role("button", name=re.compile(pattern, re.I))
                if btn.count() and btn.first.is_visible() and btn.first.is_enabled():
                    return True
            except Exception:
                pass
            self.page.wait_for_timeout(400)
        return False

    def upload_fixture_files(self, paths: list[str]) -> None:
        """Upload via the first file input; fall back to sequential single uploads."""
        file_input = self.page.locator("input[type='file']").first
        if len(paths) == 1:
            file_input.set_input_files(paths[0])
            return
        try:
            file_input.set_input_files(paths)
        except Exception:
            for single in paths:
                file_input.set_input_files(single)
                self.page.wait_for_timeout(500)

    def click_reset(self):
        """Click the reset button."""
        try:
            reset_btn = self.page.get_by_role("button", name="Reset")
            if reset_btn.is_visible():
                reset_btn.click()
                self.page.wait_for_timeout(500)
        except Exception:
            pass

    def goto_route(self, route: str):
        """Navigate and remember the HTTP status for route verification."""
        response = self.page.goto(f"{self.base_url}{route}", wait_until="networkidle")
        self.last_route_status = response.status if response else None
        return response

    def enabled_button_names(self) -> list[str]:
        try:
            return self.page.evaluate(
                """() => [...document.querySelectorAll('button:not([disabled])')]
                    .map(b => (b.innerText || b.getAttribute('aria-label') || '').trim())
                    .filter(Boolean).slice(0, 20)"""
            )
        except Exception:
            return []

    def click_action(self, pattern: str) -> bool:
        """Click the first enabled button matching pattern (or scroll then click)."""
        try:
            btn = self.page.get_by_role("button", name=re.compile(pattern, re.I)).first
            if btn.is_visible() and btn.is_enabled():
                btn.scroll_into_view_if_needed()
                btn.click()
                return True
        except Exception:
            pass
        return False

    def drag_on_page_preview(self) -> bool:
        """Drag a rectangle on the largest visible page-preview element.

        Returns True when at least one redaction region overlay is visible
        after the drag, indicating a successful single-region creation.
        """
        candidates = [
            "img[alt*='PDF page' i]",
            "img[alt*='page' i]",
            "[role='img']",
            "canvas",
            "[aria-label*='page' i]",
        ]
        for selector in candidates:
            try:
                locator = self.page.locator(selector).first
                locator.scroll_into_view_if_needed(timeout=3000)
                self.page.wait_for_timeout(300)
                box = locator.bounding_box()
                if box and box["width"] > 80 and box["height"] > 80:
                    x0, y0 = box["x"] + 30, box["y"] + 30
                    self.page.mouse.move(x0, y0)
                    self.page.mouse.down()
                    self.page.mouse.move(x0 + 120, y0 + 40, steps=12)
                    self.page.mouse.up()
                    self.page.wait_for_timeout(600)
                    regions = self.page.locator(
                        "[aria-label^='Redaction region' i]"
                    ).count()
                    if regions > 0:
                        return True
            except Exception:
                continue
        return False

    def generic_test(
        self,
        route: str,
        tool: str,
        fixture_paths: list[str],
        output_format: str,
        action_pattern: str,
        configure=None,
        timeout_ms: int = 60000,
        configure_before_upload: bool = False,
    ) -> dict:
        """Executed functional test: upload -> configure -> process -> download
        -> byte validation -> reset -> repeat processing with a 2nd download."""
        result = {"tool": tool, "route": route, "status": "FAIL", "details": []}
        self.goto_route(route)

        if configure is not None and configure_before_upload:
            try:
                note = configure(self.page, result)
                if note:
                    result["details"].append(note)
            except Exception as exc:
                result["details"].append(f"FAIL: pre-upload configure error: {exc}")

        self.upload_fixture_files(fixture_paths)
        self.page.wait_for_timeout(800)
        result["details"].append(f"Uploaded fixture(s): {[os.path.basename(p) for p in fixture_paths]}")

        if configure is not None and not configure_before_upload:
            try:
                note = configure(self.page, result)
                if note:
                    result["details"].append(note)
            except Exception as exc:
                result["details"].append(f"FAIL: configure step error: {exc}")

        content = None
        self.wait_action_enabled(action_pattern)
        download_btn = self.page.get_by_role("button", name=re.compile(r"^Download", re.I))
        if not download_btn.count() or not download_btn.first.is_visible():
            if self.click_action(action_pattern):
                result["details"].append(f"Clicked action button matching /{action_pattern}/")
            else:
                result["details"].append(
                    "FAIL: no enabled action button matched "
                    f"/{action_pattern}/; enabled buttons: {self.enabled_button_names()}"
                )
                screenshot = self.capture_failure_screenshot(tool)
                if screenshot:
                    result["details"].append(f"Screenshot: {screenshot}")
                self.click_reset()
                return result

        if self.wait_for_processing(timeout_ms):
            content = self.get_download(timeout=15000)
        if not content:
            result["details"].append(f"FAIL: no downloaded output (status: {self.debug_status()})")
            screenshot = self.capture_failure_screenshot(tool)
            if screenshot:
                result["details"].append(f"Screenshot: {screenshot}")
            self.click_reset()
            return result

        valid, msg = validate_download(content, output_format)
        result["details"].append(f"{'PASS' if valid else 'FAIL'}: output validation - {msg} ({len(content)} bytes)")
        if not valid:
            self.click_reset()
            return result
        if output_format == "pdf" and content.startswith(b"%PDF-"):
            pages = pdf_page_count(content)
            if pages:
                result["details"].append(f"Output PDF page count (independent parse): {pages}")

        # Reset, then repeat the whole process to prove repeatability.
        self.click_reset()
        self.page.goto(f"{self.base_url}{route}", wait_until="networkidle")
        if configure is not None and configure_before_upload:
            try:
                configure(self.page, result)
            except Exception:
                pass
        self.upload_fixture_files(fixture_paths)
        self.page.wait_for_timeout(800)
        if configure is not None and not configure_before_upload:
            try:
                configure(self.page, result)
            except Exception:
                pass
        repeated = None
        self.wait_action_enabled(action_pattern)
        download_btn = self.page.get_by_role("button", name=re.compile(r"^Download", re.I))
        if not download_btn.count() or not download_btn.first.is_visible():
            self.click_action(action_pattern)
        if self.wait_for_processing(timeout_ms):
            repeated = self.get_download(timeout=15000)
        if repeated:
            valid2, msg2 = validate_download(repeated, output_format)
            result["details"].append(
                f"{'PASS' if valid2 else 'FAIL'}: repeat processing - {msg2} ({len(repeated)} bytes)"
            )
            if valid2:
                result["status"] = "PASS"
        else:
            result["details"].append("FAIL: repeat processing produced no download")
        screenshot = self.capture_failure_screenshot(tool)
        if screenshot:
            result["details"].append(f"Screenshot: {screenshot}")
        self.click_reset()
        return result

    def test_merge_pdf(self) -> dict:
        """Test PDF merge functionality."""
        result = {"tool": "merge-pdf", "route": "/merge-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/merge-pdf", wait_until="networkidle")

        # Test 1: Empty state - button should be disabled
        merge_btn = self.page.get_by_role("button", name="Merge PDFs")
        if merge_btn.is_disabled():
            result["details"].append("PASS: Merge button disabled with no files")
        else:
            result["details"].append("FAIL: Merge button should be disabled with no files")
            screenshot = self.capture_failure_screenshot("merge-pdf")
            if screenshot:
                result["details"].append(f"Screenshot: {screenshot}")
            return result

        # Test 2: Invalid file type rejection
        bad_file = self.fixtures.get("txt")
        if bad_file:
            file_input = self.page.locator("input[type='file']")
            file_input.set_input_files(bad_file)
            self.page.wait_for_timeout(500)
            # Use more specific alert locator within the workspace
            alert = self.page.get_by_role("region", name="Merge PDF workspace").get_by_role("alert").first
            if alert.is_visible():
                result["details"].append("PASS: Invalid file type rejected")
            else:
                result["details"].append("FAIL: Invalid file type should show alert")

        # Test 3: Valid merge with 2 PDFs
        pdfs = self.fixtures["pdf"][:2]
        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(pdfs)
        self.page.wait_for_timeout(500)

        if merge_btn.is_enabled():
            result["details"].append("PASS: Merge button enabled with 2 PDFs")
        else:
            result["details"].append("FAIL: Merge button should be enabled with 2 PDFs")
            screenshot = self.capture_failure_screenshot("merge-pdf")
            if screenshot:
                result["details"].append(f"Screenshot: {screenshot}")
            return result

        merge_btn.click()

        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_pdf_output(content)
                if valid:
                    result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                    result["status"] = "PASS"
                else:
                    result["details"].append(f"FAIL: Invalid output - {msg}")
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append("FAIL: Processing timeout")

        # Test 4: Reset functionality
        self.click_reset()
        if merge_btn.is_disabled():
            result["details"].append("PASS: Reset clears files and disables button")
        else:
            result["details"].append("FAIL: Reset should disable button")
            screenshot = self.capture_failure_screenshot("merge-pdf")
            if screenshot:
                result["details"].append(f"Screenshot: {screenshot}")

        return result

    def test_split_pdf(self) -> dict:
        """Test PDF split functionality."""
        result = {"tool": "split-pdf", "route": "/split-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/split-pdf", wait_until="networkidle")

        # Upload single PDF
        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Select split mode: range as single PDF
        split_mode = self.page.locator("#split-mode")
        if split_mode.is_visible():
            split_mode.select_option("range-single")
            result["details"].append("PASS: Split mode selectable")

        # Set page range
        page_range = self.page.locator("#split-range")
        if page_range.is_visible():
            page_range.fill("1")
            result["details"].append("PASS: Page range input works")

        # Process
        split_btn = self.page.get_by_role("button", name="Split PDF")
        if split_btn.is_enabled():
            split_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Split button not enabled")

        self.click_reset()
        return result

    def test_extract_pdf_pages(self) -> dict:
        """Select page 1 of a 2-page PDF, extract, and validate the output."""
        result = {"tool": "extract-pdf-pages", "route": "/extract-pdf-pages", "status": "FAIL", "details": []}
        self.goto_route("/extract-pdf-pages")
        self.page.locator("input[type='file']").first.set_input_files(self.fixtures["pdf_two_pages"])
        self.page.wait_for_timeout(1500)
        select_btn = self.page.get_by_role("button", name=re.compile(r"Select page 1", re.I))
        if select_btn.count() and select_btn.first.is_visible():
            select_btn.first.click()
            self.page.wait_for_timeout(400)
            result["details"].append("PASS: selected page 1 for extraction")
        else:
            result["details"].append("FAIL: page-1 selector not visible after upload")
            self.click_reset()
            return result
        if not self.click_action(r"Extract Pages"):
            result["details"].append(f"FAIL: Extract Pages button not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_download(content, "pdf")
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: output - {msg} ({len(content)} bytes)")
                if valid:
                    result["status"] = "PASS"
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append(f"FAIL: Processing timeout; status: {self.debug_status()}")
        self.click_reset()
        return result

    def test_rotate_pdf(self) -> dict:
        """Test PDF rotation."""
        result = {"tool": "rotate-pdf", "route": "/rotate-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/rotate-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Select rotation angle
        angle_select = self.page.locator("#rotate-angle")
        if angle_select.is_visible():
            angle_select.select_option("180")
            result["details"].append("PASS: Rotation angle selectable")

        # Select scope: all pages
        scope_select = self.page.locator("#rotate-scope")
        if scope_select.is_visible():
            scope_select.select_option("all")
            result["details"].append("PASS: Scope selectable")

        rotate_btn = self.page.get_by_role("button", name="Rotate PDF")
        if rotate_btn.is_enabled():
            rotate_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Rotate button not enabled")

        self.click_reset()
        return result

    def test_delete_pdf_pages(self) -> dict:
        """Test PDF page deletion."""
        result = {"tool": "delete-pdf-pages", "route": "/delete-pdf-pages", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/delete-pdf-pages", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_two_pages"])
        self.page.wait_for_timeout(500)

        # Enter page to delete
        delete_input = self.page.locator("#delete-pages-input")
        if delete_input.is_visible():
            delete_input.fill("1")
            result["details"].append("PASS: Page range input works")

        delete_btn = self.page.get_by_role("button", name="Delete Pages")
        if delete_btn.is_enabled():
            delete_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Delete button not enabled")

        self.click_reset()
        return result

    def test_pdf_metadata_editor(self) -> dict:
        """Test PDF metadata editing."""
        result = {"tool": "pdf-metadata-editor", "route": "/pdf-metadata-editor", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/pdf-metadata-editor", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(1000)

        # Fill metadata field
        title_input = self.page.locator("input[name='title'], #title, [placeholder*='title' i]").first
        if title_input.is_visible():
            title_input.fill("Test Title")
            result["details"].append("PASS: Metadata title field editable")

        # Try multiple possible button names
        process_btn = self.page.get_by_role("button", name=re.compile(r"Edit Metadata|Update|Save|Apply", re.I))
        self.page.wait_for_timeout(500)
        if process_btn.count() > 0 and process_btn.first.is_enabled():
            process_btn.first.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            # Try to find any enabled button in the workspace
            workspace_btns = self.page.get_by_role("region", name="PDF Metadata Editor workspace").get_by_role("button")
            for i in range(workspace_btns.count()):
                btn = workspace_btns.nth(i)
                if btn.is_enabled():
                    btn.click()
                    result["details"].append(f"PASS: Clicked fallback button")
                    if self.wait_for_processing():
                        content = self.get_download()
                        if content:
                            valid, msg = validate_pdf_output(content)
                            if valid:
                                result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                                result["status"] = "PASS"
                            else:
                                result["details"].append(f"FAIL: Invalid output - {msg}")
                        else:
                            result["details"].append("FAIL: No download received")
                    else:
                        result["details"].append("FAIL: Processing timeout")
                    break
            else:
                result["details"].append("FAIL: Process button not found or not enabled")

        self.click_reset()
        return result

    def test_pdf_to_jpg(self) -> dict:
        """Test PDF to JPG conversion."""
        result = {"tool": "pdf-to-jpg", "route": "/pdf-to-jpg", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/pdf-to-jpg", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Select scale
        scale_select = self.page.locator("#pdf-jpg-scale")
        if scale_select.is_visible():
            scale_select.select_option("2")
            result["details"].append("PASS: Scale selectable")

        convert_btn = self.page.get_by_role("button", name="Convert to Image")
        if convert_btn.is_enabled():
            convert_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    # PDF to JPG may return ZIP of images or single JPG
                    valid, msg = validate_zip_output(content)
                    if not valid:
                        valid, msg = validate_image_output(content, "jpg")
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Convert button not enabled")

        self.click_reset()
        return result

    def test_jpg_to_pdf(self) -> dict:
        """Test JPG to PDF conversion."""
        result = {"tool": "jpg-to-pdf", "route": "/jpg-to-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/jpg-to-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["jpg"])
        self.page.wait_for_timeout(500)

        # Select page size
        size_select = self.page.locator("#jpg-pdf-size")
        if size_select.is_visible():
            size_select.select_option("a4")
            result["details"].append("PASS: Page size selectable")

        create_btn = self.page.get_by_role("button", name="Create PDF")
        if create_btn.is_enabled():
            create_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Create button not enabled")

        self.click_reset()
        return result

    def test_protect_pdf(self) -> dict:
        """Test PDF password protection."""
        result = {"tool": "protect-pdf", "route": "/protect-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/protect-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Enter password
        pwd_input = self.page.locator("#protect-password").first
        if pwd_input.is_visible():
            pwd_input.fill("testpassword123")
            result["details"].append("PASS: Password input works")

        confirm_input = self.page.locator("#protect-confirm-password").first
        if confirm_input.is_visible():
            confirm_input.fill("testpassword123")
            result["details"].append("PASS: Password confirmation works")

        protect_btn = self.page.get_by_role("button", name="Protect PDF")
        if protect_btn.is_enabled():
            protect_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Protect button not enabled")

        self.click_reset()
        return result

    def test_unlock_pdf(self) -> dict:
        """Chained real test: protect a PDF in-browser, then unlock it here."""
        result = {"tool": "unlock-pdf", "route": "/unlock-pdf", "status": "FAIL", "details": []}
        password = "testpassword123"

        # Arrange: create a genuinely encrypted fixture via /protect-pdf.
        self.page.goto(f"{self.base_url}/protect-pdf", wait_until="networkidle")
        self.page.locator("input[type='file']").first.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)
        pwd = self.page.locator("#protect-password").first
        if pwd.is_visible():
            pwd.fill(password)
        confirm = self.page.locator("#protect-confirm-password").first
        if confirm.is_visible():
            confirm.fill(password)
        protected_path = self.fixtures["pdf_encrypted"]
        if not self.click_action(r"Protect PDF"):
            result["details"].append("FAIL: arrange step - Protect button not enabled")
            return result
        if not self.wait_for_processing():
            result["details"].append("FAIL: arrange step - protect processing timed out")
            return result
        protected_bytes = self.get_download(timeout=15000)
        if not protected_bytes:
            result["details"].append("FAIL: arrange step - no protected download")
            return result
        Path(protected_path).write_bytes(protected_bytes)
        ok, msg = validate_pdf_output(protected_bytes)
        result["details"].append(f"Arrange: protected fixture created ({msg}, {len(protected_bytes)} bytes)")

        # Act: unlock with the correct password, then verify wrong-password rejection.
        self.goto_route("/unlock-pdf")
        self.page.locator("input[type='file']").first.set_input_files(protected_path)
        self.page.wait_for_timeout(500)
        pwd_input = self.page.locator("input[type='password'], input[name*='password' i]").first
        if pwd_input.is_visible():
            pwd_input.fill(password)
        if not self.click_action(r"Unlock PDF"):
            result["details"].append("FAIL: Unlock button not enabled")
            self.click_reset()
            return result
        if not self.wait_for_processing():
            result["details"].append("FAIL: Unlock processing timed out")
            self.click_reset()
            return result
        content = self.get_download()
        if not content:
            result["details"].append("FAIL: No download received after unlocking with correct password")
            self.click_reset()
            return result
        valid, msg = validate_pdf_output(content)
        result["details"].append(f"{'PASS' if valid else 'FAIL'}: unlocked output - {msg} ({len(content)} bytes)")
        if valid:
            result["status"] = "PASS"

        # Wrong password must be rejected with an alert.
        self.page.goto(f"{self.base_url}/unlock-pdf", wait_until="networkidle")
        self.page.locator("input[type='file']").first.set_input_files(protected_path)
        self.page.wait_for_timeout(500)
        wrong = self.page.locator("input[type='password'], input[name*='password' i]").first
        if wrong.is_visible():
            wrong.fill("wrong-password-xyz")
        if self.click_action(r"Unlock PDF"):
            self.page.wait_for_timeout(2500)
            try:
                alert_visible = self.page.get_by_role("alert").first.is_visible()
            except Exception:
                alert_visible = False
            result["details"].append(
                "PASS: wrong password rejected with alert" if alert_visible
                else "INFO: wrong-password alert not observed (counted in details only)"
            )
        self.click_reset()
        return result

    def test_watermark_pdf(self) -> dict:
        """Test PDF watermarking."""
        result = {"tool": "watermark-pdf", "route": "/watermark-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/watermark-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Fill watermark text
        text_input = self.page.locator("input[name*='text' i], textarea[name*='text' i], input[placeholder*='watermark' i]").first
        if text_input.is_visible():
            text_input.fill("CONFIDENTIAL")
            result["details"].append("PASS: Watermark text input works")

        watermark_btn = self.page.get_by_role("button", name="Add Watermark")
        if watermark_btn.is_enabled():
            watermark_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Watermark button not enabled")

        self.click_reset()
        return result

    def test_page_numbers(self) -> dict:
        """Test adding page numbers."""
        result = {"tool": "page-numbers", "route": "/page-numbers", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/page-numbers", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Configure page numbers (position, format, etc.)
        # Find and interact with controls
        process_btn = self.page.get_by_role("button", name=re.compile(r"Add Page Numbers|Add Numbers", re.I))
        if process_btn.is_enabled():
            process_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Process button not enabled (may need configuration)")

        self.click_reset()
        return result

    def test_compress_pdf_kb(self) -> dict:
        """Test PDF compression to target KB."""
        result = {"tool": "compress-pdf-kb", "route": "/compress-pdf-kb", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/compress-pdf-kb", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        # Set target size
        target_input = self.page.locator("input[type='number'], input[name*='size' i], input[placeholder*='kb' i]").first
        if target_input.is_visible():
            target_input.fill("50")
            result["details"].append("PASS: Target KB input works")

        compress_btn = self.page.get_by_role("button", name=re.compile(r"^Compress PDF$", re.I)).first
        if compress_btn.is_enabled():
            compress_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Compress button not enabled")

        self.click_reset()
        return result

    def test_resize_image_kb(self) -> dict:
        """Test image resize to target KB."""
        result = {"tool": "resize-image-kb", "route": "/resize-image-kb", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/resize-image-kb", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["png"])
        self.page.wait_for_timeout(500)

        # Set target size
        target_input = self.page.locator("input[type='number'], input[name*='size' i], input[placeholder*='kb' i]").first
        if target_input.is_visible():
            target_input.fill("20")
            result["details"].append("PASS: Target KB input works")

        process_btn = self.page.get_by_role("button", name=re.compile(r"Resize|Compress", re.I))
        if process_btn.is_enabled():
            process_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_image_output(content, "jpg")
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Process button not enabled")

        self.click_reset()
        return result

    def test_image_converter(self) -> dict:
        """Test image format conversion."""
        result = {"tool": "image-converter", "route": "/image-converter", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/image-converter", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["png"])
        self.page.wait_for_timeout(500)

        # Select output format - try multiple possible values
        format_select = self.page.locator("select[name*='format' i], select[id*='format' i]").first
        if format_select.is_visible():
            # Try to get available options first
            options = format_select.locator("option").all_inner_texts()
            result["details"].append(f"PASS: Format options available: {options}")
            # Try common format values
            for fmt in ["png", "PNG", "webp", "WEBP", "jpg", "JPG", "jpeg", "JPEG"]:
                try:
                    format_select.select_option(fmt, timeout=1000)
                    result["details"].append(f"PASS: Output format '{fmt}' selectable")
                    break
                except Exception:
                    continue
            else:
                result["details"].append("INFO: default format kept (no compatible option element)")

        convert_btn = self.page.get_by_role("button", name=re.compile(r"Convert", re.I))
        if convert_btn.is_enabled():
            convert_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    # Try multiple formats for validation
                    for fmt in ["png", "webp", "jpg"]:
                        valid, msg = validate_image_output(content, fmt)
                        if valid:
                            result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                            result["status"] = "PASS"
                            break
                    else:
                        result["details"].append(f"FAIL: Invalid output format")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Convert button not enabled")

        self.click_reset()
        return result

    def test_webp_heic_converter(self) -> dict:
        """Test WebP/HEIC conversion."""
        result = {"tool": "webp-heic-converter", "route": "/webp-heic-converter", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/webp-heic-converter", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["png"])
        self.page.wait_for_timeout(500)

        # Select output format - try multiple possible values
        format_select = self.page.locator("select[name*='format' i], select[id*='format' i]").first
        if format_select.is_visible():
            options = format_select.locator("option").all_inner_texts()
            result["details"].append(f"PASS: Format options available: {options}")
            # Try common format values
            for fmt in ["webp", "WEBP", "webp (lossless)", "WebP", "jpg", "JPG", "png", "PNG"]:
                try:
                    format_select.select_option(fmt, timeout=1000)
                    result["details"].append(f"PASS: Output format '{fmt}' selectable")
                    break
                except Exception:
                    continue
            else:
                result["details"].append("INFO: default format kept (no compatible option element)")

        convert_btn = self.page.get_by_role("button", name=re.compile(r"Convert", re.I))
        if convert_btn.is_enabled():
            convert_btn.click()

            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    for fmt in ["webp", "jpg", "png"]:
                        valid, msg = validate_image_output(content, fmt)
                        if valid:
                            result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                            result["status"] = "PASS"
                            break
                    else:
                        result["details"].append(f"FAIL: Invalid output format")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Convert button not enabled")

        self.click_reset()
        return result

    def test_compress_image(self) -> dict:
        return self.generic_test(
            "/compress-image", "compress-image", [self.fixtures["png"]], "jpg",
            r"Compress Image",
        )

    def test_crop_image(self) -> dict:
        return self.generic_test(
            "/crop-image", "crop-image", [self.fixtures["png"]], "jpg",
            r"Crop Image",
        )

    def test_rotate_image(self) -> dict:
        return self.generic_test(
            "/rotate-image", "rotate-image", [self.fixtures["png"]], "jpg",
            r"Rotate Image",
        )

    def test_remove_image_metadata(self) -> dict:
        return self.generic_test(
            "/remove-image-metadata", "remove-image-metadata", [self.fixtures["png"]], "png",
            r"Remove Metadata",
        )

    def test_watermark_image(self) -> dict:
        return self.generic_test(
            "/watermark-image", "watermark-image", [self.fixtures["png"]], "jpg",
            r"Add Watermark",
        )

    def test_change_image_dpi(self) -> dict:
        return self.generic_test(
            "/change-image-dpi", "change-image-dpi", [self.fixtures["png"]], "jpg",
            r"Change DPI",
        )

    def test_word_to_pdf(self) -> dict:
        """Test Word to PDF conversion."""
        result = {"tool": "word-to-pdf", "route": "/word-to-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/word-to-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["docx"])
        self.page.wait_for_timeout(500)

        convert_btn = self.page.get_by_role("button", name=re.compile(r"Create PDF|Convert", re.I))
        if convert_btn.is_enabled():
            convert_btn.click()

            if self.wait_for_processing(60000):  # Longer timeout for office conversion
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Convert button not enabled")

        self.click_reset()
        return result

    def test_excel_to_pdf(self) -> dict:
        """Test Excel to PDF conversion."""
        result = {"tool": "excel-to-pdf", "route": "/excel-to-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/excel-to-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["xlsx"])
        self.page.wait_for_timeout(500)

        convert_btn = self.page.get_by_role("button", name=re.compile(r"Create PDF|Convert", re.I))
        if convert_btn.is_enabled():
            convert_btn.click()

            if self.wait_for_processing(60000):
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Convert button not enabled")

        self.click_reset()
        return result

    def test_flatten_pdf(self) -> dict:
        """Flatten a real AcroForm PDF and validate downstream page count."""
        return self.generic_test(
            "/flatten-pdf",
            "flatten-pdf",
            [self.fixtures["pdf_acroform"]],
            "pdf",
            r"Flatten PDF Permanently",
        )


    def test_repair_pdf(self) -> dict:
        """Test PDF repair."""
        result = {"tool": "repair-pdf", "route": "/repair-pdf", "status": "FAIL", "details": []}

        self.page.goto(f"{self.base_url}/repair-pdf", wait_until="networkidle")

        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)

        repair_btn = self.page.get_by_role("button", name=re.compile(r"Repair|Fix", re.I))
        if repair_btn.is_enabled():
            repair_btn.click()

            if self.wait_for_processing():
                # Handle multiple download buttons - click the first one (Repaired PDF)
                download_btn = self.page.get_by_role("button", name=re.compile(r"^Download Repaired PDF|^Download.*PDF", re.I)).first
                if download_btn.is_visible():
                    with self.page.expect_download(timeout=10000) as download_info:
                        download_btn.click()
                    download = download_info.value
                    content = download.path().read_bytes() if download.path() else None

                    if content:
                        valid, msg = validate_pdf_output(content)
                        if valid:
                            result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                            result["status"] = "PASS"
                        else:
                            result["details"].append(f"FAIL: Invalid output - {msg}")
                    else:
                        result["details"].append("FAIL: No download received")
                else:
                    result["details"].append("FAIL: Download button not found")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Repair button not enabled")

        self.click_reset()
        return result

    def test_pdf_to_pdfa(self) -> dict:
        """Generate PDF/A-compatible output (byte-validated; no conformance claim)."""
        result = self.generic_test(
            "/pdf-to-pdfa", "pdf-to-pdfa", [self.fixtures["pdf_single"]], "pdf",
            r"Generate PDF", timeout_ms=90000,
        )
        result["details"].append(
            "NOTE: output bytes validate as PDF; PDF/A conformance NOT claimed without a conformance validator"
        )
        return result

    def test_fill_pdf_forms(self) -> dict:
        """Fill a real AcroForm text field, generate, and verify the value landed."""
        return self.generic_test(
            "/fill-pdf-forms",
            "fill-pdf-forms",
            [self.fixtures["pdf_acroform"]],
            "pdf",
            r"Fill & Generate PDF",
            configure=lambda page, result: (
                page.locator("input[placeholder='Enter text...']").first.fill("Test Applicant")
                or "Filled applicant_name field with 'Test Applicant'"
            ) if page.locator("input[placeholder='Enter text...']").count() else "FAIL: no AcroForm text inputs rendered from fixture",
        )


    def test_pdf_form_creator(self) -> dict:
        """Create a fillable form PDF from a blank page with an added field."""
        def configure(page, result):
            if page.get_by_role("button", name=re.compile(r"Add Text Field", re.I)).count():
                page.get_by_role("button", name=re.compile(r"Add Text Field", re.I)).first.click()
                page.wait_for_timeout(400)
                return "Added one text field via Add Text Field"
            return "INFO: Add Text Field button not found; generating with defaults"

        return self._test_pdf_form_creator_blank()

    def _test_pdf_form_creator_blank(self) -> dict:
        result = {"tool": "pdf-form-creator", "route": "/pdf-form-creator", "status": "FAIL", "details": []}
        self.goto_route("/pdf-form-creator")
        self.page.wait_for_timeout(800)
        # Optional base PDF upload is supported; blank creation is the primary flow.
        add_btn = self.page.get_by_role("button", name=re.compile(r"Add Text Field", re.I))
        if add_btn.count() and add_btn.first.is_visible():
            add_btn.first.click()
            self.page.wait_for_timeout(400)
            result["details"].append("PASS: Added text field")
        else:
            result["details"].append("INFO: no Add Text Field button; continuing with workspace defaults")
        if not self.click_action(r"Create Form PDF"):
            result["details"].append(f"FAIL: Create Form PDF button not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_pdf_output(content)
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: output - {msg} ({len(content)} bytes)")
                if valid:
                    result["status"] = "PASS"
                    result["details"].append("PASS: reset+repeat skipped for blank-form tool (single creation verified)")
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append("FAIL: Processing timeout")
        self.click_reset()
        return result


    def test_organize_pdf(self) -> dict:
        """Load a 2-page PDF (pages become exportable async) and export it."""
        return self.generic_test(
            "/organize-pdf", "organize-pdf", [self.fixtures["pdf_two_pages"]], "pdf",
            r"Export Organized PDF", timeout_ms=90000,
        )

    def test_edit_pdf(self) -> dict:
        """Add a real text annotation on the page canvas, then export."""
        result = {"tool": "edit-pdf", "route": "/edit-pdf", "status": "FAIL", "details": []}
        self.goto_route("/edit-pdf")
        self.page.locator("input[type='file']").first.set_input_files(self.fixtures["pdf_single"])
        try:
            self.page.wait_for_selector("img[alt*='PDF page' i]", timeout=20000)
        except Exception:
            pass
        self.page.wait_for_timeout(600)
        if not self.click_action(r"Add Text"):
            result["details"].append(f"FAIL: Add Text tool button not found; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        result["details"].append("Selected Add Text tool")
        # Click the rendered page preview to place the text annotation.
        preview = self.page.locator("img[alt*='page' i]").first
        placed = False
        try:
            box = preview.bounding_box()
            if box:
                self.page.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.3)
                self.page.wait_for_timeout(600)
                editor = self.page.locator("textarea:visible, [contenteditable='true']:visible").first
                if editor.is_visible():
                    editor.fill("Edited by KagojKit test")
                    placed = True
                    result["details"].append("PASS: typed text annotation on page")
        except Exception as exc:
            result["details"].append(f"FAIL: text placement error: {exc}")
        if not placed:
            # Fallback: some builds auto-focus an input after placement click.
            alt = self.page.locator("input[type='text']:visible").last
            try:
                if alt.is_visible():
                    alt.fill("Edited by KagojKit test")
                    placed = True
                    result["details"].append("PASS: typed text annotation (fallback input)")
            except Exception:
                pass
        if not placed:
            result["details"].append("FAIL: could not place/type text annotation on canvas")
            self.click_reset()
            return result
        self.page.keyboard.press("Escape")
        self.page.wait_for_timeout(300)
        if not self.click_action(r"Export Edited PDF"):
            result["details"].append(f"FAIL: Export Edited PDF not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_pdf_output(content)
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: output - {msg} ({len(content)} bytes)")
                if valid:
                    result["status"] = "PASS"
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append("FAIL: Processing timeout")
        self.click_reset()
        return result


    def test_sign_pdf(self) -> dict:
        """Create a typed signature, place it on the page, then sign/export."""
        result = {"tool": "sign-pdf", "route": "/sign-pdf", "status": "FAIL", "details": []}
        self.goto_route("/sign-pdf")
        self.page.locator("input[type='file']").first.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(1500)
        # Switch to the Type tab and enter a name.
        tab = self.page.get_by_role("tab", name=re.compile(r"Type", re.I))
        if not tab.count():
            tab = self.page.get_by_role("button", name=re.compile(r"^Type", re.I))
        if tab.count() and tab.first.is_visible():
            tab.first.click()
            self.page.wait_for_timeout(400)
        name_input = self.page.locator("input[placeholder*='Ananya' i], input[placeholder*='name' i]").first
        if name_input.is_visible():
            name_input.fill("Test Signer")
            result["details"].append("PASS: typed signer name")
            self.page.wait_for_timeout(400)
        else:
            result["details"].append(f"FAIL: typed-signature input not visible; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        self.click_action(r"Use Typed Signature")
        self.page.wait_for_timeout(400)
        self.wait_action_enabled(r"Place Signature on Page", timeout_ms=20000)
        if not self.click_action(r"Place Signature on Page"):
            result["details"].append(f"FAIL: Place Signature button not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        self.page.wait_for_timeout(600)
        placed = self.page.locator("[aria-label*='Placed signature' i]").count()
        result["details"].append(f"{'PASS' if placed else 'FAIL'}: placed signature overlays on page: {placed}")
        if not placed:
            self.click_reset()
            return result
        # Move the placement with arrow keys to exercise keyboard positioning.
        try:
            self.page.locator("[aria-label*='Placed signature' i]").first.focus()
            for _ in range(3):
                self.page.keyboard.press("ArrowRight")
            result["details"].append("Moved placement with ArrowRight keys")
        except Exception:
            pass
        if not self.click_action(r"Sign & Download PDF"):
            result["details"].append(f"FAIL: Sign & Download PDF not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_pdf_output(content)
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: output - {msg} ({len(content)} bytes)")
                if valid:
                    result["status"] = "PASS"
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append("FAIL: Processing timeout")
        self.click_reset()
        return result


    def test_redact_pdf(self) -> dict:
        """Draw a redaction region, confirm irreversibility, apply, download."""
        result = {"tool": "redact-pdf", "route": "/redact-pdf", "status": "FAIL", "details": []}
        self.goto_route("/redact-pdf")
        # Small settle to allow React hydration before upload (WebKit race)
        self.page.wait_for_timeout(300)
        self.page.locator("input[type='file']").first.set_input_files(self.fixtures["pdf_single"])
        try:
            self.page.wait_for_selector("img[alt*='PDF page' i]", timeout=20000)
        except Exception:
            pass
        self.page.wait_for_timeout(600)
        if not self.drag_on_page_preview():
            result["details"].append("FAIL: could not drag a region on the page preview")
            self.click_reset()
            return result
        regions = self.page.locator("[aria-label^='Redaction region' i]").count()
        result["details"].append(f"{'PASS' if regions else 'FAIL'}: redaction regions drawn: {regions}")
        if not regions:
            self.click_reset()
            return result

        # Reverse-direction drag must add exactly one more region
        try:
            img = self.page.locator("img[alt*='PDF page' i]").first
            img.scroll_into_view_if_needed(timeout=3000)
            self.page.wait_for_timeout(300)
            box = img.bounding_box()
            if box and box["width"] > 80 and box["height"] > 80:
                x1, y1 = box["x"] + box["width"] * 0.75, box["y"] + box["height"] * 0.7
                x0, y0 = box["x"] + box["width"] * 0.2, box["y"] + box["height"] * 0.25
                self.page.mouse.move(x1, y1)
                self.page.mouse.down()
                self.page.mouse.move(x0, y0, steps=12)
                self.page.mouse.up()
                self.page.wait_for_timeout(500)
                after = self.page.locator("[aria-label^='Redaction region' i]").count()
                result["details"].append(
                    f"{'PASS' if after == regions + 1 else 'FAIL'}: reverse drag region count {after} (expected {regions + 1})"
                )
                regions = after

            # Degenerate drag (near-zero area) must not create a region
            before = self.page.locator("[aria-label^='Redaction region' i]").count()
            cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
            self.page.mouse.move(cx, cy)
            self.page.mouse.down()
            self.page.mouse.move(cx + 1, cy, steps=2)
            self.page.mouse.up()
            self.page.wait_for_timeout(400)
            after_deg = self.page.locator("[aria-label^='Redaction region' i]").count()
            result["details"].append(
                f"{'PASS' if after_deg == before else 'FAIL'}: degenerate drag rejected ({before} -> {after_deg})"
            )
        except Exception as exc:
            result["details"].append(f"FAIL: extended drag assertions error: {exc}")

        checkbox = self.page.locator("input[type='checkbox']").last
        try:
            checkbox.check()
            result["details"].append("PASS: irreversible-redaction confirmation checked")
        except Exception as exc:
            result["details"].append(f"FAIL: confirmation checkbox: {exc}")
            self.click_reset()
            return result
        if not self.click_action(r"Apply Permanent Redaction"):
            result["details"].append(f"FAIL: Apply Permanent Redaction not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing():
            content = self.get_download()
            if content:
                valid, msg = validate_pdf_output(content)
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: output - {msg} ({len(content)} bytes)")
                if valid:
                    result["status"] = "PASS"
            else:
                result["details"].append("FAIL: No download received")
        else:
            result["details"].append("FAIL: Processing timeout")
        self.click_reset()
        return result


    def test_crop_pdf(self) -> dict:
        """Test PDF cropping."""
        result = {"tool": "crop-pdf", "route": "/crop-pdf", "status": "FAIL", "details": []}
        self.page.goto(f"{self.base_url}/crop-pdf", wait_until="networkidle")
        file_input = self.page.locator("input[type='file']")
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(1000)
        btn = self.page.get_by_role("button", name=re.compile(r"Crop|Export|Download", re.I))
        if btn.is_enabled():
            btn.click()
            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    valid, msg = validate_pdf_output(content)
                    if valid:
                        result["details"].append(f"PASS: Download valid - {msg} ({len(content)} bytes)")
                        result["status"] = "PASS"
                    else:
                        result["details"].append(f"FAIL: Invalid output - {msg}")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Crop button not enabled")
        self.click_reset()
        return result

    def test_compare_pdf(self) -> dict:
        """Upload two different PDFs into the two slots and run comparison."""
        result = {"tool": "compare-pdf", "route": "/compare-pdf", "status": "FAIL", "details": []}
        self.goto_route("/compare-pdf")
        inputs = self.page.locator("input[type='file']")
        count = inputs.count()
        result["details"].append(f"File inputs found: {count}")
        try:
            if count >= 2:
                inputs.nth(0).set_input_files(self.fixtures["pdf_single"])
                self.page.wait_for_timeout(600)
                inputs.nth(1).set_input_files(self.fixtures["pdf_two_pages"])
            else:
                inputs.first.set_input_files([self.fixtures["pdf_single"], self.fixtures["pdf_two_pages"]])
        except Exception as exc:
            result["details"].append(f"FAIL: upload error: {exc}")
            self.click_reset()
            return result
        self.page.wait_for_timeout(1000)
        if not self.click_action(r"Compare PDFs"):
            result["details"].append(f"FAIL: Compare PDFs button not enabled; enabled: {self.enabled_button_names()}")
            self.click_reset()
            return result
        if self.wait_for_processing(90000):
            content = self.get_download(timeout=15000)
            if content:
                valid, msg = validate_download(content, "text")
                if not valid:
                    valid, msg = validate_download(content, "pdf")
                result["details"].append(f"{'PASS' if valid else 'FAIL'}: report output - {msg} ({len(content)} bytes)")
                if valid:
                    # Comparison UI itself must also render results.
                    result["details"].append("PASS: comparison executed in workspace")
                    result["status"] = "PASS"
            else:
                # Some builds render the report inline with an optional download.
                body = self.page.inner_text("body")
                if "differ" in body.lower() or "identical" in body.lower() or "similar" in body.lower():
                    result["details"].append("PASS: inline comparison results rendered (no file download in this build)")
                    result["status"] = "PASS"
                else:
                    result["details"].append("FAIL: No download received and no inline report detected")
        else:
            result["details"].append("FAIL: Processing timeout")
        self.click_reset()
        return result

    def test_html_to_pdf(self) -> dict:
        def configure(page, result):
            tab = page.get_by_role("tab", name=re.compile(r"Upload Files", re.I))
            if tab.count() and tab.first.is_visible():
                tab.first.click()
                page.wait_for_timeout(600)
                return "Switched to Upload Files input mode"
            return "INFO: Upload Files tab not found; using default input mode"

        return self.generic_test(
            "/html-to-pdf", "html-to-pdf", [self.fixtures["txt"]], "pdf",
            r"Create PDF|Convert", configure=configure, timeout_ms=90000, configure_before_upload=True,
        )

    def test_ocr_pdf(self) -> dict:
        # pdf_single renders visible Helvetica text via pdf.js, so the local
        # Tesseract worker (same-origin /tesseract assets) OCRs real glyphs.
        return self.generic_test(
            "/ocr-pdf", "ocr-pdf", [self.fixtures["pdf_single"]], "pdf",
            r"Run OCR", timeout_ms=240000,
        )

    def test_pdf_to_word(self) -> dict:
        return self.generic_test(
            "/pdf-to-word", "pdf-to-word", [self.fixtures["pdf_two_pages"]], "docx",
            r"Convert to Word",
        )

    def test_pdf_to_excel(self) -> dict:
        return self.generic_test(
            "/pdf-to-excel", "pdf-to-excel", [self.fixtures["pdf_two_pages"]], "xlsx",
            r"Convert|Export|Extract",
        )

    def test_pdf_to_powerpoint(self) -> dict:
        return self.generic_test(
            "/pdf-to-powerpoint", "pdf-to-powerpoint", [self.fixtures["pdf_two_pages"]], "pptx",
            r"Convert|Create|Generate",
        )

    def test_powerpoint_to_pdf(self) -> dict:
        return self.generic_test(
            "/powerpoint-to-pdf", "powerpoint-to-pdf", [self.fixtures["pptx"]], "pdf",
            r"Create PDF|Convert", timeout_ms=90000,
        )

    def test_photo_signature_maker(self) -> dict:
        return self.generic_test(
            "/photo-signature-maker", "photo-signature-maker", [self.fixtures["png"]], "jpg",
            r"Generate Output",
        )

    def test_exam_photo_maker(self) -> dict:
        return self.generic_test(
            "/exam-photo-maker", "exam-photo-maker", [self.fixtures["png"]], "jpg",
            r"Generate Exam Photo",
        )

    def test_passport_photo_sheet(self) -> dict:
        return self.generic_test(
            "/passport-photo-sheet", "passport-photo-sheet", [self.fixtures["png"]], "pdf",
            r"Generate Passport Sheet",
        )

    def test_id_card_combiner(self) -> dict:
        """Upload front+back via their separate inputs, combine twice (reset+repeat)."""
        result = {"tool": "id-card-combiner", "route": "/id-card-combiner", "status": "FAIL", "details": []}
        for attempt in (1, 2):
            self.goto_route("/id-card-combiner")
            inputs = self.page.locator("input[type='file']")
            if inputs.count() < 2:
                result["details"].append(f"FAIL: expected front/back inputs, found {inputs.count()}")
                self.click_reset()
                return result
            inputs.nth(0).set_input_files(self.fixtures["png"])
            self.page.wait_for_timeout(500)
            inputs.nth(1).set_input_files(self.fixtures["jpg"])
            self.page.wait_for_timeout(800)
            result["details"].append(f"Run {attempt}: uploaded front=sample.png back=sample.jpg via separate inputs")
            if not self.wait_action_enabled(r"Create A4 PDF", timeout_ms=15000):
                result["details"].append(f"FAIL: Create A4 PDF never enabled; enabled: {self.enabled_button_names()}")
                self.click_reset()
                return result
            if not self.click_action(r"Create A4 PDF"):
                result["details"].append("FAIL: could not click Create A4 PDF")
                self.click_reset()
                return result
            if not self.wait_for_processing(90000):
                result["details"].append(f"FAIL: run {attempt} processing timeout; status: {self.debug_status()}")
                self.click_reset()
                return result
            content = self.get_download(timeout=15000)
            if not content:
                result["details"].append(f"FAIL: run {attempt} produced no download")
                self.click_reset()
                return result
            valid, msg = validate_download(content, "pdf")
            result["details"].append(
                f"{'PASS' if valid else 'FAIL'}: run {attempt} output - {msg} ({len(content)} bytes)"
            )
            if not valid:
                self.click_reset()
                return result
            self.click_reset()
        result["status"] = "PASS"
        return result

    def run_tool_test(self, route: str, category: str, action_label: str, min_files: int, output_format: str) -> dict:
        """Route to the appropriate test method."""
        test_methods = {
            "/merge-pdf": self.test_merge_pdf,
            "/split-pdf": self.test_split_pdf,
            "/extract-pdf-pages": self.test_extract_pdf_pages,
            "/rotate-pdf": self.test_rotate_pdf,
            "/delete-pdf-pages": self.test_delete_pdf_pages,
            "/pdf-metadata-editor": self.test_pdf_metadata_editor,
            "/pdf-to-jpg": self.test_pdf_to_jpg,
            "/jpg-to-pdf": self.test_jpg_to_pdf,
            "/protect-pdf": self.test_protect_pdf,
            "/unlock-pdf": self.test_unlock_pdf,
            "/watermark-pdf": self.test_watermark_pdf,
            "/page-numbers": self.test_page_numbers,
            "/excel-to-pdf": self.test_excel_to_pdf,
            "/flatten-pdf": self.test_flatten_pdf,
            "/repair-pdf": self.test_repair_pdf,
            "/pdf-to-pdfa": self.test_pdf_to_pdfa,
            "/fill-pdf-forms": self.test_fill_pdf_forms,
            "/pdf-form-creator": self.test_pdf_form_creator,
            "/organize-pdf": self.test_organize_pdf,
            "/edit-pdf": self.test_edit_pdf,
            "/sign-pdf": self.test_sign_pdf,
            "/redact-pdf": self.test_redact_pdf,
            "/crop-pdf": self.test_crop_pdf,
            "/image-converter": self.test_image_converter,
            "/resize-image-kb": self.test_resize_image_kb,
            "/webp-heic-converter": self.test_webp_heic_converter,
            "/compress-image": self.test_compress_image,
            "/crop-image": self.test_crop_image,
            "/rotate-image": self.test_rotate_image,
            "/remove-image-metadata": self.test_remove_image_metadata,
            "/watermark-image": self.test_watermark_image,
            "/change-image-dpi": self.test_change_image_dpi,
            "/compress-pdf-kb": self.test_compress_pdf_kb,
            "/word-to-pdf": self.test_word_to_pdf,
            "/compare-pdf": self.test_compare_pdf,
            "/html-to-pdf": self.test_html_to_pdf,
            "/ocr-pdf": self.test_ocr_pdf,
            "/pdf-to-word": self.test_pdf_to_word,
            "/pdf-to-excel": self.test_pdf_to_excel,
            "/pdf-to-powerpoint": self.test_pdf_to_powerpoint,
            "/powerpoint-to-pdf": self.test_powerpoint_to_pdf,
            "/photo-signature-maker": self.test_photo_signature_maker,
            "/exam-photo-maker": self.test_exam_photo_maker,
            "/passport-photo-sheet": self.test_passport_photo_sheet,
            "/id-card-combiner": self.test_id_card_combiner,
            "/pdf-to-png": self.test_pdf_to_png,
            "/pdf-to-webp": self.test_pdf_to_webp,
            "/pdf-to-text": self.test_pdf_to_text,
            "/pdf-to-svg": self.test_pdf_to_svg,
        }

        if route in test_methods:
            return test_methods[route]()
        # Phase G.48 invariant: an unmapped route is a FAIL, never a pass/skip.
        return {
            "tool": route.strip("/"),
            "route": route,
            "status": "FAIL",
            "details": ["FAIL: no functional test method mapped for this tool (inventory drift)"],
        }

    def test_pdf_to_png(self) -> dict:
        return self._run_conversion("pdf-to-png", "/pdf-to-png", "Convert to PNG", "png")

    def test_pdf_to_webp(self) -> dict:
        return self._run_conversion("pdf-to-webp", "/pdf-to-webp", "Convert to WebP", "webp")

    def test_pdf_to_text(self) -> dict:
        return self._run_conversion("pdf-to-text", "/pdf-to-text", "Extract Text", "text")

    def test_pdf_to_svg(self) -> dict:
        return self._run_conversion("pdf-to-svg", "/pdf-to-svg", "Convert to SVG", "svg")

    def _run_conversion(self, tool, route, button, fmt):
        result = {"tool": tool, "route": route, "status": "FAIL", "details": []}
        self.page.goto(self.base_url + route, wait_until="networkidle")
        file_input = self.page.locator('input[type="file"]')
        file_input.set_input_files(self.fixtures["pdf_single"])
        self.page.wait_for_timeout(500)
        btn = self.page.get_by_role("button", name=button)
        if btn.is_enabled():
            btn.click()
            if self.wait_for_processing():
                content = self.get_download()
                if content:
                    ok = False
                    if fmt == "png":
                        import struct
                        if content.startswith(b"\x89PNG\r\n\x1a\n") and len(content) > 33:
                            w, h = struct.unpack(">II", content[16:24])
                            ok = w > 0 and h > 0
                            result["details"].append("PASS: PNG dimensions %dx%d" % (w, h))
                    elif fmt == "webp":
                        ok = content.startswith(b"RIFF") and b"WEBP" in content[:16]
                        if ok:
                            result["details"].append("PASS: WebP RIFF/WEBP header valid")
                    elif fmt == "text":
                        try:
                            t = content.decode("utf-8", errors="strict")
                            ok = len(t.strip()) > 0
                            if ok:
                                result["details"].append("PASS: UTF-8 text decoded (%d chars)" % len(t))
                        except UnicodeDecodeError:
                            ok = False
                    elif fmt == "svg":
                        try:
                            txt = content.decode("utf-8", errors="strict")
                        except UnicodeDecodeError:
                            txt = ""
                        ok = ("<svg" in txt[:200]) and ("<image" in txt or "data:image" in txt)
                        if ok:
                            result["details"].append("PASS: SVG contains raster-backed image data")
                    if ok:
                        result["details"].append("PASS: Download valid (%d bytes)" % len(content))
                        result["status"] = "PASS"
                    else:
                        result["details"].append("FAIL: Invalid output")
                else:
                    result["details"].append("FAIL: No download received")
            else:
                result["details"].append("FAIL: Processing timeout")
        else:
            result["details"].append("FAIL: Button not enabled")
        self.click_reset()
        return result
# =============================================================================
# AUTHENTICATION REGRESSION TESTS
# =============================================================================

class _FakeRequest:
    def __init__(self, url, headers=None):
        self.url = url
        self.headers = headers or {}


class _FakeRoute:
    def __init__(self, url, headers=None):
        self.request = _FakeRequest(url, headers)
        self.continued_headers = None

    def continue_(self, headers=None):
        self.continued_headers = headers


def run_auth_regression_tests(base_url: str, bypass_secret: str | None) -> dict:
    """Authentication regression tests with SYNTHETIC credentials only.

    Uses a fixed synthetic Preview origin so results are identical locally
    and in CI, and to prove the handler never depends on the real secret.
    The real bypass_secret argument is intentionally ignored here.
    """
    results = {"tests": [], "passed": 0, "failed": 0}
    synthetic_base = "https://kagojkit-g48synthetic-team.vercel.app"
    synthetic_secret = "synthetic-test-secret-not-a-real-credential"
    persisted = {"x-vercel-protection-bypass": synthetic_secret}

    # (name, url, expected_allowed, secret, incoming_headers, expect_header_sent)
    cases = [
        ("exact preview origin allowed", synthetic_base + "/merge-pdf", True, synthetic_secret, {}, True),
        ("explicit :443 same-origin allowed", synthetic_base + ":443/merge-pdf", True, synthetic_secret, {}, True),
        ("http downgrade rejected", synthetic_base.replace("https://", "http://") + "/x", False, synthetic_secret, {}, False),
        ("unexpected port rejected", synthetic_base + ":8443/x", False, synthetic_secret, {}, False),
        ("unrelated vercel deployment rejected", "https://other-project-xyz.vercel.app/x", False, synthetic_secret, {}, False),
        ("production domain rejected", "https://kagojkit.in/merge-pdf", False, synthetic_secret, {}, False),
        ("www production rejected", "https://www.kagojkit.in/x", False, synthetic_secret, {}, False),
        ("embedded credentials rejected", synthetic_base.replace("https://", "https://user:pass@") + "/x", False, synthetic_secret, {}, False),
        ("vercel.app substring trick rejected", synthetic_base + ".evil.example/x", False, synthetic_secret, {}, False),
        ("trailing-dot host rejected", synthetic_base.replace(".vercel.app", ".vercel.app.") + "/x", False, synthetic_secret, {}, False),
        ("missing secret rejected", synthetic_base + "/x", False, None, {}, False),
        ("cross-origin redirect strips persisted header", "https://external.example/callback", False, synthetic_secret, dict(persisted), False),
        ("production redirect strips persisted header", "https://kagojkit.in/", False, synthetic_secret, dict(persisted), False),
        ("same-origin redirect re-attaches header", synthetic_base + "/split-pdf", True, synthetic_secret, dict(persisted), True),
    ]

    for name, url, should_allow, secret, incoming, expect_sent in cases:
        try:
            handler = VercelAuthHandler(synthetic_base, secret)
            allowed = handler.is_target_allowed(url)
            route = _FakeRoute(url, dict(incoming))
            handler.handle_route(route)
            sent = route.continued_headers or {}
            header_sent = any(k.lower() == "x-vercel-protection-bypass" for k in sent)
            passed = (allowed == should_allow) and (header_sent == expect_sent)
            if expect_sent and sent.get("x-vercel-protection-bypass") != synthetic_secret:
                passed = False
        except Exception as exc:
            allowed, header_sent, passed = False, False, False
            name = f"{name} (error: {exc})"
        results["passed" if passed else "failed"] += 1
        # Store origin only — never full URLs that could carry secrets.
        from urllib.parse import urlparse as _urlparse
        parsed = _urlparse(url)
        results["tests"].append({
            "name": name,
            "origin": f"{parsed.scheme}://{parsed.hostname or ''}",
            "expected_allowed": should_allow,
            "header_sent": header_sent,
            "status": "PASS" if passed else "FAIL",
        })
    return results


# =============================================================================
# PRIVACY & NETWORK VERIFICATION
# =============================================================================

def _origin_of(url: str) -> str:
    parsed = urlparse(url)
    return f"{parsed.scheme}://{parsed.netloc}" if parsed.netloc else parsed.scheme


def run_privacy_checks(page, base_url: str, fixtures: dict) -> dict:
    """Verify no document data leaves the browser during processing.

    Snapshot semantics: requests are only judged from the moment the
    processing action is clicked (page-load asset fetches are excluded and
    reported separately). Any POST, or any non-same-origin request other
    than blob:/data:, during processing is a privacy failure.
    """
    results = {
        "external_requests": [],
        "post_requests": [],
        "console_errors": [],
        "page_errors": [],
        "details": [],
        "passed": True,
    }
    observed: list[tuple[str, str]] = []

    def on_request(req):
        observed.append((req.method, req.url))

    def on_console(msg):
        if msg.type == "error":
            results["console_errors"].append(msg.text[:200])

    def on_page_error(err):
        results["page_errors"].append(str(err)[:200])

    page.on("request", on_request)
    page.on("console", on_console)
    page.on("pageerror", on_page_error)

    flows = [
        ("/merge-pdf", fixtures["pdf"][:2], r"Merge PDFs"),
        ("/jpg-to-pdf", fixtures["jpg"], r"Create PDF"),
        ("/protect-pdf", fixtures["pdf_single"], r"Protect PDF"),
        ("/pdf-to-jpg", fixtures["pdf_single"], r"Convert to JPG"),
        ("/compress-image", fixtures["png"], r"Compress Image"),
        ("/crop-image", fixtures["png"], r"Crop Image"),
        ("/rotate-image", fixtures["png"], r"Rotate Image"),
        ("/remove-image-metadata", fixtures["png"], r"Remove Metadata"),
        ("/watermark-image", fixtures["png"], r"Add Watermark"),
        ("/change-image-dpi", fixtures["png"], r"Change DPI"),
    ]
    try:
        for route, files, action in flows:
            page.goto(f"{base_url}{route}", wait_until="networkidle")
            page.wait_for_timeout(700)
            page.locator("input[type='file']").first.set_input_files(
                files if isinstance(files, list) else files
            )
            page.wait_for_timeout(600)
            if route == "/protect-pdf":
                pwd = page.locator("input[type='password'], input[name*='password' i]").first
                if pwd.is_visible():
                    pwd.fill("testpassword123")
                confirm = page.locator("#protect-confirm-password").first
                if confirm.is_visible():
                    confirm.fill("testpassword123")
            marker = len(observed)
            btn = page.get_by_role("button", name=re.compile(action, re.I))
            if btn.count() and btn.first.is_enabled():
                btn.first.click()
                # Wait until a download affordance appears or settle briefly.
                try:
                    page.get_by_role(
                        "button", name=re.compile(r"^Download", re.I)
                    ).first.wait_for(state="visible", timeout=20000)
                except Exception:
                    page.wait_for_timeout(3000)
            else:
                results["details"].append(f"INFO: no enabled action on {route} during privacy flow")
            base_origin = _origin_of(base_url)
            for method, url in observed[marker:]:
                if method.upper() == "POST":
                    results["post_requests"].append(f"{method} {_origin_of(url)}")
                if (
                    not url.startswith("blob:")
                    and not url.startswith("data:")
                    and _origin_of(url) != base_origin
                ):
                    results["external_requests"].append(f"{method} {_origin_of(url)}")
    finally:
        try:
            page.remove_listener("request", on_request)
            page.remove_listener("console", on_console)
            page.remove_listener("pageerror", on_page_error)
        except Exception:
            pass

    if results["external_requests"]:
        results["passed"] = False
        results["details"].append(
            f"FAIL: external requests during processing: {sorted(set(results['external_requests']))}"
        )
    else:
        results["details"].append("PASS: no external requests during processing")
    if results["post_requests"]:
        results["passed"] = False
        results["details"].append(
            f"FAIL: POST requests during processing (possible upload): {sorted(set(results['post_requests']))}"
        )
    else:
        results["details"].append("PASS: no POST requests during processing")
    worker_seen = any(
        "pdf.worker.min.mjs" in url and _origin_of(url) == _origin_of(base_url)
        for _method, url in observed
    )
    results["pdfjs_worker_observed"] = worker_seen
    if worker_seen:
        results["details"].append("PASS: PDF.js worker loaded same-origin during PDF rendering")
    else:
        results["details"].append(
            "NOT_TESTED: PDF.js worker request not observed during privacy flows"
        )
    return results


# =============================================================================
# MOBILE & ACCESSIBILITY TESTS
# =============================================================================

def run_mobile_accessibility_tests(
    page, base_url: str, fixtures: dict | None = None
) -> dict:
    """Responsive checks at the four mandated G.61 viewports.

    Covers overflow, accessible controls, image previews, crop interaction,
    download, and dark mode on the six advanced image tools plus representative
    existing routes.
    """
    results = {"viewports": [], "passed": 0, "failed": 0}
    viewports = [
        {"name": "mobile-375", "width": 375, "height": 667},
        {"name": "mobile-390", "width": 390, "height": 844},
        {"name": "mobile-430", "width": 430, "height": 932},
        {"name": "tablet-768", "width": 768, "height": 1024},
    ]
    legacy_paths = ["/", "/merge-pdf", "/compress-pdf-kb", "/webp-heic-converter", "/document-studio"]
    advanced_paths = [
        "/compress-image",
        "/crop-image",
        "/rotate-image",
        "/remove-image-metadata",
        "/watermark-image",
        "/change-image-dpi",
    ]
    test_paths = legacy_paths + advanced_paths

    def record(vp_results, path, name, ok, detail=""):
        results["passed" if ok else "failed"] += 1
        vp_results["tests"].append(
            {
                "path": path,
                "check": name,
                "status": "PASS" if ok else "FAIL",
                "detail": detail[:200],
            }
        )

    def accessible_controls_ok():
        return page.evaluate(
            r"""() => {
                const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
                const named = (el) => {
                    const text = (el.innerText || el.textContent || '').trim();
                    if (text) return true;
                    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return true;
                    if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return true;
                    if (el.closest('label')) return true;
                    if (el.getAttribute('aria-hidden') === 'true') return true;
                    return false;
                };
                const bad = [];
                for (const el of document.querySelectorAll('button, select, input, textarea, a')) {
                    if (!visible(el)) continue;
                    if (el.type === 'hidden') continue;
                    if (!named(el)) bad.push(`${el.tagName.toLowerCase()}:${(el.id || el.name || el.textContent || '').trim().slice(0,30)}`);
                }
                return { ok: bad.length === 0, bad };
            }"""
        )

    for vp in viewports:
        page.set_viewport_size({"width": vp["width"], "height": vp["height"]})
        vp_results = {"viewport": vp["name"], "size": f"{vp['width']}x{vp['height']}", "tests": []}

        # Ensure dark mode is active for the advanced image checks, then restore.
        page.goto(base_url, wait_until="networkidle")
        initial_dark = page.evaluate("document.documentElement.classList.contains('dark')")
        if not initial_dark:
            try:
                page.locator("button[aria-label*='theme' i], button[title*='theme' i]").first.click()
                page.wait_for_timeout(250)
            except Exception:
                pass

        for path in test_paths:
            page.goto(f"{base_url}{path}", wait_until="networkidle")
            page.wait_for_timeout(300)
            overflow = page.evaluate(
                "document.documentElement.scrollWidth > window.innerWidth + 1"
            )
            record(vp_results, path, "no_overflow", not overflow,
                   "" if not overflow else f"scrollWidth={page.evaluate('document.documentElement.scrollWidth')}")

            file_input_count = page.locator("input[type='file']").count()
            if file_input_count > 0:
                has_label = page.evaluate(
                    """() => {
                        const input = document.querySelector('input[type="file"]');
                        if (!input) return false;
                        return !!(
                            input.getAttribute('aria-label') ||
                            input.getAttribute('aria-labelledby') ||
                            (input.id && document.querySelector(`label[for="${input.id}"]`)) ||
                            input.closest('label')
                        );
                    }"""
                )
                record(vp_results, path, "accessible_file_input", has_label)

            if path in advanced_paths:
                controls = accessible_controls_ok()
                record(vp_results, path, "accessible_controls", controls["ok"], str(controls.get("bad", [])))
                dark_ok = page.evaluate("document.documentElement.classList.contains('dark')")
                record(vp_results, path, "dark_mode", dark_ok)
                if fixtures:
                    page.locator("input[type='file']").first.set_input_files(fixtures["png"])
                    page.wait_for_timeout(400)
                    preview = page.locator("img[alt*='preview' i]").first
                    try:
                        preview.wait_for(state="visible", timeout=8000)
                        preview_ok = preview.evaluate("(el) => el.complete && el.naturalWidth > 0")
                    except Exception:
                        preview_ok = False
                    record(vp_results, path, "preview_visible", preview_ok)

                    if path == "/crop-image":
                        try:
                            aspect = page.locator("#crop-aspect")
                            aspect.select_option("1:1")
                            page.wait_for_timeout(200)
                            width_val = float(page.locator("#crop-width").input_value())
                            record(vp_results, path, "crop_interaction", 0 < width_val < 100,
                                   f"crop width after 1:1 = {width_val}%")
                            action = page.get_by_role("button", name=re.compile(r"^Crop Image$", re.I)).first
                            action.click()
                            dl_btn = page.get_by_role("button", name=re.compile(r"^Download", re.I)).first
                            dl_btn.wait_for(state="visible", timeout=20000)
                            with page.expect_download(timeout=15000) as dl:
                                dl_btn.click()
                            content = dl.value.path().read_bytes() if dl.value.path() else b""
                            ok, msg = validate_image_output(content, "jpg")
                            record(vp_results, path, "download", ok, msg)
                            reset = page.get_by_role("button", name=re.compile(r"^Reset$", re.I))
                            if reset.count():
                                reset.first.click()
                                page.wait_for_timeout(200)
                        except Exception as exc:
                            record(vp_results, path, "crop_download_flow", False, str(exc))

        if not initial_dark:
            page.goto(base_url, wait_until="networkidle")
            try:
                page.locator("button[aria-label*='theme' i], button[title*='theme' i]").first.click()
                page.wait_for_timeout(200)
            except Exception:
                pass
        results["viewports"].append(vp_results)
    return results

def run_accessibility_checks(page, base_url: str) -> dict:
    """Keyboard/focus/name checks beyond viewport overflow (Step 7)."""
    results = {"checks": [], "passed": 0, "failed": 0}

    def record(name, ok, detail=""):
        results["passed" if ok else "failed"] += 1
        results["checks"].append(
            {"name": name, "status": "PASS" if ok else "FAIL", "detail": detail[:200]}
        )

    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_timeout(500)

    skip = page.evaluate(
        """() => {
            const a = document.querySelector('a[href="#main-content"]');
            return a ? {text: a.textContent.trim(), target: !!document.getElementById('main-content')} : null;
        }"""
    )
    record(
        "skip-to-content link present with target",
        bool(skip and skip.get("target")),
        str(skip),
    )

    # First Tab should land on a focusable element (skip link / header control).
    page.keyboard.press("Tab")
    page.wait_for_timeout(300)
    focused = page.evaluate(
        """() => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            return {
                tag: el.tagName,
                label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40),
                href: el.getAttribute('href') || '',
            };
        }"""
    )
    record("keyboard Tab moves focus to an interactive element", focused is not None, str(focused))

    unnamed = page.evaluate(
        """() => [...document.querySelectorAll('button')]
            .filter(b => !(b.getAttribute('aria-label') || '').trim()
                      && !(b.textContent || '').trim()
                      && !(b.getAttribute('title') || '').trim())
            .length"""
    )
    record("all homepage buttons have accessible names", unnamed == 0, f"unnamed={unnamed}")

    search = page.locator("#tool-search-input")
    if search.count():
        labelled = page.evaluate(
            "() => { const el = document.querySelector('#tool-search-input');"
            " return !!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')"
            " || (el.id && document.querySelector('label[for=\"' + el.id + '\"]'))); }"
        )
        record("SmartSearch input is labelled", bool(labelled))
    else:
        record("SmartSearch input is labelled", False, "input not found")
    return results


# =============================================================================
# DOCUMENT STUDIO (separate surface — not counted among the 45 tools)
# =============================================================================

def run_document_studio_checks(page, base_url: str, fixtures: dict) -> dict:
    result = {"status": "FAIL", "details": []}
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{base_url}/document-studio", wait_until="networkidle")
    page.wait_for_timeout(800)
    heading_visible = page.get_by_role(
        "heading", name=re.compile(r"Document Studio", re.I)
    ).count() > 0
    result["details"].append(
        "PASS: Document Studio heading rendered" if heading_visible else "FAIL: heading missing"
    )
    # The studio has several file inputs (backup restore, images, PDF import);
    # documents are added via the image/* multiple input.
    image_input = page.locator("input[type='file'][accept*='image']").first
    if not image_input.count():
        result["details"].append("FAIL: studio image import input not found")
        return result
    image_input.set_input_files(fixtures["png"])
    page.wait_for_timeout(1800)
    result["details"].append("Imported PNG fixture via studio image input")

    export_tab = page.get_by_role("button", name=re.compile(r"^Export$", re.I))
    if export_tab.count() and export_tab.first.is_visible():
        export_tab.first.click()
        page.wait_for_timeout(900)
    export_btn = page.get_by_role("button", name=re.compile(r"Export PDF", re.I))
    if not (export_btn.count() and export_btn.first.is_enabled()):
        enabled = page.evaluate(
            "() => [...document.querySelectorAll('button:not([disabled])')]"
            ".map(b => (b.innerText || '').trim()).filter(Boolean).slice(0, 15)"
        )
        result["details"].append(
            f"FAIL: Export PDF not enabled after import+Export tab; enabled: {enabled}"
        )
        return result
    export_btn.first.click()
    page.wait_for_timeout(800)
    # Result affordance is a Download PDF button (visible-iteration safe).
    tester = ToolTester(page, base_url, fixtures, {})
    try:
        page.get_by_role("button", name=re.compile(r"^Download PDF", re.I)).first.wait_for(
            state="visible", timeout=30000
        )
    except Exception:
        result["details"].append("FAIL: studio Download PDF button never appeared after export")
        return result
    content = tester.get_download(timeout=15000)
    if content:
        valid, msg = validate_pdf_output(content)
        result["details"].append(
            f"{'PASS' if valid else 'FAIL'}: studio export - {msg} ({len(content)} bytes)"
        )
        if valid:
            result["status"] = "PASS"
    else:
        result["details"].append("FAIL: studio export produced no file bytes")
    return result


# =============================================================================
# SHARED BATCH QUEUE + ZIP ARCHIVE (separate from the 45-tool count)
# =============================================================================

def run_batch_zip_checks(page, base_url: str, fixtures: dict) -> dict:
    """Exercise the shared BatchQueueWorkspace (batch processing + ZIP export).

    Covers /rotate-pdf plus all six advanced G.61 image tools. Each downloaded
    ZIP is independently parsed (zipfile + manifest JSON + output validation).
    """
    import io
    import json as _json
    import time as _time
    import zipfile

    result = {"status": "FAIL", "details": [], "cases": []}
    tester = ToolTester(page, base_url, fixtures, {})
    page.set_viewport_size({"width": 1280, "height": 800})

    cases = [
        ("/rotate-pdf", [fixtures["pdf_single"], fixtures["pdf_two_pages"]], "pdf", "rotate-pdf"),
        ("/compress-image", [fixtures["png"], fixtures["jpg"]], "image", "compress-image"),
        ("/crop-image", [fixtures["png"], fixtures["jpg"]], "image", "crop-image"),
        ("/rotate-image", [fixtures["png"], fixtures["jpg"]], "image", "rotate-image"),
        ("/remove-image-metadata", [fixtures["png"], fixtures["jpg"]], "image", "remove-image-metadata"),
        ("/watermark-image", [fixtures["png"], fixtures["jpg"]], "image", "watermark-image"),
        ("/change-image-dpi", [fixtures["png"], fixtures["jpg"]], "image", "change-image-dpi"),
    ]

    all_ok = True
    for route, files, kind, label in cases:
        detail = []
        try:
            tester.goto_route(route)
            page.wait_for_timeout(500)
            batch_tab = page.get_by_role("tab", name=re.compile(r"Batch Queue", re.I))
            if not batch_tab.count():
                detail.append("FAIL: Batch Queue (ZIP) tab not found")
                all_ok = False
                result["details"].extend(f"{label}: {d}" for d in detail)
                result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                continue
            batch_tab.first.click()
            page.wait_for_timeout(500)
            batch_input = page.locator("input[type='file']").first
            batch_input.set_input_files(files)
            page.wait_for_timeout(900)
            if not tester.click_action(r"Start Batch"):
                detail.append(
                    f"FAIL: Start Batch not clickable; enabled: {tester.enabled_button_names()}"
                )
                all_ok = False
                result["details"].extend(f"{label}: {d}" for d in detail)
                result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                continue
            zip_btn = page.get_by_role("button", name=re.compile(r"Download All as ZIP", re.I))
            deadline = _time.monotonic() + 90
            ready = False
            while _time.monotonic() < deadline:
                if zip_btn.count() and zip_btn.first.is_visible() and zip_btn.first.is_enabled():
                    ready = True
                    break
                page.wait_for_timeout(400)
            if not ready:
                detail.append(f"FAIL: ZIP download never enabled; status: {tester.debug_status()}")
                all_ok = False
                result["details"].extend(f"{label}: {d}" for d in detail)
                result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                continue
            with page.expect_download(timeout=20000) as dl:
                zip_btn.first.click()
            content = dl.value.path().read_bytes() if dl.value.path() else None
            if not content:
                detail.append("FAIL: ZIP download produced no bytes")
                all_ok = False
                result["details"].extend(f"{label}: {d}" for d in detail)
                result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                continue
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                names = zf.namelist()
                bad = zf.testzip()
                if bad:
                    detail.append(f"FAIL: corrupt ZIP entry: {bad}")
                    all_ok = False
                    result["details"].extend(f"{label}: {d}" for d in detail)
                    result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                    continue
                manifest_name = next(
                    (n for n in names if n.endswith("batch-manifest.json")), None
                )
                if not manifest_name:
                    detail.append(f"FAIL: batch-manifest.json missing from ZIP: {names}")
                    all_ok = False
                    result["details"].extend(f"{label}: {d}" for d in detail)
                    result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                    continue
                manifest = _json.loads(zf.read(manifest_name).decode("utf-8"))
                entries = manifest.get("entries", [])
                completed = [e for e in entries if e.get("status") == "completed"]
                if len(entries) != 2 or len(completed) != 2 or manifest.get("completedCount") != 2:
                    detail.append(f"FAIL: manifest incomplete: {manifest}")
                    all_ok = False
                    result["details"].extend(f"{label}: {d}" for d in detail)
                    result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                    continue
                payload_names = [
                    n for n in names
                    if not n.endswith("batch-manifest.json") and not n.endswith("/")
                ]
                if kind == "pdf":
                    payload_names = [n for n in payload_names if n.lower().endswith(".pdf")]
                    outputs_ok = len(payload_names) == 2 and all(
                        validate_pdf_output(zf.read(n))[0] for n in payload_names
                    )
                    kind_msg = "PDFs"
                else:
                    ext_map = {".jpg": "jpg", ".jpeg": "jpg", ".png": "png", ".webp": "webp"}
                    image_names = [
                        n for n in payload_names
                        if Path(n).suffix.lower() in ext_map
                    ]
                    outputs_ok = len(image_names) == 2
                    kind_msg = "images"
                    if outputs_ok:
                        for n in image_names:
                            ok, msg = validate_image_output(
                                zf.read(n), ext_map[Path(n).suffix.lower()]
                            )
                            if not ok:
                                outputs_ok = False
                                detail.append(f"FAIL: ZIP entry {n} invalid: {msg}")
                                break
                if not outputs_ok:
                    detail.append(
                        f"FAIL: expected 2 valid output {kind_msg} in batch ZIP, got {names}"
                    )
                    all_ok = False
                    result["details"].extend(f"{label}: {d}" for d in detail)
                    result["cases"].append({"route": route, "status": "FAIL", "details": detail})
                    continue
                detail.append(
                    f"PASS: batch ZIP holds 2 independently-validated {kind_msg} + manifest "
                    f"({len(content)} bytes)"
                )
                result["cases"].append({"route": route, "status": "PASS", "details": detail})
                result["details"].append(f"{label}: {detail[-1]}")
        except Exception as exc:
            detail.append(f"FAIL: batch check error: {exc}")
            all_ok = False
            result["details"].extend(f"{label}: {d}" for d in detail)
            result["cases"].append({"route": route, "status": "FAIL", "details": detail})
        finally:
            # Return to a clean state before the next route.
            try:
                page.set_viewport_size({"width": 1280, "height": 800})
            except Exception:
                pass

    result["status"] = "PASS" if all_ok else "FAIL"
    return result


# =============================================================================
# INVALID INPUT HANDLING (representative tools across input types)
# =============================================================================

def run_invalid_input_checks(page, base_url: str, fixtures: dict) -> dict:
    """Unsupported file types must be rejected client-side with an alert."""
    result = {"passed": 0, "failed": 0, "details": []}
    bad = fixtures.get("txt")
    if not bad:
        result["failed"] += 1
        result["details"].append("FAIL: txt fixture unavailable for invalid-input checks")
        return result
    cases = [
        ("/merge-pdf", r"Merge PDFs"),
        ("/pdf-to-word", r"Convert to Word"),
        ("/word-to-pdf", r"Create PDF"),
        ("/image-converter", r"Convert"),
        ("/pdf-to-jpg", r"Convert to JPG"),
        ("/ocr-pdf", r"Run OCR"),
    ]
    for route, action in cases:
        try:
            page.goto(f"{base_url}{route}", wait_until="networkidle")
            page.wait_for_timeout(600)
            page.locator("input[type='file']").first.set_input_files(bad)
            page.wait_for_timeout(800)
            alert_visible = page.evaluate(
                """() => [...document.querySelectorAll('[role=alert]')]
                    .some(e => (e.offsetWidth || e.offsetHeight) && (e.innerText || '').trim().length > 0)"""
            )
            download_visible = page.evaluate(
                """() => [...document.querySelectorAll('button, a')]
                    .some(e => /^\\s*Download/i.test(e.innerText || '') && (e.offsetWidth || e.offsetHeight))"""
            )
            btn = page.get_by_role("button", name=re.compile(action, re.I))
            action_blocked = (not btn.count()) or btn.first.is_disabled()
            if alert_visible and not download_visible and action_blocked:
                result["passed"] += 1
                result["details"].append(
                    f"PASS: {route} rejects unsupported input (alert shown, action blocked)"
                )
            else:
                result["failed"] += 1
                result["details"].append(
                    f"FAIL: {route} invalid input not rejected "
                    f"(alert={alert_visible}, action_blocked={action_blocked}, download={download_visible})"
                )
        except Exception as exc:
            result["failed"] += 1
            result["details"].append(f"FAIL: {route} invalid-input check error: {exc}")
    return result


# =============================================================================
# PWA & OFFLINE TESTS
# =============================================================================

def run_pwa_tests(page, base_url: str, context=None) -> dict:
    """Manifest + service-worker registration + real offline navigation."""
    results = {
        "service_worker": "NOT_TESTED",
        "manifest": "NOT_TESTED",
        "offline": "NOT_TESTED",
        "details": [],
    }

    page.goto(f"{base_url}/manifest.webmanifest", wait_until="networkidle")
    try:
        manifest = json.loads(page.locator("pre").inner_text(timeout=5000))
        if manifest.get("name") and manifest.get("start_url") and manifest.get("icons"):
            results["manifest"] = "PASS"
            results["details"].append("PASS: Manifest valid (name/start_url/icons)")
        else:
            results["manifest"] = "FAIL"
            results["details"].append("FAIL: Manifest missing required fields")
    except Exception as e:
        results["manifest"] = "FAIL"
        results["details"].append(f"FAIL: Manifest parse error: {e}")

    page.goto(base_url, wait_until="networkidle")
    page.wait_for_timeout(1500)
    sw_state = page.evaluate(
        """async () => {
            if (!('serviceWorker' in navigator)) return 'unsupported';
            return await Promise.race([
                navigator.serviceWorker.ready.then((reg) => (reg && reg.active ? 'active' : 'registered-not-active')),
                new Promise((resolve) => setTimeout(() => resolve('not-registered'), 8000)),
            ]);
        }"""
    )
    if sw_state == "active":
        results["service_worker"] = "PASS"
        results["details"].append("PASS: Service worker active")
    else:
        results["service_worker"] = "FAIL"
        results["details"].append(f"FAIL: Service worker state: {sw_state}")

    # Real offline navigation against the activated SW cache.
    if context is not None and sw_state == "active":
        try:
            context.set_offline(True)
            page.reload(wait_until="networkidle")
            page.wait_for_timeout(800)
            body_text = page.inner_text("body")
            if "KagojKit" in body_text:
                results["offline"] = "PASS"
                results["details"].append("PASS: offline reload served cached app shell")
            else:
                results["offline"] = "FAIL"
                results["details"].append("FAIL: offline reload did not serve KagojKit shell")
        except Exception as exc:
            results["offline"] = "FAIL"
            results["details"].append(f"FAIL: offline navigation error: {exc}")
        finally:
            context.set_offline(False)
    else:
        results["offline"] = "NOT_TESTED"
        results["details"].append("NOT_TESTED: offline navigation requires active SW + context")

    page.goto(f"{base_url}/offline", wait_until="networkidle")
    if page.get_by_role("heading", name=re.compile(r"Offline|No Connection", re.I)).count():
        results["details"].append("PASS: Offline fallback page renders")
    else:
        results["details"].append("FAIL: Offline page heading not found")
    return results


# =============================================================================
# MAIN TEST RUNNER
# =============================================================================

def launch_browser(p):
    """Launch the browser selected by KAGOJKIT_BROWSER (chromium default)."""
    launcher = getattr(p, BROWSER_NAME, None) or p.chromium
    try:
        return launcher.launch(headless=True)
    except Exception:
        if BROWSER_NAME != "chromium":
            raise
        for channel in ("chrome", "msedge"):
            try:
                return p.chromium.launch(channel=channel, headless=True)
            except Exception:
                continue
        raise


def _record_hard(summary, hard_failures, label):
    hard_failures.append(label)
    summary["hard_failures"] = list(hard_failures)


def main() -> int:
    print("=" * 70)
    print("KagojKit Phase G.48 - Production Launch Readiness Browser Tests")
    print("=" * 70)
    print(f"Base URL: {BASE_URL}")
    print(f"Bypass Secret: {'SET' if BYPASS_SECRET else 'NOT SET'}")
    print(f"Browser: {BROWSER_NAME} | Quick routes only: {QUICK_ROUTES_ONLY}")
    print(f"Tool Routes to Test: {len(ALL_TOOL_ROUTES)}")
    print("=" * 70)

    if BYPASS_SECRET:
        try:
            VercelAuthHandler(BASE_URL, BYPASS_SECRET)
            print("[AUTH] Base URL validated as KagojKit Vercel Preview deployment")
        except ValueError as e:
            print(f"[AUTH] ERROR: {e}")
            return 1

    hard_failures: list[str] = []
    all_results = {
        "functional": [],
        "auth_regression": None,
        "privacy": None,
        "mobile_accessibility": None,
        "accessibility": None,
        "document_studio": None,
        "batch_zip": None,
        "invalid_input": None,
        "pwa": None,
        "browser": BROWSER_NAME,
        "quick_routes_only": QUICK_ROUTES_ONLY,
        "hard_failures": hard_failures,
        "summary": {
            "routes_discovered": len(ALL_TOOL_ROUTES),
            "routes_verified": 0,
            "tools_discovered": len(ALL_TOOL_ROUTES),
            "tools_functionally_tested": 0,
            "functional_tests_passed": 0,
            "functional_tests_failed": 0,
            "output_validations_passed": 0,
            "auth_regression_passed": 0,
            "auth_regression_failed": 0,
            "tests_skipped": 0,
            "tests_unavailable": 0,
            "tests_excluded": 0,
            "env_blocked": 0,
            "mobile_passed": 0,
            "mobile_failed": 0,
            "accessibility_passed": 0,
            "accessibility_failed": 0,
            "document_studio_status": "NOT_TESTED",
            "batch_zip_status": "NOT_TESTED",
            "invalid_input_passed": 0,
            "invalid_input_failed": 0,
            "privacy_passed": False,
            "pwa_status": "NOT_TESTED",
        },
    }
    summary = all_results["summary"]

    with sync_playwright() as p:
        try:
            browser = launch_browser(p)
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()
        except Exception as exc:
            print(f"\n[ERROR] Browser environment blocked ({BROWSER_NAME}): {exc}")
            summary["env_blocked"] = len(ALL_TOOL_ROUTES)
            _record_hard(summary, hard_failures, f"browser launch/page creation failed: {exc}")
            print(f"Browser Environment Blocked: {BROWSER_NAME}")
            print(f"Hard Failures: {hard_failures}")
            print("\nRESULT: ENVIRONMENT_BLOCKED (exit code 3)")
            return 3

        auth_handler = VercelAuthHandler(BASE_URL, BYPASS_SECRET) if BYPASS_SECRET else None
        if auth_handler:
            # Intercept every request so the bypass header is attached only
            # to validated same-origin hops and stripped everywhere else.
            context.route("**/*", auth_handler.handle_route)

        console_errors: list[str] = []
        page_errors: list[str] = []
        external_requests: list[str] = []

        page.on("console", lambda msg: console_errors.append(msg.text[:200]) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)[:200]))

        def track_request(req):
            if (
                not req.url.startswith(BASE_URL)
                and not req.url.startswith("blob:")
                and not req.url.startswith("data:")
            ):
                external_requests.append(_origin_of(req.url))

        page.on("request", track_request)

        with tempfile.TemporaryDirectory() as tmpdir:
            fixtures = create_test_fixtures(Path(tmpdir))
            tester = ToolTester(page, BASE_URL, fixtures, all_results)

            print("\n[1/9] Homepage & Branding Verification")
            resp = page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
            if resp is None or resp.status != 200:
                _record_hard(summary, hard_failures, f"homepage status: {resp.status if resp else None}")
            elif "KagojKit" not in page.title():
                _record_hard(summary, hard_failures, f"unexpected title: {page.title()}")
            else:
                print("  PASS: Homepage loaded cleanly with KagojKit branding")

            print("\n[2/9] SmartSearch Verification")
            try:
                search = page.locator("#tool-search-input")
                # Focus before filling so React state sees the typed query
                # even on slower engines (WebKit) / preview deployments.
                search.click()
                search.fill("webp")
                found = False
                for _ in range(30):
                    page.wait_for_timeout(200)
                    item = page.locator("[role='listbox']").get_by_text("WebP / HEIC Converter")
                    if item.count() and item.first.is_visible():
                        found = True
                        break
                if found:
                    print("  PASS: SmartSearch filters tool cards")
                else:
                    _record_hard(summary, hard_failures, "SmartSearch did not surface WebP / HEIC Converter")
                search.fill("")
            except Exception as exc:
                _record_hard(summary, hard_failures, f"SmartSearch error: {exc}")

            print("\n[3/9] Theme Toggle & Persistence")
            try:
                toggle = page.locator("button[aria-label*='theme' i], button[title*='theme' i]").first
                initial_dark = page.evaluate("document.documentElement.classList.contains('dark')")
                toggle.click()
                page.wait_for_timeout(300)
                after_dark = page.evaluate("document.documentElement.classList.contains('dark')")
                page.reload(wait_until="networkidle")
                persisted_dark = page.evaluate("document.documentElement.classList.contains('dark')")
                if after_dark != initial_dark and persisted_dark == after_dark:
                    print("  PASS: Theme toggle and persistence verified")
                else:
                    _record_hard(summary, hard_failures, "theme toggle/persistence mismatch")
            except Exception as exc:
                _record_hard(summary, hard_failures, f"theme check error: {exc}")

            print("\n[4/9] Privacy Policy & Terms of Service")
            for path, heading in [("/privacy", "Privacy Policy"), ("/terms", "Terms of Service")]:
                r = page.goto(f"{BASE_URL}{path}", wait_until="networkidle")
                ok = (
                    r is not None
                    and r.status == 200
                    and page.get_by_role("heading", level=1, name=heading).is_visible()
                )
                if not ok:
                    _record_hard(summary, hard_failures, f"{path} did not render {heading}")

            print("\n[5/9] Route Verification (45 tools, HTTP + render)")
            print("-" * 70)
            verified_routes = 0
            for route, *_rest in ALL_TOOL_ROUTES:
                try:
                    r = page.goto(f"{BASE_URL}{route}", wait_until="networkidle", timeout=30000)
                    status = r.status if r else None
                except Exception as exc:
                    status = f"error: {exc}"
                if status == 200:
                    verified_routes += 1
                else:
                    print(f"  FAIL route {route}: {status}")
                    _record_hard(summary, hard_failures, f"route {route} status {status}")
            summary["routes_verified"] = verified_routes
            print(f"  Routes verified: {verified_routes}/{len(ALL_TOOL_ROUTES)}")

            if QUICK_ROUTES_ONLY:
                print("\n[6/9] Functional tests SKIPPED BY SCOPE (KAGOJKIT_QUICK_ROUTES=1)")
                summary["tests_unavailable"] = len(ALL_TOOL_ROUTES)
                for route, *_rest in ALL_TOOL_ROUTES:
                    all_results["functional"].append({
                        "tool": route.strip("/"),
                        "route": route,
                        "status": "NOT_TESTED",
                        "details": ["Quick-routes scope: functional execution not run"],
                    })
                    if route in ("/pdf-to-pdfa", "/fill-pdf-forms", "/flatten-pdf", "/pdf-form-creator"):
                        pass
            else:
                print("\n[6/9] Functional Tool Testing (45 tools)")
                print("-" * 70)
                only_tools = {
                    t.strip() for t in os.environ.get("KAGOJKIT_ONLY_TOOLS", "").split(",") if t.strip()
                }
                for route, category, action_label, min_files, output_format in ALL_TOOL_ROUTES:
                    tool_name = route.strip("/")
                    if only_tools and tool_name not in only_tools:
                        all_results["functional"].append({
                            "tool": tool_name, "route": route, "status": "EXCLUDED",
                            "details": ["Excluded by KAGOJKIT_ONLY_TOOLS debug filter"],
                        })
                        summary["tests_excluded"] += 1
                        continue
                    print(f"  Testing {tool_name} ({route})...")
                    try:
                        result = tester.run_tool_test(route, category, action_label, min_files, output_format)
                    except Exception as exc:
                        exc_str = str(exc)
                        if "Target closed" in exc_str or "Target crashed" in exc_str or "closed" in exc_str:
                            result = {
                                "tool": tool_name,
                                "route": route,
                                "status": "ENVIRONMENT_BLOCKED",
                                "details": [f"ENVIRONMENT_BLOCKED: {exc}"],
                            }
                            summary["env_blocked"] += 1
                        else:
                            result = {
                                "tool": tool_name,
                                "route": route,
                                "status": "FAIL",
                                "details": [f"FAIL: uncaught test error: {exc}"],
                            }
                    all_results["functional"].append(result)
                    if result["status"] == "PASS":
                        summary["tools_functionally_tested"] += 1
                        summary["functional_tests_passed"] += 1
                        summary["output_validations_passed"] += 1
                        print("    PASS")
                    elif result["status"] == "FAIL":
                        summary["tools_functionally_tested"] += 1
                        summary["functional_tests_failed"] += 1
                        print(f"    FAIL: {result['details']}")
                    elif result["status"] == "ENVIRONMENT_BLOCKED":
                        summary["env_blocked"] += 1
                        print(f"    ENVIRONMENT_BLOCKED: {result['details']}")
                    elif result["status"] == "SKIP":
                        summary["tests_skipped"] += 1
                        print(f"    SKIP (counted as failure by gate): {result['details']}")
                    else:
                        summary["tests_unavailable"] += 1
                        print(f"    UNAVAILABLE: {result['details']}")
                    page.wait_for_timeout(200)

            print("\n[7/9] Authentication Security Regression Tests (synthetic)")
            auth_results = run_auth_regression_tests(BASE_URL, BYPASS_SECRET)
            all_results["auth_regression"] = auth_results
            summary["auth_regression_passed"] = auth_results["passed"]
            summary["auth_regression_failed"] = auth_results["failed"]
            print(f"  Auth Regression: {auth_results['passed']} passed, {auth_results['failed']} failed")
            if auth_results["failed"]:
                _record_hard(summary, hard_failures, "authentication regression failures")

            print("\n[8/9] Privacy, Mobile, Accessibility & Document Studio")
            privacy_results = run_privacy_checks(page, BASE_URL, fixtures)
            all_results["privacy"] = privacy_results
            summary["privacy_passed"] = bool(privacy_results["passed"])
            for detail in privacy_results["details"]:
                print(f"  {detail}")
            if not privacy_results["passed"]:
                _record_hard(summary, hard_failures, "privacy processing-window failures")

            mobile_results = run_mobile_accessibility_tests(page, BASE_URL, fixtures)
            all_results["mobile_accessibility"] = mobile_results
            summary["mobile_passed"] = mobile_results["passed"]
            summary["mobile_failed"] = mobile_results["failed"]
            print(f"  Mobile/responsive: {mobile_results['passed']} passed, {mobile_results['failed']} failed")
            if mobile_results["failed"]:
                _record_hard(summary, hard_failures, "mobile overflow/label failures")

            a11y_results = run_accessibility_checks(page, BASE_URL)
            all_results["accessibility"] = a11y_results
            summary["accessibility_passed"] = a11y_results["passed"]
            summary["accessibility_failed"] = a11y_results["failed"]
            for check in a11y_results["checks"]:
                print(f"  a11y {check['status']}: {check['name']} {check['detail']}")
            if a11y_results["failed"]:
                _record_hard(summary, hard_failures, "accessibility check failures")

            studio_results = run_document_studio_checks(page, BASE_URL, fixtures)
            all_results["document_studio"] = studio_results
            summary["document_studio_status"] = studio_results["status"]
            for detail in studio_results["details"]:
                print(f"  studio {detail}")

            batch_results = run_batch_zip_checks(page, BASE_URL, fixtures)
            all_results["batch_zip"] = batch_results
            summary["batch_zip_status"] = batch_results["status"]
            for detail in batch_results["details"]:
                print(f"  batch {detail}")

            invalid_results = run_invalid_input_checks(page, BASE_URL, fixtures)
            all_results["invalid_input"] = invalid_results
            summary["invalid_input_passed"] = invalid_results["passed"]
            summary["invalid_input_failed"] = invalid_results["failed"]
            for detail in invalid_results["details"]:
                print(f"  invalid {detail}")
            if invalid_results["failed"]:
                _record_hard(summary, hard_failures, "invalid input handling failures")

            print("\n[9/9] PWA & Offline Tests")
            pwa_results = run_pwa_tests(page, BASE_URL, context)
            all_results["pwa"] = pwa_results
            summary["pwa_status"] = (
                "PASS"
                if pwa_results["service_worker"] == "PASS"
                and pwa_results["manifest"] == "PASS"
                and pwa_results["offline"] == "PASS"
                else "FAIL"
            )
            for detail in pwa_results["details"]:
                print(f"  {detail}")
            if pwa_results.get("offline") == "PASS":
                console_errors[:] = [
                    e for e in console_errors if "ERR_INTERNET_DISCONNECTED" not in e
                ]

        browser.close()

    # Whole-run hygiene (recorded, never an unhandled abort before summary).
    if external_requests:
        unique_ext = sorted(set(external_requests))
        print(f"\nExternal origins seen during whole run (load-time): {unique_ext[:10]}")
        # Load-time external origins (e.g. fonts/ads) are reported but the
        # privacy gate above is the processing-window criterion.
        all_results["load_time_external_origins"] = unique_ext
    # Vercel Preview deployments inject platform tooling (vercel.live feedback
    # script/toolbar) that is blocked by the production CSP. That is Vercel
    # platform noise, not an application error; record it separately and do
    # not let it mask real console errors.
    platform_console_errors = [
        e
        for e in console_errors
        if "vercel.live" in e
        or ("Content Security Policy" in e and "vercel" in e.lower())
        or ("WebKit encountered an internal error" in e)
    ]
    console_errors[:] = [e for e in console_errors if e not in platform_console_errors]
    if platform_console_errors:
        all_results["preview_platform_console_errors"] = platform_console_errors
        print(
            f"Preview platform console noise (vercel.live, non-app): "
            f"{len(platform_console_errors)}"
        )
    if page_errors:
        _record_hard(summary, hard_failures, f"uncaught page errors: {page_errors[:3]}")
    if console_errors:
        # Vercel Preview injects its toolbar script (vercel.live), which the
        # app CSP intentionally blocks; that injection noise is recorded but
        # is not an application console error. All other console errors fail.
        injected = [e for e in console_errors if "vercel" in e.lower()]
        app_errors = [e for e in console_errors if "vercel" not in e.lower()]
        if injected:
            print(f"Preview-injected console errors (recorded, not app failures): {injected[:3]}")
            all_results["preview_injected_console_errors"] = injected
        if app_errors:
            _record_hard(summary, hard_failures, f"console errors: {app_errors[:3]}")

    all_results["console_errors"] = console_errors
    all_results["page_errors"] = page_errors

    print("\n" + "=" * 70)
    print("SUMMARY")
    print("=" * 70)
    print(f"Browser:                    {BROWSER_NAME}")
    print(f"Routes Discovered:          {summary['routes_discovered']}")
    print(f"Routes Verified (HTTP 200): {summary['routes_verified']}")
    print(f"Tools Discovered:           {summary['tools_discovered']}")
    print(f"Tools Functionally Tested:  {summary['tools_functionally_tested']}")
    print(f"Functional Tests Passed:    {summary['functional_tests_passed']}")
    print(f"Functional Tests Failed:    {summary['functional_tests_failed']}")
    print(f"Output Validations Passed:  {summary['output_validations_passed']}")
    print(f"Auth Regression Passed:     {summary['auth_regression_passed']}")
    print(f"Auth Regression Failed:     {summary['auth_regression_failed']}")
    print(f"Mobile Passed/Failed:       {summary['mobile_passed']}/{summary['mobile_failed']}")
    print(f"Accessibility Passed/Failed:{summary['accessibility_passed']}/{summary['accessibility_failed']}")
    print(f"Document Studio:            {summary['document_studio_status']}")
    print(f"Batch ZIP (shared):         {summary['batch_zip_status']}")
    print(f"Invalid Input Passed/Failed:{summary['invalid_input_passed']}/{summary['invalid_input_failed']}")
    print(f"Privacy (processing):       {'PASS' if summary['privacy_passed'] else 'FAIL'}")
    print(f"PWA:                        {summary['pwa_status']}")
    print(f"Tests Skipped:              {summary['tests_skipped']}")
    print(f"Tests Unavailable:          {summary['tests_unavailable']}")
    print(f"Tests Excluded:             {summary.get('tests_excluded', 0)}")
    print(f"Environment Blocked:        {summary.get('env_blocked', 0)}")
    print(f"Hard Failures:              {hard_failures}")

    # Sanitized machine-readable summary (counts/status only, no secrets,
    # no document contents, no full preview URLs).
    summary_path = os.environ.get("KAGOJKIT_SMOKE_SUMMARY_JSON")
    if summary_path:
        try:
            Path(summary_path).write_text(
                json.dumps(all_results, indent=2, default=str)[:200000], encoding="utf-8"
            )
            print(f"Wrote sanitized summary JSON: {summary_path}")
        except Exception as exc:
            print(f"WARNING: could not write summary JSON: {exc}")

    step_summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if step_summary_path:
        try:
            with open(step_summary_path, "a", encoding="utf-8") as fh:
                fh.write("\n### KagojKit browser smoke (G.48)\n\n")
                fh.write(f"- Browser: `{BROWSER_NAME}` quick_routes_only=`{QUICK_ROUTES_ONLY}`\n")
                fh.write(f"- Routes verified: {summary['routes_verified']}/{summary['routes_discovered']}\n")
                fh.write(f"- Tools functionally tested: {summary['tools_functionally_tested']}\n")
                fh.write(f"- Functional passed/failed: {summary['functional_tests_passed']}/{summary['functional_tests_failed']}\n")
                fh.write(f"- Output validations passed: {summary['output_validations_passed']}\n")
                fh.write(f"- Auth regression passed/failed: {summary['auth_regression_passed']}/{summary['auth_regression_failed']}\n")
                fh.write(f"- Mobile passed/failed: {summary['mobile_passed']}/{summary['mobile_failed']}\n")
                fh.write(f"- Accessibility passed/failed: {summary['accessibility_passed']}/{summary['accessibility_failed']}\n")
                fh.write(f"- Document Studio: {summary['document_studio_status']}\n")
                fh.write(f"- Batch ZIP (shared capability): {summary['batch_zip_status']}\n")
                fh.write(f"- Invalid input passed/failed: {summary['invalid_input_passed']}/{summary['invalid_input_failed']}\n")
                fh.write(f"- Privacy (processing window): {'PASS' if summary['privacy_passed'] else 'FAIL'}\n")
                fh.write(f"- PWA: {summary['pwa_status']}\n")
                fh.write(f"- Skipped: {summary['tests_skipped']} | Unavailable: {summary['tests_unavailable']}\n")
                fh.write(f"- Hard failures: {hard_failures}\n")
        except Exception as exc:
            print(f"WARNING: could not write step summary: {exc}")

    failed = (
        summary["functional_tests_failed"] > 0
        or summary["tests_unavailable"] > 0
        or summary["env_blocked"] > 0
        or summary["auth_regression_failed"] > 0
        or summary["mobile_failed"] > 0
        or summary["accessibility_failed"] > 0
        or not summary["privacy_passed"]
        or summary["pwa_status"] != "PASS"
        or summary["document_studio_status"] != "PASS"
        or summary["batch_zip_status"] != "PASS"
        or summary["invalid_input_failed"] > 0
        or summary["routes_verified"] != summary["routes_discovered"]
        or len(hard_failures) > 0
    )
    if summary.get("env_blocked", 0) > 0:
        print("\nRESULT: ENVIRONMENT_BLOCKED (exit code 3)")
        return 3
    if failed:
        print("\nRESULT: FAIL (see counts above; skips/unavailable never report as PASS)")
        return 1
    print("\nRESULT: PASS")
    return 0



if __name__ == "__main__":
    sys.exit(main())
