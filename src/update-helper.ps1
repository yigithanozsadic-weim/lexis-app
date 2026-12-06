# Lexis App guncelleme yardimcisi (uygulama kapandiktan sonra calisir).
#
# Adimlar:
#   1. Tasinabilir .exe'nin kilidi acilana kadar bekler (uygulama ve baslaticisi kapanmis olmali).
#   2. Mevcut .exe'yi ayni klasorde .bak olarak yedekler, indirilen dogrulanmis dosyayi yerine koyar.
#   3. Yeni surumu baslatir ve uygulamanin "basariyla acildim" onayini (confirmFile) bekler.
#   4. Onay gelmezse yeni sureci kapatir, yedegi geri yukler, durum dosyasina 'rolled_back' yazar
#      ve onceki surumu baslatir. Onay gelirse yedegi siler.
# Kullanici verilerine (%APPDATA%\Lexis App\license.json, device.json, progress.json) dokunmaz.
param([Parameter(Mandatory = $true)][string]$JobFile)

$ErrorActionPreference = 'Stop'
$job = Get-Content -LiteralPath $JobFile -Raw -Encoding UTF8 | ConvertFrom-Json
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Log([string]$msg) {
  try { [System.IO.File]::AppendAllText($job.logFile, ('{0:yyyy-MM-dd HH:mm:ss} {1}{2}' -f (Get-Date), $msg, [Environment]::NewLine), $utf8) } catch {}
}

function Write-State([string]$result, [string]$reason) {
  $state = [ordered]@{ pending = $job.pending; result = $result; reason = $reason; finishedAt = (Get-Date).ToString('o') }
  [System.IO.File]::WriteAllText($job.stateFile, ($state | ConvertTo-Json -Depth 6), $utf8)
}

function Wait-Unlocked([string]$path, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (-not (Test-Path -LiteralPath $path)) { return $true }
    try {
      $fs = [System.IO.File]::Open($path, 'Open', 'ReadWrite', 'None')
      $fs.Close()
      return $true
    } catch { Start-Sleep -Milliseconds 500 }
  }
  return $false
}

# Antivirus taramasi yeni dosyayi kisa sure tutabilir: islemi birkac kez dene.
function Invoke-Retry([scriptblock]$action, [int]$tries = 20) {
  for ($i = 1; $i -le $tries; $i++) {
    try { & $action; return } catch {
      if ($i -eq $tries) { throw }
      Start-Sleep -Milliseconds 750
    }
  }
}

function Start-App([string]$exe) {
  return Start-Process -FilePath $exe -WorkingDirectory ([System.IO.Path]::GetDirectoryName($exe)) -PassThru
}

function Remove-Quiet([string]$path) {
  try { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force } } catch {}
}

Write-Log "basladi: $($job.pending.from) -> $($job.pending.to)"

if (-not (Wait-Unlocked $job.target 180)) {
  Write-Log 'exe kilidi acilmadi'
  Remove-Quiet $job.newFile
  Write-State 'rolled_back' 'locked'
  Start-App $job.target | Out-Null
  exit 1
}

try {
  Remove-Quiet $job.backup
  Invoke-Retry { Move-Item -LiteralPath $job.target -Destination $job.backup -Force }
  Invoke-Retry { Move-Item -LiteralPath $job.newFile -Destination $job.target -Force }
  Write-Log 'dosya degistirildi'
} catch {
  Write-Log "degistirme hatasi: $($_.Exception.Message)"
  try {
    if ((-not (Test-Path -LiteralPath $job.target)) -and (Test-Path -LiteralPath $job.backup)) {
      Invoke-Retry { Move-Item -LiteralPath $job.backup -Destination $job.target -Force }
    }
  } catch { Write-Log "yedek geri yuklenemedi: $($_.Exception.Message)" }
  Remove-Quiet $job.newFile
  Write-State 'rolled_back' 'replace'
  Start-App $job.target | Out-Null
  exit 1
}

Remove-Quiet $job.confirmFile
$proc = $null
try { $proc = Start-App $job.target } catch { Write-Log "yeni surum baslatilamadi: $($_.Exception.Message)" }

$deadline = (Get-Date).AddSeconds([int]$job.confirmTimeoutSec)
while ($proc -and (Get-Date) -lt $deadline) {
  if (Test-Path -LiteralPath $job.confirmFile) {
    $token = ''
    try { $token = (Get-Content -LiteralPath $job.confirmFile -Raw).Trim() } catch {}
    if ($token -eq $job.token) {
      Write-Log 'yeni surum onaylandi'
      Start-Sleep -Seconds 1
      Remove-Quiet $job.backup
      Remove-Quiet $job.confirmFile
      Remove-Quiet $JobFile
      exit 0
    }
  }
  Start-Sleep -Milliseconds 500
}

Write-Log 'onay gelmedi; geri aliniyor'
if ($proc) { try { & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null } catch {} }
Wait-Unlocked $job.target 60 | Out-Null
try {
  Invoke-Retry { Remove-Item -LiteralPath $job.target -Force }
  Invoke-Retry { Move-Item -LiteralPath $job.backup -Destination $job.target -Force }
  Write-Log 'onceki surum geri yuklendi'
} catch { Write-Log "geri alma hatasi: $($_.Exception.Message)" }
Write-State 'rolled_back' 'startup'
Start-App $job.target | Out-Null
exit 1
