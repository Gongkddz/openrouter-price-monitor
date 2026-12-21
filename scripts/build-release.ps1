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

# DSH plugin package: root JS bundle + original icon/config + the cleaned
# Windows runtime. The runtime is attached only in the release tarball and is
# never committed to git (runtime/ is ignored).
$pluginVersion = (& $python -c "import json; print(json.load(open('package.json', encoding='utf-8'))['version'])").Trim()
if ($LASTEXITCODE -ne 0 -or -not $pluginVersion) { throw 'Could not read DSH plugin version from package.json.' }
$staging = Join-Path $root 'build\dsh-or-console-package'
if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
$pluginDir = Join-Path $staging 'package'
$runtimeDir = Join-Path $pluginDir 'runtime'
New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
foreach ($file in @('package.json', 'cordis.patch.yml', 'icon.svg', 'config.example.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md')) {
  Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $pluginDir $file) -Force
}
Copy-Item -LiteralPath (Join-Path $root 'lib') -Destination (Join-Path $pluginDir 'lib') -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'locale') -Destination (Join-Path $pluginDir 'locale') -Recurse -Force
Copy-Item -LiteralPath $portable -Destination (Join-Path $runtimeDir 'OR-Console') -Recurse -Force
$pluginName = "dsh-or-console-$pluginVersion.tgz"
$pluginTar = Join-Path $release $pluginName
if (Test-Path -LiteralPath $pluginTar) { Remove-Item -LiteralPath $pluginTar -Force }
& tar.exe -czf $pluginTar -C $staging package
if ($LASTEXITCODE -ne 0) { throw 'DSH plugin tarball build failed.' }
$pluginHash = (Get-FileHash -LiteralPath $pluginTar -Algorithm SHA256).Hash.ToLowerInvariant()
@("$hash  $name", "$pluginHash  $pluginName") | Set-Content -LiteralPath (Join-Path $release 'SHA256SUMS.txt') -Encoding ascii

Write-Host "Built $zip" -ForegroundColor Green
Write-Host "SHA256 $hash"
Write-Host "Built $pluginTar" -ForegroundColor Green
Write-Host "SHA256 $pluginHash"
