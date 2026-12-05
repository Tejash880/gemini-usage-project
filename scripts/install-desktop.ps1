$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$sourceDir = Join-Path $root "dist-desktop\win-unpacked"
$installDir = Join-Path $env:LOCALAPPDATA "Programs\EdgeLog"
$iconSrc = Join-Path $root "electron\icon.ico"
$desktopPath = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktopPath "EdgeLog.lnk"

if (-not (Test-Path (Join-Path $sourceDir "EdgeLog.exe"))) {
  throw "Missing packaged EdgeLog.exe at $sourceDir. Run 'npm run desktop:build' first."
}

# Stop any running EdgeLog.exe before replacing files
Get-Process -Name "EdgeLog" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500

if (Test-Path $installDir) {
  Remove-Item $installDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item -Path "$sourceDir\*" -Destination $installDir -Recurse -Force

$exePath = Join-Path $installDir "EdgeLog.exe"
$iconDest = Join-Path $installDir "icon.ico"
if (Test-Path $iconSrc) {
  Copy-Item -Path $iconSrc -Destination $iconDest -Force
}

$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exePath
$shortcut.WorkingDirectory = $installDir
$shortcut.Description = "EdgeLog — Trading Journal & AI Performance Coach"
if (Test-Path $iconDest) {
  $shortcut.IconLocation = "$iconDest,0"
} else {
  $shortcut.IconLocation = "$exePath,0"
}
$shortcut.Save()

Write-Host "Installed EdgeLog desktop app to: $installDir"
Write-Host "Created Desktop shortcut at: $shortcutPath"
