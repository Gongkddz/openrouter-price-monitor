# 随时手动更新 OpenRouter 预设：按最近 7 天真实用量重排供应商，并写回预设。
# 默认只保留成本最低的 5 家供应商；可在 config.json 的 policy.max_providers 调整（0=不限制），
# 或临时传入 -MaxProviders N（0=不限制）。
# 用法：双击 更新预设.cmd；或 powershell -File update-preset.ps1 [-DryRun] [-MaxProviders N]
param(
  [switch]$DryRun,
  [ValidateRange(0, 500)]
  [int]$MaxProviders = -1
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location -LiteralPath $root

# 统一 UTF-8：避免 Windows PowerShell 的 GBK 管道在输出 ¥ / 中文报告时报错。
$env:PYTHONIOENCODING = 'utf-8'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$python = $null
$pythonArgs = @()
$cmd = Get-Command python -ErrorAction SilentlyContinue
if ($cmd) {
  $python = $cmd.Source
} else {
  $cmd = Get-Command py -ErrorAction SilentlyContinue
  if ($cmd) {
    $python = $cmd.Source
    $pythonArgs = @('-3')
  }
}
if (-not $python) {
  Write-Host '未找到 Python。请安装 Python 3 并勾选 Add Python to PATH，然后重试。' -ForegroundColor Red
  exit 1
}

$optimizer = Join-Path $root 'route-optimizer.py'
$scriptArgs = @($optimizer)
if ($DryRun) {
  Write-Host '试运行：只计算并显示方案，不会写回预设。' -ForegroundColor Cyan
} else {
  Write-Host '正在读取预设、最近 7 天用量和实时端点价格，并按真实成本更新预设……'
  $scriptArgs += @('--apply', '--notify')
}
if ($MaxProviders -ge 0) {
  $scriptArgs += @('--max-providers', "$MaxProviders")
  if ($MaxProviders -eq 0) {
    Write-Host '供应商数量：本次不限制（保留全部合格供应商）。' -ForegroundColor Cyan
  } else {
    Write-Host "供应商数量：本次最多保留成本最低的 $MaxProviders 家。" -ForegroundColor Cyan
  }
} else {
  $configuredLimit = 5
  try {
    $cfgPath = Join-Path $root 'config.json'
    if (Test-Path -LiteralPath $cfgPath) {
      $cfg = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($null -ne $cfg.policy -and $null -ne $cfg.policy.max_providers) {
        $configuredLimit = [int]$cfg.policy.max_providers
      }
    }
  } catch {
    Write-Host '读取 config.json 的供应商数量设置失败，沿用默认 5 家。' -ForegroundColor Yellow
  }
  if ($configuredLimit -le 0) {
    Write-Host '供应商数量：按配置不限制（保留全部合格供应商）。' -ForegroundColor Cyan
  } else {
    Write-Host "供应商数量：按配置最多保留成本最低的 $configuredLimit 家（默认 5 家）。" -ForegroundColor Cyan
  }
}

& $python @pythonArgs @scriptArgs
$code = $LASTEXITCODE

switch ($code) {
  0 {
    if ($DryRun) { Write-Host '试运行完成，方案见上方输出。' -ForegroundColor Green }
    else { Write-Host '预设已是最优，无需写入；没有产生新版本。' -ForegroundColor Green }
    exit 0
  }
  2 {
    Write-Host '预设已更新，并已读回校验；最新方案已写入 路由方案.md。' -ForegroundColor Green
    exit 0
  }
  default {
    Write-Host "更新失败（退出码 $code）。预设未被修改，或写回校验未通过；请查看上方报错。" -ForegroundColor Red
    exit 1
  }
}
