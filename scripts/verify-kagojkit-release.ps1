<#
.SYNOPSIS
    KagojKit Phase 8.7.3.10 - One-run Windows verification package.

.DESCRIPTION
    READ-ONLY verification of the KagojKit Advanced PDF Crop Tool release.
    Does NOT modify source code, Git state, dependencies, or production config.
    Captures actual command output and exit codes to a transcript file.

.NOTES
    Run from Windows PowerShell (not Bash) on the user's machine.
    Usage:  powershell -ExecutionPolicy Bypass -File C:\pdfnova\scripts\verify-kagojkit-release.ps1
#>

$ErrorActionPreference = "Continue"

$RepoPath = "C:\pdfnova"
$TranscriptPath = "C:\pdfnova\phase-8.7.3.10-verification.txt"

# ------------------------------------------------------------------
# 0. Repository check
# ------------------------------------------------------------------
if (-not (Test-Path (Join-Path $RepoPath "package.json"))) {
    Write-Host "ERROR: C:\pdfnova\package.json not found. Aborting."
    exit 1
}

Set-Location $RepoPath

# Start transcript capture
Start-Transcript -Path $TranscriptPath -Force | Out-Null

function Write-Stage {
    param([string]$Title)
    Write-Host ""
    Write-Host "========================================"
    Write-Host $Title
    Write-Host "========================================"
}

function Run-Command {
    param(
        [string]$Label,
        [string]$Command,
        [string]$ArgumentList
    )
    Write-Stage $Label
    Write-Host "COMMAND: $Command $ArgumentList"
    $fullCmd = "$Command $ArgumentList"
    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $fullCmd -NoNewWindow -Wait -PassThru
    $exit = $proc.ExitCode
    Write-Host "EXIT_CODE: $exit"
    return $exit
}

# ------------------------------------------------------------------
# 1. Environment
# ------------------------------------------------------------------
Write-Stage "ENVIRONMENT"
$PSVersionTable
Write-Host "LOCATION: $(Get-Location)"
node --version
npm --version
git --version

# ------------------------------------------------------------------
# 2. Git integrity
# ------------------------------------------------------------------
Write-Stage "GIT BRANCH"
git branch --show-current

Write-Stage "GIT STATUS"
git status --short

Write-Stage "GIT HEAD"
git rev-parse HEAD

Write-Stage "GIT MASTER HEAD (if exists)"
$masterExists = git show-ref refs/heads/master 2>$null
if ($masterExists) { git rev-parse master } else { Write-Host "master branch not found" }

Write-Stage "GIT DIFF STAT"
git diff --stat

Write-Stage "GIT DIFF CHECK"
git diff --check
$gitDiffCheckExit = $LASTEXITCODE
Write-Host "GIT_DIFF_CHECK_EXIT: $gitDiffCheckExit"

# ------------------------------------------------------------------
# 3. Automated quality gates
# ------------------------------------------------------------------
$testExit = Run-Command "NPM TEST" "npm" "test"
$lintExit = Run-Command "ESLINT" "npm" "run lint"
$tscExit  = Run-Command "TYPESCRIPT" "npx" "tsc --noEmit"
$buildExit = Run-Command "PRODUCTION BUILD" "npm" "run build"

# ------------------------------------------------------------------
# 4. Playwright availability
# ------------------------------------------------------------------
Write-Stage "PLAYWRIGHT AVAILABILITY"
$pwConfig = (Test-Path ".\playwright.config.ts") -or (Test-Path ".\playwright.config.js")
Write-Host "PLAYWRIGHT_CONFIG_EXISTS: $pwConfig"
npx playwright --version
$pwVersionExit = $LASTEXITCODE
Write-Host "PLAYWRIGHT_VERSION_EXIT: $pwVersionExit"

if ($pwConfig) {
    Write-Stage "CROP BROWSER TESTS"
    npx playwright test --grep "crop"
    $cropTestExit = $LASTEXITCODE
    Write-Host "CROP_TEST_EXIT: $cropTestExit"
} else {
    Write-Host "CROP_TEST_STATUS: BLOCKED_NO_CONFIG"
}

# ------------------------------------------------------------------
# 5. Summary
# ------------------------------------------------------------------
Write-Stage "SUMMARY"
Write-Host "NPM_TEST_EXIT: $testExit"
Write-Host "LINT_EXIT: $lintExit"
Write-Host "TSC_EXIT: $tscExit"
Write-Host "BUILD_EXIT: $buildExit"
Write-Host "GIT_DIFF_CHECK_EXIT: $gitDiffCheckExit"
if ($pwConfig) { Write-Host "CROP_TEST_EXIT: $cropTestExit" } else { Write-Host "CROP_TEST_STATUS: BLOCKED_NO_CONFIG" }

Write-Host ""
Write-Host "Transcript saved to: $TranscriptPath"

Stop-Transcript | Out-Null