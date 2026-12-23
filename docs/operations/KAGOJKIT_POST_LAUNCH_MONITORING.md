# KagojKit Post-Launch Monitoring Guide

**Production:** https://kagojkit.in  
**Repository:** `rebrand/kagojkit`  
**Created:** December 22, 2026  
**Purpose:** Operational monitoring checklist for stable production operation

---

## Overview

KagojKit is a client-side PDF processing tool with:
- Zero server-side processing of uploaded documents
- Zero document content telemetry
- HTTPS-only, CSP-protected operation
- PWA-enabled for offline shell access

Monitoring focuses on **infrastructure health** and **user experience**, not document processing (which is entirely client-side).

---

## First 24 Hours

### ✅ Production Availability
- [ ] Vercel project dashboard: deployment status = "Built" or "Ready"
- [ ] No runtime errors in Vercel function logs (if serverless functions are used)
- [ ] Response time < 1000ms for homepage
- [ ] All 39 tool routes return HTTP 200
- [ ] Document Studio returns HTTP 200

### ✅ Processing Smoke Tests (Synthetic)
- [ ] Merge two sample PDFs → valid output
- [ ] Compress PDF to 100KB → valid output
- [ ] JPG to PDF conversion → valid output
- [ ] OCR on sample PDF → searchable PDF output

### ✅ Security Headers Verification
```bash
# Run these checks against https://kagojkit.in
curl -sI https://kagojkit.in/ | grep -E "Strict-Transport-Security|Content-Security-Policy|X-Frame-Options|Referrer-Policy"
```
- [ ] HSTS: `max-age=31536000; includeSubDomains` present
- [ ] CSP: present and includes `frame-ancestors 'self' blob:`
- [ ] X-Frame-Options: `DENY`
- [ ] Referrer-Policy: `strict-origin-when-cross-origin`

### ✅ Indexing Eligibility
- [ ] `robots.txt` contains `Allow: /`
- [ ] `robots.txt` contains `Sitemap: https://kagojkit.in/sitemap.xml`
- [ ] Homepage has `<meta name="robots" content="index, follow">` (or no noindex)
- [ ] No accidental `noindex` on production routes

### ✅ PWA/Offline Behavior
- [ ] Manifest loads at `/manifest.json` (HTTP 200)
- [ ] Service worker `/sw.js` loads
- [ ] Offline page `/offline` accessible
- [ ] First visit registers service worker, subsequent visits use cached shell

---

## First 7 Days

### 🔍 Search Console Setup (Owner Action Required)
If not already configured:
1. Go to [Google Search Console](https://search.google.com/)
2. Add property: `https://kagojkit.in`
3. Verify via DNS TXT record or file upload in Vercel project
4. Submit sitemap: `https://kagojkit.in/sitemap.xml`
5. Enable indexing if not auto-enabled

### 🔍 Sitemap Submission
- [ ] Verify sitemap URL: `https://kagojkit.in/sitemap.xml`
- [ ] Check sitemap contains exactly 48 URLs (39 tools + ~9 static)
- [ ] Submit to Bing Webmaster Tools

### 📊 Performance Monitoring
- [ ] Review Core Web Vitals:
  - **LCP:** < 2.5s (current: ~1.3s)
  - **CLS:** < 0.1 (current: 0.000)
  - **TBT:** < 300ms (current: ~560ms - monitor, not fail)
- [ ] Monitor JS bundle sizes after any new tool additions

### 🐛 Browser Compatibility Review
- [ ] Review Vercel console errors (browser error reporting)
- [ ] Check for errors on iOS Safari (WebKit-based)
- [ ] Check for errors on Android Chrome
- [ ] Document any browser-specific issues for future fixes

### 🔐 Dependency Security
```bash
# Run before any dependency update
npm audit
npm audit --omit=dev
```
- [ ] No critical vulnerabilities in production dependencies
- [ ] Document any vulnerabilities that cannot be patched (False positives, etc.)

### 😶 Document Processing Privacy
- [ ] Verify no document uploads reach any server during testing
- [ ] Check browser Network tab: all file processing stays in memory
- [ ] Confirm no filenames transmitted over network

---

## First 30 Days

### 📈 SEO Indexing Status
- [ ] Check Search Console for indexed pages count
- [ ] Verify rich results appear for relevant tool pages
- [ ] Check structured data validation
- [ ] Monitor any crawl errors from Google

### 🐛 Browser Error Monitoring
- [ ] Review Vercel dashboard JavaScript error rates
- [ ] Check error messages for patterns (browser-specific, device-specific)
- [ ] Create issue for any widespread console errors

### 🔍 Download Behavior Validation
- [ ] Test representative file types on various browsers:
  - PDF (single, multi-page)
  - JPG, PNG
  - DOCX, XLSX, PPTX
  - Batch ZIP output
- [ ] Verify downloaded files are valid and usable
- [ ] Check blob URL memory cleanup (client-side only)

### 🔄 PWA Cache Review
- [ ] After service worker update, verify offline still works
- [ ] Check cache isn't storing user documents (it shouldn't)
- [ ] Verify app shell loads instantly on repeat visits

### 📦 Backup & Rollback Procedure Review
- [ ] Verify Vercel Instant Rollback still accessible
- [ ] Document the rollback SHA and URL in secure location
- [ ] Verify owner has Vercel dashboard access credentials

### 📝 Monitoring Checklist Update
- [ ] Update this document based on observed data
- [ ] Mark items complete or add new risks
- [ ] Archive to `docs/audits/PHASE_G_50_POST_LAUNCH_MONITORING.md`

---

## Incident Response Severity Definitions

### Severity 1 (Critical - Immediate Action)
- Broken document processing (output is corrupted/invalid)
- Corrupted downloads (PDF won't open)
- Privacy leakage (documents sent to external servers)
- Credential exposure (API keys in client code)
- Widespread route failures (>50% of tools broken)
- Security regression (CSP bypass, XSS, etc.)
- Incorrect production domain assignment

**Response:**
1. Immediately halt any planned changes
2. Use Vercel dashboard → Instant Rollback to previous SHA
3. Notify owner via secure channel
4. Begin debugging on `rebrand/kagojkit` branch only
5. Do NOT modify PDFNova production

### Severity 2 (High - 24h Response)
- 5-50% tool routes failing
- Security header missing or incorrect
- PWA not functioning
- Major performance regression (LCP > 4s)
- Mobile layout broken on primary tools

**Response:**
1. Open issue on GitHub
2. Fix on `rebrand/kagojkit` branch
3. Run Preview CI with fix
4. Promote fixed Preview to production via dashboard

### Severity 3 (Medium - 72h Response)
- Single tool route failing
- Minor accessibility issue
- Minor SEO issue (missing meta description)
- Performance optimization opportunity

**Response:**
1. Create GitHub issue
2. Assess priority for next maintenance window
3. Implement if easy fix, defer if complex

---

## Troubleshooting Quick Reference

### Production shows 502/503/504
- **Likely cause:** Vercel hiccup
- **Action:** Wait 2-5 minutes, check Vercel status page

### Tools returning empty download
- **Likely cause:** WASM worker failed to load
- **Check:** `/tesseract/` and `/pdf.worker.min.mjs` network requests
- **Action:** Hard refresh, check browser console for CORS errors

### CSP violations in console
- **Note:** `unsafe-inline` is required for Next.js bootstrap
- **Verify:** No other unexpected violations
- **Action:** Document but don't panic; this is by design

### PDF/A conversion not producing valid PDF/A
- **Note:** Tool produces PDF/A-*compatible* output
- **Not certified** by veraPDF without explicit validation
- **Action:** Document limitation; no workaround available client-side

### Search Console shows indexing issues
- **Common cause:** Crawl delayed due to crawl budget
- **Action:** Wait 48-72 hours; check robots.txt syntax

---

## Monitoring Checklist Summary

| Duration | Check | Frequency |
|----------|-------|-----------|
| 24h | Deployment status | Hourly |
| 24h | Route availability | Hourly |
| 24h | Security headers | As deployed |
| 7d | Error reporting | Daily |
| 7d | Dependency audit | Daily |
| 30d | SEO indexing | Weekly |
| 30d | PWA cache | Weekly |
| 30d | Rollback verification | Monthly |

---

## Contact & Escalation

- **GitHub Issues:** https://github.com/alen078772-ux/pdfnova/issues
- **Vercel Dashboard:** KagojKit project settings
- **Project Owner:** Owner-only credentials for production promotion

**Never** use Vercel CLI `--prod` flag. **Never** modify `master` branch. **Never** expose credentials in this document.

---

*This guide is maintained in version control. Updates should be committed to `rebrand/kagojkit` with PR review.*