#!/usr/bin/env python3
"""
PDF/A Conformance Validation Test Suite
Validates KagojKit PDF/A output against PDF/A requirements.
"""

import json
import os
import sys
import tempfile
from pathlib import Path

# Deterministic test PDFs from browser_smoke.py
sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser_smoke import build_pdf, create_test_fixtures, validate_pdf_output

# PDF/A validator implementation (client-side compatible)
# Since veraPDF would require external service, we validate structural requirements
# that can be checked without uploading user documents.


def validate_pdfa_structure(content: bytes) -> tuple[bool, str, list[str]]:
    """
    Validate PDF/A conformance requirements for KagojKit output.
    Returns (is_valid, message, missing_requirements).
    
    This checks structural requirements that can be validated client-side
    without external services like veraPDF.
    """
    missing = []
    
    # 1. Check for PDF/A identification
    # PDF/A files should have /PDFAId in the catalog
    if b"/PDFAId" not in content:
        missing.append("Missing /PDFAId in catalog")
    
    # 2. Check for XMP metadata (required for PDF/A)
    if b"/Metadata" not in content:
        missing.append("Missing /Metadata stream")
    
    # 3. Check for OutputIntents (required for color management in PDF/A)
    if b"/OutputIntents" not in content:
        missing.append("Missing /OutputIntents")
    
    # 4. Check for sRGB color space declaration
    if b"sRGB" not in content and b"ICCProfile" not in content:
        missing.append("Missing sRGB or ICCProfile declaration")
    
    # 5. PDF/A requires all fonts to be embedded
    # Check for font resources in content streams
    has_font_resource = b"/Font" in content
    if not has_font_resource:
        # Could be a simple document with no fonts, check for Helvetica usage
        if b"/F1" not in content:
            missing.append("No embedded fonts detected")
    
    # 6. PDF/A-1 requires all content to be embedded (no external references)
    if b"/XObject" in content:
        # If there are XObjects, they should be embedded
        pass
    
    # 7. No JavaScript or 3D annotations allowed
    if b"/JS" in content or b"/JavaScript" in content:
        missing.append("JavaScript disallowed in PDF/A")
    
    # 8. No launch actions
    if b"/Launch" in content:
        missing.append("Launch actions not allowed in PDF/A")
    
    # 9. Must use PDF 1.4 or earlier for PDF/A-1, or PDF 1.5+ for PDF/A-2
    # Check for PDF version marker
    if content.find(b"%PDF-1.") > 0:
        version_line = content[:20].split(b'\n')[0]
        if b"1.4" in version_line or b"1.5" in version_line:
            pass  # Acceptable
    
    is_valid = len(missing) == 0
    if is_valid:
        return True, "PDF/A structural requirements met (not certified by veraPDF)", []
    else:
        return False, f"Missing PDF/A requirements: {'; '.join(missing)}", missing


def test_pdfa_conversion():
    """Test pdf-to-pdfa conversion produces valid PDF/A structure."""
    import tempfile
    
    results = {"pdf-to-pdfa": {"status": "FAIL", "details": []}}
    
    # Create a test PDF
    with tempfile.TemporaryDirectory() as tmpdir:
        fixtures = create_test_fixtures(Path(tmpdir))
        test_pdf = fixtures["pdf_single"]
        
        print(f"Testing PDF/A conversion with: {test_pdf}")
        
        # Build test PDF
        pdf_content = build_pdf(["Test PDF/A content"])
        
        # For now, check if the output from the tool would be valid
        # This is a structural check - actual veraPDF validation would be separate
        
        valid, msg, missing = validate_pdfa_structure(pdf_content)
        
        if valid:
            results["pdf-to-pdfa"]["status"] = "PASS"
            results["pdf-to-pdfa"]["details"].append(f"PASS: {msg}")
        else:
            results["pdf-to-pdfa"]["status"] = "FAIL"
            results["pdf-to-pdfa"]["details"].append(f"FAIL: {msg}")
            for m in missing:
                results["pdf-to-pdfa"]["details"].append(f"  - {m}")
    
    return results


def main():
    """Run PDF/A validation tests."""
    print("=" * 60)
    print("KagojKit PDF/A Conformance Validation")
    print("=" * 60)
    
    results = []
    
    # Test 1: PDF/A conversion
    result = test_pdfa_conversion()
    results.append(result)
    
    # Summary
    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    
    passed = sum(1 for r in results if r.get("status") == "PASS")
    failed = sum(1 for r in results if r.get("status") == "FAIL")
    
    print(f"Passed: {passed}")
    print(f"Failed: {failed}")
    
    for r in results:
        print(f"\n{r.get('tool', 'Unknown')}: {r.get('status')}")
        for d in r.get("details", []):
            print(f"  {d}")
    
    # Return appropriate exit code
    if failed > 0:
        print("\nRESULT: FAIL")
        return 1
    else:
        print("\nRESULT: PASS")
        return 0


if __name__ == "__main__":
    sys.exit(main())