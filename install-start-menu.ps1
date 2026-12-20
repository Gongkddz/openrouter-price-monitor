# 在当前用户的“开始”菜单程序目录中安装或移除“更新预设（OpenRouter）”快捷方式。
# 用法：双击 安装到开始菜单.cmd；或 powershell -File install-start-menu.ps1 [-Uninstall]
param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$launcher = Join-Path $root '更新预设.cmd'
$shortcutName = '更新预设（OpenRouter）.lnk'
$programs = [Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)
if ([string]::IsNullOrWhiteSpace($programs)) {
  throw '无法定位当前用户的开始菜单程序目录。'
}
$shortcutPath = Join-Path $programs $shortcutName

if ($Uninstall) {
  if (Test-Path -LiteralPath $shortcutPath -PathType Leaf) {
    Remove-Item -LiteralPath $shortcutPath -Force
    Write-Host "已从开始菜单移除：$shortcutName" -ForegroundColor Green
  } else {
    Write-Host "开始菜单中没有该快捷方式：$shortcutName" -ForegroundColor Yellow
  }
  exit 0
}

if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) {
  throw "找不到更新入口：$launcher"
}

$cmdExe = $env:ComSpec
if ([string]::IsNullOrWhiteSpace($cmdExe) -or -not (Test-Path -LiteralPath $cmdExe -PathType Leaf)) {
  throw '找不到 Windows 命令解释器 cmd.exe。'
}

$arguments = '/d /c ""{0}""' -f $launcher
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $cmdExe
$shortcut.Arguments = $arguments
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 1
$shortcut.Description = '按最近 7 天真实用量更新 OpenRouter 预设'
$shortcut.IconLocation = "$env:SystemRoot\System32\cmd.exe,0"
$shortcut.Save()

# 立即回读，避免“脚本说成功但快捷方式不可用”。
$saved = $shell.CreateShortcut($shortcutPath)
$problems = @()
if (-not (Test-Path -LiteralPath $shortcutPath -PathType Leaf)) { $problems += '快捷方式文件未生成' }
if ($saved.TargetPath -ne $cmdExe) { $problems += "目标不匹配：$($saved.TargetPath)" }
if ($saved.Arguments -ne $arguments) { $problems += "参数不匹配：$($saved.Arguments)" }
if ($saved.WorkingDirectory -ne $root) { $problems += "工作目录不匹配：$($saved.WorkingDirectory)" }
if ($problems.Count -gt 0) {
  throw "快捷方式校验失败：$($problems -join '；')"
}

Write-Host "已添加到开始菜单：$shortcutName" -ForegroundColor Green
Write-Host '打开“开始”菜单，搜索 OpenRouter 或“更新预设”，点击即可运行。'
Write-Host "快捷方式位置：$shortcutPath"
