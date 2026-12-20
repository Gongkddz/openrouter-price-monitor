# 可点击的通知气泡：点横幅直接打开报告
# 用法：powershell -NoProfile -File notify.ps1 -Title "标题" -Text "正文" -Report "C:\path\报告.md" [-TimeoutSeconds 120]
param(
  [Parameter(Mandatory = $true)][string]$Title,
  [Parameter(Mandatory = $true)][string]$Text,
  [string]$Report = '',
  [int]$TimeoutSeconds = 120
)

$logFile = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'state\notify.log'
function Write-Log([string]$m) {
  try {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' | ' + $m
    Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
  } catch { }
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ni = New-Object System.Windows.Forms.NotifyIcon
$ni.Icon = [System.Drawing.SystemIcons]::Information
$ni.BalloonTipTitle = $Title
$ni.BalloonTipText = $Text
$ni.Visible = $true

$ctx = New-Object System.Windows.Forms.ApplicationContext
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(3, $TimeoutSeconds) * 1000
$timer.add_Tick({ $ctx.ExitThread() })
$ni.add_BalloonTipClicked({
    Write-Log ('clicked | ' + $Report)
    if ($Report -and (Test-Path -LiteralPath $Report)) {
      Start-Process -FilePath $Report
      Write-Log 'opened'
    }
    else { Write-Log 'report-missing' }
    $timer.Stop()
    $ctx.ExitThread()
  })
$ni.add_MouseDoubleClick({
    Write-Log ('dblclick | ' + $Report)
    if ($Report -and (Test-Path -LiteralPath $Report)) { Start-Process -FilePath $Report }
    $timer.Stop()
    $ctx.ExitThread()
  })

$timer.Start()
Write-Log ('shown | ' + $Title + ' | ' + $Report)
$ni.ShowBalloonTip([Math]::Max(3, $TimeoutSeconds) * 1000)
[System.Windows.Forms.Application]::Run($ctx)

Write-Log 'closed'
$ni.Visible = $false
$ni.Dispose()
