# Cardbit slab render worker: one-time setup on the Windows render PC (RTX 4080 Super).
# Installs into %USERPROFILE%\CardbitSlabWorker, makes a Python 3.13 venv with Blender's `bpy` module, writes
# worker.env with a new random worker token (copied to the clipboard for Railway, never shown), test-renders a still on the GPU, then registers a
# "Cardbit Slab Worker" scheduled task that starts at logon and restarts if it stops.
#
#   powershell -ExecutionPolicy Bypass -File setup-windows.ps1 [-Source <folder with worker.py etc>] [-SkipTask]
param(
  [string]$Source = $PSScriptRoot,
  [string]$Dest = "$env:USERPROFILE\CardbitSlabWorker",
  [string]$SiteUrl = "https://cardbit.com",
  [string]$WorkerName = "trevor-pc",
  [switch]$SkipTask
)
$ErrorActionPreference = "Stop"

function Find-Python313 {
  try { $p = & py -3.13 -c "import sys; print(sys.executable)" 2>$null; if ($LASTEXITCODE -eq 0 -and $p) { return $p.Trim() } } catch {}
  $c = "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe"
  if (Test-Path $c) { return $c }
  return $null
}

$py = Find-Python313
if (-not $py) { throw "Python 3.13 is not installed. Install it first (winget install -e --id Python.Python.3.13), then run this again." }
Write-Host "Python: $py"

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
foreach ($f in "render_slab.py", "worker.py") { Copy-Item (Join-Path $Source $f) (Join-Path $Dest $f) -Force }
if (Test-Path (Join-Path $Source "fixtures")) { Copy-Item (Join-Path $Source "fixtures") (Join-Path $Dest "fixtures") -Recurse -Force }

$venv = Join-Path $Dest "venv"
if (-not (Test-Path "$venv\Scripts\python.exe")) { & $py -m venv $venv }
$vpy = "$venv\Scripts\python.exe"
& $vpy -m pip install --quiet --upgrade pip
& $vpy -m pip install --quiet "bpy==5.2.5"
& $vpy -c "import bpy; print('Blender', bpy.app.version_string)"

$envFile = Join-Path $Dest "worker.env"
if (-not (Test-Path $envFile)) {
  # A fresh random token made here, so it never passes through chat. It goes to the clipboard once: paste it into
  # Railway (cardbit-mystery-packs / site / app-site / Variables) as SLAB_RENDER_WORKER_TOKEN.
  $bytes = New-Object byte[] 36
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $tok = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")
  @("SITE_URL=$SiteUrl", "SLAB_RENDER_WORKER_TOKEN=$tok", "WORKER_NAME=$WorkerName", "RENDER_SIZE=1080", "RENDER_SAMPLES=128",
    "RENDER_SECONDS=10", "RENDER_FPS=30", "RENDER_DEVICE=auto") | Set-Content -Encoding UTF8 $envFile
  # only this Windows user can read the token file
  icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
  Set-Clipboard -Value $tok
  Remove-Variable tok
  Write-Host ""
  Write-Host "NEW WORKER TOKEN COPIED TO THE CLIPBOARD." -ForegroundColor Cyan
  Write-Host "Paste it in Railway: cardbit-mystery-packs > site > app-site > Variables > New Variable"
  Write-Host "  name: SLAB_RENDER_WORKER_TOKEN   value: (paste)   then Deploy."
  Write-Host ""
}

if (Test-Path "$Dest\fixtures\front.jpg") {
  Write-Host "Test render (GPU still)..."
  & $vpy "$Dest\render_slab.py" --front "$Dest\fixtures\front.jpg" --back "$Dest\fixtures\back.jpg" --out "$Dest\test-render" --still-only --device auto
  Write-Host "Test still: $Dest\test-render\poster.jpg"
}

if (-not $SkipTask) {
  $action = New-ScheduledTaskAction -Execute "$venv\Scripts\pythonw.exe" -Argument "`"$Dest\worker.py`"" -WorkingDirectory $Dest
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName "Cardbit Slab Worker" -Action $action -Trigger $trigger -Settings $settings `
    -Description "Renders Cardbit slab turntable videos queued on cardbit.com" -Force | Out-Null
  Start-ScheduledTask -TaskName "Cardbit Slab Worker"
  Write-Host "Scheduled task 'Cardbit Slab Worker' registered and started. Log: $Dest\worker.log"
}
