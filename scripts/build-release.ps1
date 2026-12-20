param(
  [switch]$SkipFrontend
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
  throw 'Missing .venv. Run: python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements-build.txt'
}

$version = (& $python -c "import sys; sys.path.insert(0,'.'); import or_console; print(or_console.__version__)").Trim()
if ($LASTEXITCODE -ne 0 -or -not $version) { throw 'Could not read OR Console version.' }

if (-not $SkipFrontend) {
  Push-Location (Join-Path $root 'desktop')
  try {
    if (-not (Test-Path -LiteralPath 'node_modules')) { npm ci }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
  } finally { Pop-Location }
}

& $python -m PyInstaller --noconfirm --clean --name OR-Console --onedir --windowed `
  --icon 'branding/or-console.ico' `
  --add-data 'desktop/dist;desktop/dist' `
  --add-data 'config.example.json;.' `
  --add-data 'route-optimizer.py;bridge' `
  --add-data 'branding/or-console.ico;branding' `
  --collect-all webview --collect-all pythonnet --collect-all clr_loader `
  --collect-submodules keyring.backends console_entry.py
if ($LASTEXITCODE -ne 0) { throw 'PyInstaller build failed.' }

$portable = Join-Path $root 'dist\OR-Console'
foreach ($forbidden in @('state', 'secrets', 'config.json', 'desktop')) {
  $candidate = Join-Path $portable $forbidden
  if (Test-Path -LiteralPath $candidate) { Remove-Item -LiteralPath $candidate -Recurse -Force }
}
Copy-Item -LiteralPath (Join-Path $root 'config.example.json') -Destination (Join-Path $portable 'config.json') -Force

$release = Join-Path $root 'release'
New-Item -ItemType Directory -Path $release -Force | Out-Null
$name = "OR-Console-$version-windows-x64.zip"
$zip = Join-Path $release $name
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path (Join-Path $portable '*') -DestinationPath $zip -CompressionLevel Optimal

$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content -LiteralPath (Join-Path $release 'SHA256SUMS.txt') -Encoding ascii

Write-Host "Built $zip" -ForegroundColor Green
Write-Host "SHA256 $hash"
