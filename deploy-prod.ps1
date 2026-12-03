# Safe production deploy for funnyfyapp.
#
# Refuses to deploy unless:
#   1. the working tree is clean (everything committed),
#   2. HEAD is pushed to GitHub, and
#   3. HEAD contains everything on origin/Staging (so a stale checkout can never
#      overwrite newer work, which is what happened on Dec 3 2026).
#
# Usage:  .\deploy-prod.ps1            deploy to production
#         .\deploy-prod.ps1 -DryRun    run the checks only

param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Fail($msg) { Write-Host "ABORTED: $msg" -ForegroundColor Red; exit 1 }

git fetch origin 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'Could not reach GitHub (git fetch failed). Fix network first.' }

$dirty = git status --porcelain
if ($dirty) {
  Write-Host $dirty
  Fail 'Uncommitted changes. Commit them first so production code is always recorded in git.'
}

$onRemote = git branch -r --contains HEAD 2>$null
if (-not $onRemote) { Fail 'HEAD is not pushed to GitHub. Run: git push' }

git merge-base --is-ancestor origin/Staging HEAD 2>$null
if ($LASTEXITCODE -ne 0) {
  Fail 'This checkout is missing commits from origin/Staging. Merge or pull origin/Staging first.'
}

$branch = git rev-parse --abbrev-ref HEAD
$sha = git rev-parse --short HEAD
Write-Host "OK: clean tree, pushed, includes origin/Staging ($branch @ $sha)" -ForegroundColor Green

if ($DryRun) { Write-Host 'Dry run: not deploying.'; exit 0 }

npx vercel deploy --prod --yes
