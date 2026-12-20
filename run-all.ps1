# 一键巡检 + 路由优化（计划任务入口）
#   -DryRun   只算不写（默认行为是写回预设）
#   -NoNotify 不弹通知（调试用）
param(
  [switch]$DryRun,
  [switch]$NoNotify
)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not $DryRun) {
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $root 'check.ps1')
  # check.ps1 有变化时会 exit 2，不能让它终止本脚本，所以用独立进程调用
}

$py = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $py) { Write-Output 'python 不在 PATH，跳过路由优化'; exit 1 }

$optArgs = @((Join-Path $root 'route-optimizer.py'))
if (-not $DryRun) { $optArgs += '--apply' }
if (-not $NoNotify) { $optArgs += '--notify' }

& $py @optArgs
$code = $LASTEXITCODE
# 0 = 无变化，2 = 已写回，其他都算失败
if ($code -eq 0 -or $code -eq 2) { exit 0 }
Write-Output ("路由优化失败，退出码 " + $code)
exit 1
