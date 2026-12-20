# 随时手动更新 OpenRouter 预设：按最近 7 天真实用量重排供应商，并写回预设。
# 用法：双击 更新预设.cmd；或 powershell -File update-preset.ps1 [-DryRun]
param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location -LiteralPath $root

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
