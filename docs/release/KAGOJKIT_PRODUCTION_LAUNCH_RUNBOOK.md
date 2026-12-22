# KagojKit Production Launch Runbook

**Site:** https://kagojkit.in
**Repository:** `C:\pdfnova` (GitHub `alen078772-ux/pdfnova`)
**Launch branch:** `rebrand/kagojkit` only
**Phase:** G.48 — production launch preparation (this runbook describes the
owner-executed promotion; the G.48 phase itself does **not** deploy to
production)

---

## 1. Hard isolation rules (read first)

- Never merge, rebase, or push to `master` / `origin/master` for KagojKit.
- Never modify the PDFNova production deployment or its domain assignments.
- Never force-push. Never disable Vercel Deployment Protection.
- KagojKit and PDFNova are separate Vercel projects. Every Vercel command or
  dashboard action must be checked against the **KagojKit project identity**
  (§2) before use. If the project shown is not KagojKit, stop.
- This runbook intentionally contains **no `--prod` deploy command**. The
  KagojKit production release is promoted by the project owner from the
  certified Preview deployment in the Vercel dashboard (§6), which removes
  any chance of a stray CLI command targeting the wrong project/environment.

## 2. Verified KagojKit Vercel project identity

Verify in the Vercel dashboard before any action (do not trust memory):

- [ ] Project Settings → General shows the KagojKit project (its Git
      repository is `alen078772-ux/pdfnova`, production branch configuration
      reviewed by the owner).
- [ ] Project Settings → General → Project ID matches the value stored in
      the GitHub secret `VERCEL_PROJECT_ID` (compare locally without printing:
      open both side by side; never paste the secret into docs/logs/chat).
- [ ] Domains: `kagojkit.in` is assigned **only** to the KagojKit project.
      PDFNova's own domain remains assigned only to the PDFNova project.
- [ ] Deployment Protection remains enabled for Preview deployments.

GitHub repository secrets used by CI (names only): `VERCEL_TOKEN`,
`VERCEL_PROJECT_ID`, `VERCEL_AUTOMATION_BYPASS_SECRET`.

## 3. Branch isolation

```bash
git status --porcelain=v1 -b        # must show rebrand/kagojkit tracking origin/rebrand/kagojkit
git branch --show-current           # must print: rebrand/kagojkit
git fetch origin
git rev-list --left-right --count origin/rebrand/kagojkit...HEAD   # expect 0  0 when synchronized
```

- [ ] Working tree clean except intentionally reviewed files.
- [ ] `master` untouched (`git log --oneline origin/master -1` unchanged by this launch).

## 4. Exact candidate commit identification

```bash
git rev-parse HEAD                  # candidate commit — record verbatim below
git log --oneline -10
```

Candidate commit: `____________________________` (paste the full SHA)
Candidate must be the HEAD of `origin/rebrand/kagojkit` and the subject of
the latest completed “KagojKit Preview Deployment” workflow run (§5).

## 5. Preview validation procedure (before any promotion)

1. Push only to the launch branch (performed in the G.48 delivery step):
   `git push origin rebrand/kagojkit`
2. Open the GitHub Actions run for that exact SHA
   (“KagojKit Preview Deployment”). Required green jobs:
   - Quality Gates (Vitest, lint, typegen, `tsc`, build, `git diff --check`,
     `npm audit`, `npm audit --omit=dev`, Python syntax, auth regressions)
   - Deploy Vercel Preview **including** “Run browser smoke tests”
3. Record from the run: run URL, run number, preview URL from the deploy step
   output, and the sanitized browser summary in the job step summary
   (routes verified, functional passed/failed, auth, mobile, accessibility,
   Document Studio, privacy, PWA, skipped/unavailable counts).
   Any skipped/unavailable functional test, or any FAIL count, blocks launch.
4. Optional local re-check of a preview URL (owner machine, secret from the
   password manager — never commit it):

   ```bash
   KAGOJKIT_TEST_URL="https://<preview>.vercel.app" \
   VERCEL_AUTOMATION_BYPASS_SECRET="<from password manager>" \
   python3 tests/browser_smoke.py
   ```

   The harness attaches the bypass header only to the exact validated
   preview origin and strips it on every other hop (§see
   `tests/vercel_auth.py`).

## 6. Production environment configuration

In the **KagojKit** Vercel project → Settings → Environment Variables,
verify (Production environment):

| Variable | Expected |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://kagojkit.in` (optional; code falls back to this origin when unset/malformed) |
| `NEXT_PUBLIC_ADSENSE_ENABLED` / `NEXT_PUBLIC_ADSENSE_CLIENT_ID` / slot IDs | Only if AdSense launch is intended; otherwise ads stay disabled by code |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Only if a public support address should be shown |

Do not change PDFNova project variables. Preview deployments must keep
Deployment Protection on; preview responses are `noindex` by application
code (`robots.ts` + metadata) independent of these variables.

## 7. Domain and HTTPS verification (pre-promotion)

- [ ] `kagojkit.in` assigned to KagojKit project; certificate valid (Vercel
      shows “Valid” / HTTPS enforced).
- [ ] `www.kagojkit.in` redirects to `https://kagojkit.in` (application
      redirect rules in `next.config.ts` also enforce this).
- [ ] No domain is moved between projects during launch.

## 8. Production deployment procedure (KagojKit only, owner-executed)

Promotion is performed **in the Vercel dashboard, KagojKit project only**:

1. Open the KagojKit project → Deployments.
2. Open the certified Preview deployment from §5 (confirm its source commit
   equals the candidate SHA from §4 and it is marked Preview, not Production).
3. Deployments → **⋯ → Promote to Production**. Confirm the project name on
   the dialog is KagojKit before confirming.
4. Wait for the production deployment to finish; note its deployment URL/ID.

No CLI production command is used in this procedure. If dashboard promotion
is unavailable to the owner, stop and resolve access first — do not improvise
with CLI flags against an unverified project.

## 9. Post-deployment smoke tests

```bash
curl -sI https://kagojkit.in/ | head -n 20        # 200 + security headers (CSP, HSTS, nosniff, DENY framing)
curl -s https://kagojkit.in/robots.txt            # production: allow /, sitemap URL = kagojkit.in
curl -s https://kagojkit.in/sitemap.xml | head    # 39 tool routes on https://kagojkit.in, no double slashes
curl -s -o /dev/null -w "%{http_code}\n" https://kagojkit.in/merge-pdf
curl -s -o /dev/null -w "%{http_code}\n" https://kagojkit.in/document-studio
curl -s -o /dev/null -w "%{http_code}\n" https://kagojkit.in/this-route-does-not-exist   # expect 404 page
```

Then run the browser suite against production (read/write is client-side
only; the suite uploads synthetic fixtures that never leave the browser):

```bash
KAGOJKIT_TEST_URL="https://kagojkit.in" python3 tests/browser_smoke.py
```

Note: with no bypass secret set, the harness runs without preview auth
(correct for production) and must still pass every functional check.

Manual spot-checks: homepage SmartSearch, one PDF tool end-to-end with a
real file, theme persistence, mobile viewport, offline reload after first
visit, zero console errors.

## 10. Rollback procedure (KagojKit project only)

1. Vercel dashboard → KagojKit project → Deployments → previous known-good
   production deployment → **⋯ → Instant Rollback** (or “Promote” it).
2. Re-run §9 smoke checks against `https://kagojkit.in`.
3. If a code fix is required instead: fix on `rebrand/kagojkit`, re-run the
   full Preview cycle (§5), then promote the new certified preview (§8).
   Never hot-fix `master`.

## 11. Incident response

- **Bad production deploy:** roll back per §10 first, investigate second.
- **Preview auth failure in CI:** check secret *names* exist in GitHub
  settings; rotate `VERCEL_AUTOMATION_BYPASS_SECRET` in Vercel + GitHub
  together. Never print it; the harness only reports SET/NOT SET.
- **Suspected secret leak via redirect:** the harness strips the bypass
  header on every non-validated hop (`tests/vercel_auth.py`); rotate the
  secret immediately and review `browser-smoke-summary.json` origins.
- **Build failure from env vars:** site URL resolution normalizes/falls back
  (`src/config/site.ts`); check Production/Preview variable values (§6).
- **Wrong project targeted:** stop, verify §2 identity, and confirm PDFNova
  production was untouched before proceeding.

## 12. Monitoring checklist (first 7 days)

- [ ] Vercel KagojKit project: deployment status, runtime/function errors, 4xx/5xx rate
- [ ] Analytics/Search Console: Core Web Vitals, impressions for `kagojkit.in`
- [ ] Security headers present on production responses (§9)
- [ ] `npm audit` clean; dependencies reviewed before any upgrade
- [ ] No user document data in logs (by design: processing is client-side;
      assert no new server routes/storage are introduced)
- [ ] AdSense (only if enabled in §6): policy compliance, no accidental
      enablement in Preview

---

*Prepared in Phase G.48. Production promotion remains an explicit,
owner-executed step after Preview certification.*
