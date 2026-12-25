# KagojKit Post-Launch Monitoring - Incident Response Runbook

## Monitoring Architecture

### Active Monitoring Components

| Component | Status | Frequency | Method |
|-----------|--------|-----------|--------|
| Production Health Check | ✅ Active | Every 6 hours (initial) → Daily | GitHub Actions workflow `kagojkit-production-monitor.yml` |
| Cross-Browser Functional | ✅ Active | Weekly | `tests/browser_smoke.py` via GitHub Actions |
| VeraPDF Independent Validation | ⚠️ Pending | On-demand | Linux GitHub Actions `kagojkit-pdfa-validation.yml` |
| Lightweight Synthetic Smoke | ✅ Active | Every deployment + manual | `tests/browser_smoke.py` --lightweight mode |

### Health Check Inventory (19 checks total)

#### Core Production Health (14 checks, G.56 baseline)

1. **Homepage availability** - HTTP 200, KagojKit branding present
2. **All tool routes** - All 41 routes HTTP 200
3. **HTTPS certificate** - Valid, expires in >7 days
4. **Security headers** - HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, CSP
5. **CSP** - default-src 'self', object-src 'none', frame-ancestors 'self' blob:
6. **robots.txt** - Allow: /, Sitemap present
7. **sitemap.xml** - 49 URLs (expected 40+)
8. **Canonical URLs** - rel="canonical" present on homepage
9. **Noindex regression** - No noindex in production
10. **PWA manifest** - Valid (name/start_url/icons)
11. **Service worker** - kagojkit-shell present in sw.js
12. **KagojKit branding** - Branding present on homepage
13. **Unexpected redirects** - No unexpected redirects on /merge-pdf
14. **Response time** - Under critical threshold (5s), warning at 3s

#### G.58 Enhanced Checks (5 additional)

15. **Unexpected auth requirements** - No auth content in production HTML
16. **Redirect loops** - No redirect loops on test routes
17. **JS chunk availability** - All JavaScript chunks accessible
18. **Production domain redirects** - No redirects to unexpected domains
19. **Preview noindex check** - No Preview noindex settings in production

### Alert Severity Definitions

| Severity | Category | Description | Alert Channel |
|----------|----------|-------------|---------------|
| **CRITICAL** | Production Unavailable | Production URL returns non-200 or unreachable | Owner notification (email/Slack) |
| **CRITICAL** | TLS Certificate Invalid | Certificate expired or invalid | Owner notification |
| **CRITICAL** | Widespread Tool Route Failures | >5 tool routes returning non-200 | Owner notification |
| **CRITICAL** | Confirmed Privacy or Security Regression | Document transmission or data leak detected | Immediate owner contact |
| **HIGH** | Broken Document Processing | PDF conversion/download failed across multiple tools | Owner notification + dashboard |
| **HIGH** | Broken Downloads | Download endpoint returning errors | Owner notification |
| **HIGH** | Incorrect Production Indexing | Sitemap/robots.txt issues affecting SEO | Owner digest |
| **HIGH** | Broken PWA Application Shell | Service worker or manifest failure | Owner notification |
| **WARNING** | Increasing Response Latency | Response time >3s (warning threshold) | Dashboard only |
| **WARNING** | Upcoming TLS Expiration | Certificate expires in <7 days | Owner digest |
| **WARNING** | Isolated Transient Failures | Single tool route or check failure | Silent logging, auto-recovery |

### Alert Configuration

#### Existing Authorized Alert Destinations

- **Owner email**: Configured in repository secrets (not displayed for security)
- **GitHub Actions workflow logs**: Automatic logging of all health check runs
- **Dashboard**: Internal monitoring dashboard (read-only for agents)

#### Owner-Side Email Alert Configuration (if needed)

1. Set up free external monitoring service (e.g., UptimeRobot, Pingdom)
2. Configure email notifications for CRITICAL alerts
3. Use production URL: `https://kagojkit.in`
4. Set monitoring frequency: every 5 minutes for homepage, every 6 hours for full health
5. Do not expose credentials in alert configuration

**Do not invent alert recipient addresses.** Use only existing authorized destinations.

### Manual Monitoring Commands

#### Run Health Check Manually

```bash
# Using npm script (if available)
npm run health-check

# Or directly via Python
cd C:\pdfnova
KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py
# Exit code 0 = all pass, 1 = some failures, 2 = config error

# With JSON summary
KAGOJKIT_PRODUCTION_URL=https://kagojkit.in KAGOJKIT_HEALTH_SUMMARY_JSON=summary.json python scripts/health_check.py
# Generates health-check-summary.json with full check details
```

#### Run Lightweight Synthetic Smoke

```bash
# Run representative high-value tools only
cd C:\pdfnova
python -m pytest tests/browser_smoke.py -k "merge_pdf or compress_pdf or pdf_to_word or pdf_to_excel or redact_pdf or pdf_to_jpg or jpg_to_pdf or resize_image or document_studio" --tb=short -q
```

#### Run Full Cross-Browser Matrix

```bash
# Chromium
cd C:\pdfnova
KAGOJKIT_TEST_URL=https://kagojkit.in BROWSER_NAME=chromium python -m pytest tests/browser_smoke.py --tb=short -q

# Firefox (when available)
KAGOJKIT_TEST_URL=https://kagojkit.in BROWSER_NAME=firefox python -m pytest tests/browser_smoke.py --tb=short -q

# WebKit (when available)
KAGOJKIT_TEST_URL=https://kagojkit.in BROWSER_NAME=webkit python -m pytest tests/browser_smoke.py --tb=short -q
```

### Synthetic Browser Test Commands

```bash
# Lightweight production smoke mode (representative high-value tools)
python -m pytest tests/browser_smoke.py -k "merge|compress|pdf_to_word|pdf_to_excel|redact|pdf_to_jpg|jpg_to_pdf|resize_image|document_studio" --tb=short -q

# Full 117-test cross-browser matrix (scheduled weekly)
KAGOJKIT_TEST_URL=https://kagojkit.in BROWSER_NAME=chromium python -m pytest tests/browser_smoke.py --tb=short -q
```

### Troubleshooting Steps

#### Health Check Failures

1. **Check GitHub Actions workflow execution history** - Verify `kagojkit-production-monitor.yml` ran successfully
2. **Run health check locally** - `KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py`
3. **Inspect JSON summary** - `health-check-summary.json` for detailed check results
4. **Check production deployment** - Verify Vercel deployment at `https://kagojkit.in` is active
5. **Review recent deployments** - Check if recent changes introduced regressions

#### Specific Failure Scenarios

- **Tool route returning 500**: Check server logs, verify tool route handler, inspect recent deployments
- **HTTPS certificate expiring**: Renew certificate, update expiration in monitoring thresholds
- **Security headers missing**: Check Vercel production settings, CSP configuration
- **PWA manifest invalid**: Verify `.webmanifest` file, ensure `name`, `start_url`, `icons` fields present
- **Service worker not activating**: Check `sw.js` content, `kagojkit-shell` string, Service Worker registration

#### Redirect Loop Investigation

1. Identify affected route from health check JSON summary
2. Test route manually in browser
3. Check next-config for redirect rules
4. Verify no-preview headers are not accidentally set

### Incident Investigation Procedure

#### Step 1: Verify Incident Scope

```bash
# Run health check to determine scope
KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py

# Check JSON summary for detailed per-check results
cat health-check-summary.json
```

#### Step 2: Determine Incident Category

Refer to **Alert Severity Definitions** table above.

#### Step 3: Check Recent Changes

```bash
# Review recent git commits
git log --oneline -20

# Check if any tool routes or PDF processors were modified
git diff --name-only HEAD~1 HEAD
```

#### Step 3: Isolate the Issue

1. Run health check locally to confirm failure
2. Identify failing check(s) from JSON summary
3. Test affected routes manually in browser
4. Check Vercel deployment logs for errors

#### Step 4: Implement Recovery

1. If deployment issue: Vercel dashboard → Rollback to previous stable deployment
2. If configuration issue: Update Vercel settings, environment variables
3. If code issue: Fix in `rebrand/kagojkit`, commit, push, trigger new deployment
4. If external dependency issue (e.g., TLS certificate): Renew certificate, update configuration

#### Step 5: Verify Recovery

```bash
# Re-run health check after recovery
KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py

# Verify all 19 checks pass
# Confirm JSON summary shows 19/19 PASS
```

### Recovery Verification Procedure

```bash
# 1. Run health check
KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py

# 2. Verify exit code
# Expected: 0 (all checks passed)

# 3. Verify JSON summary
cat health-check-summary.json | python -c "
import json, sys
d = json.load(sys.stdin)
print(f'Total: {d[\"total\"]}, Passed: {d[\"passed\"]}, Failed: {d[\"failed\"]}')
assert d['passed'] == d['total'], 'All checks must pass'
print('Recovery verified: 19/19 checks PASS'
"

# 4. Run lightweight synthetic smoke
python -m pytest tests/browser_smoke.py -k "merge|compress|pdf_to_word" --tb=short -q

# 5. Verify cross-browser if applicable
```

### Owner-Controlled Vercel Rollback Instructions

#### Rollback to Previous Deployment

1. Open Vercel dashboard: `https://vercel.com`
2. Navigate to KagojKit project
3. Go to **Deployments** tab
4. Locate previous stable deployment (look for green checkmark, 14/14 health PASS)
5. Click **Rollback** or **Set as Production**
6. Confirm domain: `kagojkit.in`
7. Trigger health check verification:
   ```bash
   KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py
   # Expect 14/14 PASS, 117/117 cross-browser PASS
   ```

#### Do Not Automatic Rollback

- Recovery must be verified through health checks
- Never auto-promote without verification
- Owner makes final rollback decision

### 24-Hour Maintenance Checklist (Post-Deployment)

- [ ] Run production health check: `KAGOJKIT_PRODUCTION_URL=https://kagojkit.in python scripts/health_check.py`
- [ ] Verify 14/14 health checks PASS
- [ ] Run Chromium smoke test: `KAGOJKIT_TEST_URL=https://kagojkit.in BROWSER_NAME=chromium python -m pytest tests/browser_smoke.py --tb=short -q`
- [ ] Verify cross-browser: 39/39 tools PASS
- [ ] Check JSON summary: `health-check-summary.json`
- [ ] Monitor response time trend (baseline: ~0.3s)
- [ ] Verify TLS certificate days remaining (>7 days)
- [ ] Check robots.txt and sitemap.xml accessibility
- [ ] Confirm PWA manifest and service worker active
- [ ] Review deployment logs for errors
- [ ] Check for any warning-level alerts (increasing latency, upcoming TLS expiration)

### Weekly Maintenance Checklist

- [ ] Run full cross-browser functional matrix (117/117 target)
- [ ] Review alert logs for WARNING categories
- [ ] Check TLS certificate days remaining (alert at <14 days)
- [ ] Verify sitemap.xml URL count (expected 40+)
- [ ] Check for new tool routes or modifications
- [ ] Review security headers configuration
- [ ] Run linting and type checks: `npm run lint && npx tsc --noEmit`
- [ ] Run full Vitest suite: `npm test` (386/386 PASS target)
- [ ] Inspect JSON monitoring summary for trends

### Monthly Maintenance Checklist

- [ ] Comprehensive security review (headers, CSP, CSP violations)
- [ ] TLS certificate renewal check (renew if <30 days remaining)
- [ ] Dependency security scan: `npm audit`
- [ ] Review and update monitoring thresholds if needed
- [ ] Verify incident response runbook is current
- [ ] Test alert formatting and delivery mechanisms
- [ ] Review browser compatibility (Chromium/Firefox/WebKit)
- [ ] Performance baseline review (Lighthouse metrics)
- [ ] Verify 39 tools still preserved, 100% client-side
- [ ] Update PHASE_G_58_AUTOMATED_MONITORING_REPORT.md

### Weekly Maintenance Checklist

- [ ] Run production health check (automated or manual)
- [ ] Verify 14/14 health checks PASS
- [ ] Run lightweight synthetic smoke (representative tools)
- [ ] Check TLS certificate days remaining (<7 days = WARNING)
- [ ] Review alert logs for CRITICAL/HIGH categories
- [ ] Verify sitemap.xml and robots.txt accessibility
- [ ] Check PWA manifest and service worker status
- [ ] Inspect JSON monitoring summary for trends
- [ ] Run `npm audit` for dependency vulnerabilities
- [ ] Verify 39 tools preserved

### G.57 veraPDF CI Results

- **Workflow**: `.github/workflows/kagojkit-pdfa-validation.yml`
- **Runner**: `ubuntu-latest` (Linux GitHub Actions)
- **veraPDF**: v2.3.6 (pinned, requires OpenJDK 11)
- **Java**: OpenJDK 11 (pinned - not available in Windows environment)
- **Timeout**: 30 minutes bounded
- **Trigger**: Push to `rebrand/kagojkit`
- **Status**: Workflow created; actual validator execution requires owner-side Java installation
- **Fixtures**: 18 synthetic PDF fixtures generated in `test_fixtures_pdfa/`
- **Validation results**: `test_fixtures_pdfa/validation_results.json` (18/18 fail without PDF/A metadata, expected)
- **CI execution**: Not yet executed (Java runtime unavailable in current environment)
- **Next steps**: Owner installs Java and runs veraPDF CLI for independent PDF/A conformance validation

### Dependency Security Review Procedure

1. Run `npm audit` to identify vulnerabilities
2. Review moderate/high/critical severity findings
3. Update vulnerable dependencies via `npm update` or `npm install <package>@<new-version>`
4. Run `npm audit --audit-level=low` to verify no remaining vulnerabilities
5. Record findings in repository security log
6. If critical vulnerability in production-critical dependency:
   - Owner evaluates risk and decides on mitigation
   - May require temporary feature disable until patch available
   - Document in incident log

### PDF/A Validator Regression Procedure

1. Run G.57 Linux CI workflow: `.github/workflows/kagojkit-pdfa-validation.yml`
2. Verify veraPDF installation and version
3. Execute validation against synthetic fixtures
4. Review conformance results (JSON reports in `validation-results/`):
   - Positive controls: expected to pass
   - Negative controls: expected to fail (structural, not content-related)
   - Supported fixtures: report conformance/inconformance
5. If conformance defects found:
   - Implement client-side processor improvements in `src/lib/pdf-to-pdfa.ts`
   - Add/regression tests in `tests/pdfa_regression.test.ts`
   - Commit to `rebrand/kagojkit`, push, trigger new CI run
6. If validation execution fails (Java/runtime issues):
   - Document as known limitation in G.58 report
   - Owner-side execution required for formal ISO 19005-1/2 certification
   - Do not claim independent conformance without veraPDF results

### G.54-G.56 Audit References

- **G.54**: `docs/audits/PHASE_G_54_FINAL_WEBKIT_STABILITY_REPORT.md` - WebKit compatibility fixes
- **G.55**: `docs/audits/PHASE_G_55_STABLE_RELEASE_DELIVERY_REPORT.md` - Stable release delivery
- **G.56**: `docs/audits/PHASE_G_56_PRODUCTION_UPDATE_REPORT.md` - Production update & live verification
- **G.57**: `docs/audits/PHASE_G_57_INDEPENDENT_VERAPDF_VALIDATION_REPORT.md` - Independent veraPDF validation
- **G.58**: This runbook - Automated production monitoring & reliability

### Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-25 | Initial monitoring infrastructure: health_check.py (14 checks), production-monitor.yml, alert definitions | ECC Agent |
| 2026-12-25 | Enhanced health checks: 5 additional G.58 checks (auth, redirects, JS chunks, domain redirects, preview noindex) | ECC Agent |
| 2026-12-25 | JSON output support added to health_check.py | ECC Agent |
| 2026-12-25 | Monitoring regression tests created: `tests/test_monitoring_regression.py` | ECC Agent |
| 2026-12-25 | Incident response runbook: `docs/operations/KAGOJKIT_POST_LAUNCH_MONITORING.md` | ECC Agent |

---

**Last Generated**: 2026-12-25

**Monitoring Powered By**: KagojKit Production Health Check Script (`scripts/health_check.py`)
**Data Sanitization**: No document contents, filenames, credentials, or personal information logged
**Privacy**: 100% client-side processing preserved; no document transmission during monitoring
**Alerting**: Privacy-safe; only severity categories and check names logged (no data content)