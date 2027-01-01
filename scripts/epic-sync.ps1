<#
.SYNOPSIS
  Sinkronkan library Epic Games ke Game Library Hub (Vercel) secara otomatis lewat Legendary.

.DESCRIPTION
  Epic tidak punya API resmi untuk membaca library pribadi. Skrip ini memakai Legendary (CLI pihak ketiga)
  yang SUDAH login di PC Anda, membaca daftar game dengan "legendary list --json", lalu mengirim JUDUL
  game ke endpoint POST /api/epic-sync di situs Anda. Server hanya MENAMBAH game baru, tidak pernah
  menghapus. Aplikasi web lalu menarik daftar itu otomatis.

  Pemakaian (sekali saja):
    1. Pasang Legendary dan login:  legendary auth   (login biasa lewat browser; JANGAN pakai --import)
    2. powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\epic-sync.ps1 -Setup
       (SYNC_SECRET diketik DI SINI, tersembunyi. Jangan kirim ke siapa pun / ke chat.)

  Sesudah itu Windows Task Scheduler menjalankannya sendiri. Log: %LOCALAPPDATA%\epic-steam-sync\epic-sync.log

  Skrip ini hanya memakai karakter ASCII agar aman dibaca Windows PowerShell 5.1 maupun PowerShell 7.

.PARAMETER Setup
  Pertama kali: tanya alamat situs + SYNC_SECRET, uji koneksi, simpan (rahasia dilindungi DPAPI Windows),
  jalankan sinkron pertama, lalu pasang tugas terjadwal.
.PARAMETER Uninstall
  Hapus tugas terjadwal dan semua konfigurasi/log lokal skrip ini.
.PARAMETER DryRun
  Hanya tampilkan game yang akan dikirim. Tidak mengirim apa pun dan tidak butuh konfigurasi.
.PARAMETER Legendary
  Path legendary.exe bila tidak ada di PATH.
.PARAMETER JsonFile
  Baca daftar dari file JSON hasil "legendary list --json" (atau ekspor serupa) alih-alih menjalankan Legendary.
.PARAMETER Url
  Alamat situs (mis. https://epic-steam.vercel.app). Hanya dipakai bersama -Setup.
.PARAMETER At
  Jam mulai harian untuk tugas terjadwal (HH:mm). Bawaan 09:00.
.PARAMETER EveryHours
  Ulangi tiap sekian jam sepanjang hari. Bawaan 6. Isi 0 untuk sekali sehari saja.
.PARAMETER NoTask
  Dengan -Setup: simpan konfigurasi dan sinkron sekali, tetapi JANGAN pasang tugas terjadwal.
.PARAMETER NoThirdParty
  Jangan sertakan game yang diluncurkan lewat launcher lain (EA, Ubisoft, dll.).
#>
[CmdletBinding()]
param(
  [switch]$Setup,
  [switch]$Uninstall,
  [switch]$DryRun,
  [string]$Legendary,
  [string]$JsonFile,
  [string]$Url,
  [string]$At = '09:00',
  [int]$EveryHours = 6,
  [switch]$NoTask,
  [switch]$NoThirdParty
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$TaskName = 'EpicSteamLibrarySync'
$ChunkSize = 1000          # server menerima maks 5000 per permintaan
$LegendaryTimeoutSec = 900
if ($env:EPIC_SYNC_LEGENDARY_TIMEOUT) { $LegendaryTimeoutSec = [int]$env:EPIC_SYNC_LEGENDARY_TIMEOUT }   # hanya untuk uji
$IsWin = ($env:OS -eq 'Windows_NT')
$script:LogFile = $null

# Sama persis dengan NON_GAME_REGEX di src/utils/epicParser.js supaya hasilnya konsisten dengan impor manual.
$NonGameRegex = '(?i)\b(dlc|soundtrack|ost\b|artbook|art book|digital extras|bonus content|mod kit|dedicated server|sdk|public test|ptr\b|beta test|closed beta|open beta|demo\b|trial\b|starter pack|upgrade pack|season pass|expansion pass|character pack|skin pack|wallpaper|digital comic)\b'

try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

# ----------------------------------------------------------------------------- util

function Get-HomeDir {
  if ($env:EPIC_SYNC_HOME) { return $env:EPIC_SYNC_HOME }
  if ($IsWin) { return (Join-Path $env:LOCALAPPDATA 'epic-steam-sync') }
  return (Join-Path ([Environment]::GetFolderPath('UserProfile')) '.config/epic-steam-sync')
}

function Write-Log {
  param([string]$Message, [string]$Level = 'INFO')
  $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
  if ($Level -eq 'ERROR') { Write-Host $line -ForegroundColor Red }
  elseif ($Level -eq 'WARN') { Write-Host $line -ForegroundColor Yellow }
  else { Write-Host $line }
  if ($script:LogFile) {
    try { Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8 } catch { }
  }
}

function Start-Log {
  $dir = Get-HomeDir
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $path = Join-Path $dir 'epic-sync.log'
  try {
    if ((Test-Path -LiteralPath $path) -and ((Get-Item -LiteralPath $path).Length -gt 262144)) {
      $tail = Get-Content -LiteralPath $path -Tail 300 -Encoding UTF8
      Set-Content -LiteralPath $path -Value $tail -Encoding UTF8
    }
  } catch { }
  $script:LogFile = $path
}

function Get-Val {
  # Baca properti dari Hashtable/Dictionary maupun PSCustomObject; $null bila tidak ada.
  param($Obj, [string]$Name)
  if ($null -eq $Obj) { return $null }
  if ($Obj -is [System.Collections.IDictionary]) {
    if ($Obj.Contains($Name)) { return $Obj[$Name] }
    return $null
  }
  $prop = $Obj.PSObject.Properties[$Name]
  if ($prop) { return $prop.Value }
  return $null
}

function ConvertTo-PlainText {
  param([securestring]$Secure)
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# ----------------------------------------------------------------------------- konfigurasi

function Read-Config {
  $path = Join-Path (Get-HomeDir) 'config.json'
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  try {
    $raw = Get-Content -LiteralPath $path -Raw -Encoding UTF8
    return ($raw | ConvertFrom-Json)
  } catch {
    throw "File konfigurasi rusak ($path). Jalankan lagi dengan -Setup."
  }
}

function Save-Config {
  param([string]$SiteUrl, [securestring]$Secret, [string]$LegendaryPath)
  $dir = Get-HomeDir
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $path = Join-Path $dir 'config.json'

  if ($IsWin) {
    $stored = ConvertFrom-SecureString -SecureString $Secret   # DPAPI: hanya bisa dibuka user + PC ini
    $kind = 'dpapi'
  } else {
    $stored = ConvertTo-PlainText $Secret                     # non-Windows hanya untuk pengembangan/uji
    $kind = 'plain'
  }

  $cfg = [ordered]@{ url = $SiteUrl; secret = $stored; secretKind = $kind; legendary = $LegendaryPath }
  ($cfg | ConvertTo-Json) | Set-Content -LiteralPath $path -Encoding UTF8
  if (-not $IsWin) { try { & chmod 600 $path } catch { } }
}

function Get-SyncSecret {
  param($Cfg)
  if ($env:EPIC_SYNC_SECRET) { return $env:EPIC_SYNC_SECRET }
  $stored = Get-Val $Cfg 'secret'
  if (-not $stored) { return $null }
  if ((Get-Val $Cfg 'secretKind') -eq 'dpapi') {
    try { return (ConvertTo-PlainText (ConvertTo-SecureString -String $stored)) }
    catch { throw 'Rahasia tersimpan tidak bisa dibuka (akun Windows atau PC berbeda). Jalankan lagi dengan -Setup.' }
  }
  return [string]$stored
}

function Resolve-Endpoint {
  # Hanya https (atau http ke localhost untuk uji) supaya SYNC_SECRET tidak pernah terkirim polos lewat internet.
  param([string]$SiteUrl)
  $text = ([string]$SiteUrl).Trim().TrimEnd('/')
  if ($text -notmatch '^[a-zA-Z][a-zA-Z0-9+.-]*://') { $text = 'https://' + $text }
  $uri = $null
  if (-not [Uri]::TryCreate($text, [UriKind]::Absolute, [ref]$uri)) { throw "Alamat situs tidak valid: $SiteUrl" }
  $loopback = @('localhost', '127.0.0.1', '[::1]', '::1')
  if ($uri.Scheme -ne 'https' -and -not ($uri.Scheme -eq 'http' -and ($loopback -contains $uri.Host))) {
    throw 'Alamat situs harus memakai https:// (SYNC_SECRET tidak boleh dikirim tanpa enkripsi).'
  }
  return ($uri.GetLeftPart([UriPartial]::Authority) + $uri.AbsolutePath.TrimEnd('/') + '/api/epic-sync')
}

# ----------------------------------------------------------------------------- Legendary

function Resolve-Legendary {
  param([string]$Explicit, $Cfg)
  $tries = @()
  if ($Explicit) { $tries += $Explicit }
  if ($env:EPIC_SYNC_LEGENDARY) { $tries += $env:EPIC_SYNC_LEGENDARY }
  $saved = Get-Val $Cfg 'legendary'
  if ($saved) { $tries += [string]$saved }
  $tries += 'legendary'

  foreach ($t in $tries) {
    if (Test-Path -LiteralPath $t -PathType Leaf) { return (Resolve-Path -LiteralPath $t).Path }
    $cmd = Get-Command $t -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
  }

  if ($IsWin) {
    $globs = @(
      (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python3*\Scripts\legendary.exe'),
      (Join-Path $env:APPDATA 'Python\Python3*\Scripts\legendary.exe'),
      (Join-Path $env:USERPROFILE 'legendary\legendary.exe'),
      (Join-Path $env:USERPROFILE 'Downloads\legendary.exe')
    )
    foreach ($g in $globs) {
      $hit = Get-ChildItem -Path $g -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($hit) { return $hit.FullName }
    }
  }
  return $null
}

function Invoke-Native {
  # Jalankan program, tangkap stdout dan stderr TERPISAH (stdout dipakai sebagai JSON).
  param([string]$Exe, [string[]]$Arguments, [int]$TimeoutSec)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Exe
  $psi.Arguments = ($Arguments -join ' ')
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [Text.Encoding]::UTF8
  $psi.EnvironmentVariables['PYTHONUTF8'] = '1'
  $psi.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'

  $p = [System.Diagnostics.Process]::Start($psi)
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  if (-not $p.WaitForExit($TimeoutSec * 1000)) {
    try { $p.Kill() } catch { }
    throw "Legendary tidak selesai dalam $TimeoutSec detik dan dihentikan."
  }
  $p.WaitForExit()
  return [pscustomobject]@{ ExitCode = $p.ExitCode; Stdout = $outTask.Result; Stderr = $errTask.Result }
}

function Get-LegendaryJson {
  param([string]$Exe, [bool]$ThirdParty)
  $legArgs = @('list', '--json')
  if ($ThirdParty) { $legArgs += '--third-party' }

  Write-Log ("Menjalankan: legendary " + ($legArgs -join ' '))
  $r = Invoke-Native -Exe $Exe -Arguments $legArgs -TimeoutSec $LegendaryTimeoutSec

  # Legendary lama mungkin belum mengenal --third-party: ulangi tanpa opsi itu.
  if ($r.ExitCode -ne 0 -and $ThirdParty -and ($r.Stderr -match '(?i)unrecognized arguments|invalid choice|no such option')) {
    Write-Log 'Legendary ini belum mengenal --third-party; mengulang tanpa opsi itu (game EA/Ubisoft tidak ikut).' 'WARN'
    $r = Invoke-Native -Exe $Exe -Arguments @('list', '--json') -TimeoutSec $LegendaryTimeoutSec
  }

  if ($r.ExitCode -ne 0) {
    $tail = (($r.Stderr -split "`r?`n") | Where-Object { $_.Trim() } | Select-Object -Last 4) -join ' | '
    $hint = ''
    if ($r.Stderr -match '(?i)login|log in|logged|auth|credential|token|expired|unauthori') {
      $hint = ' Login Epic belum ada atau kedaluwarsa. Jalankan: legendary auth'
    }
    throw ("Legendary gagal (kode {0}).{1} Detail: {2}" -f $r.ExitCode, $hint, $tail)
  }
  return $r.Stdout
}

function ConvertFrom-JsonLarge {
  # Windows PowerShell 5.1: ConvertFrom-Json gagal untuk teks > 2 MB (daftar Legendary lengkap bisa lebih besar).
  param([string]$Text)
  if ($PSVersionTable.PSVersion.Major -ge 6) {
    return , @(ConvertFrom-Json -InputObject $Text -AsHashtable)
  }
  try {
    Add-Type -AssemblyName System.Web.Extensions
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $ser.RecursionLimit = 200
    return , @($ser.DeserializeObject($Text))
  } catch {
    return , @(ConvertFrom-Json -InputObject $Text)
  }
}

function Read-JsonFromOutput {
  # Biasanya seluruh keluaran adalah JSON. Bila ada baris log di sekitarnya (mis. "[cli] INFO: ..."),
  # cari awal "[ {" / "[]" lalu coba beberapa akhir "]" dari belakang sampai berhasil di-parse.
  param([string]$Text)
  $trim = $Text.Trim()
  try { return (ConvertFrom-JsonLarge $trim) } catch { }

  $m = [regex]::Match($trim, '\[\s*(\{|\])')
  if (-not $m.Success) { throw 'Keluaran Legendary bukan JSON daftar game.' }
  $start = $m.Index
  $end = $trim.LastIndexOf(']')
  $tries = 0
  while ($end -gt $start -and $tries -lt 25) {
    try { return (ConvertFrom-JsonLarge $trim.Substring($start, $end - $start + 1)) } catch { }
    $end = $trim.LastIndexOf(']', $end - 1)
    $tries++
  }
  throw 'Keluaran Legendary bukan JSON daftar game yang valid.'
}

function Get-ItemList {
  param($Parsed)
  $items = @($Parsed)
  if ($items.Count -eq 1) {
    $only = $items[0]
    if ($only -is [System.Collections.IDictionary] -or $only -is [pscustomobject]) {
      foreach ($key in @('library', 'games')) {
        $inner = Get-Val $only $key
        if ($inner -is [System.Collections.IEnumerable] -and $inner -isnot [string]) { return @($inner) }
      }
    }
  }
  return $items
}

function ConvertTo-EpicEntries {
  param($Items)
  $entries = New-Object System.Collections.ArrayList
  $seen = @{}
  $skipped = New-Object System.Collections.ArrayList
  $dlc = 0
  $noTitle = 0

  foreach ($item in $Items) {
    if ($null -eq $item) { continue }
    $meta = Get-Val $item 'metadata'

    $mainGame = Get-Val $meta 'mainGameItem'
    if ($mainGame) { $dlc++; continue }

    $title = Get-Val $item 'app_title'
    if (-not $title) { $title = Get-Val $meta 'title' }
    if (-not $title) { $title = Get-Val $item 'title' }
    $title = ([string]$title).Trim()

    if (-not $title -or $title -match '^[0-9a-fA-F]{24,}$') { $noTitle++; continue }
    if ($title -match $NonGameRegex) { [void]$skipped.Add($title); continue }

    $key = $title.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true

    $publisher = Get-Val $meta 'developer'
    if (-not $publisher) { $publisher = Get-Val $item 'developer' }
    if (-not $publisher) { $publisher = Get-Val $item 'publisher' }

    [void]$entries.Add([pscustomobject]@{ title = $title; publisher = ([string]$publisher).Trim() })
  }

  return [pscustomobject]@{
    Entries = @($entries)
    SkippedNonGame = @($skipped)
    SkippedDlc = $dlc
    SkippedNoTitle = $noTitle
  }
}

# ----------------------------------------------------------------------------- kirim ke server

function Send-Games {
  # Satu permintaan POST. Tidak melempar error: hasilnya { Ok, Status, Message, Data }.
  param([string]$Endpoint, [string]$SecretText, $Games)

  $list = @($Games | ForEach-Object { @{ title = [string]$_.title; publisher = [string]$_.publisher } })
  $json = ConvertTo-Json -InputObject @{ games = $list } -Depth 4 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)   # PS 5.1 salah mengkodekan non-ASCII bila body berupa string

  try {
    $resp = Invoke-WebRequest -Uri $Endpoint -Method Post -UseBasicParsing -TimeoutSec 60 `
      -Headers @{ Authorization = "Bearer $SecretText" } `
      -ContentType 'application/json; charset=utf-8' -Body $bytes
    $data = $null
    try { $data = $resp.Content | ConvertFrom-Json } catch { }
    if ($null -eq $data -or $null -eq (Get-Val $data 'ok')) {
      return [pscustomobject]@{ Ok = $false; Status = [int]$resp.StatusCode; Message = 'Balasan server bukan JSON yang dikenali (periksa alamat situs).'; Data = $null }
    }
    return [pscustomobject]@{ Ok = $true; Status = [int]$resp.StatusCode; Message = ''; Data = $data }
  } catch {
    $status = 0
    $message = $_.Exception.Message
    try { if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode } } catch { }
    try {
      if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
        $err = Get-Val ($_.ErrorDetails.Message | ConvertFrom-Json) 'error'
        if ($err) { $message = [string]$err }
      }
    } catch { }
    return [pscustomobject]@{ Ok = $false; Status = $status; Message = $message; Data = $null }
  }
}

function Send-WithRetry {
  param([string]$Endpoint, [string]$SecretText, $Games)
  $delays = @(2, 6)
  if ($env:EPIC_SYNC_RETRY_DELAY -ne $null -and $env:EPIC_SYNC_RETRY_DELAY -ne '') { $delays = @([int]$env:EPIC_SYNC_RETRY_DELAY, [int]$env:EPIC_SYNC_RETRY_DELAY) }

  for ($attempt = 0; $attempt -le $delays.Count; $attempt++) {
    $r = Send-Games -Endpoint $Endpoint -SecretText $SecretText -Games $Games
    if ($r.Ok) { return $r }
    # 401/403/404/413 dll. tidak akan membaik dengan mengulang. Yang layak diulang: jaringan, 408, 409, 429, 5xx.
    $retryable = ($r.Status -eq 0 -or $r.Status -eq 408 -or $r.Status -eq 409 -or $r.Status -eq 429 -or $r.Status -ge 500)
    if (-not $retryable -or $attempt -ge $delays.Count) { return $r }
    Write-Log ("Gagal sementara ({0}: {1}). Mengulang dalam {2} detik..." -f $r.Status, $r.Message, $delays[$attempt]) 'WARN'
    Start-Sleep -Seconds $delays[$attempt]
  }
}

function Get-FailureText {
  param($Result)
  switch ($Result.Status) {
    401 { return 'Ditolak server (401): SYNC_SECRET salah, atau SYNC_SECRET belum diisi di Vercel / belum Redeploy.' }
    404 { return 'Endpoint tidak ditemukan (404): periksa alamat situs, atau deploy terbaru belum aktif.' }
    405 { return 'Metode ditolak (405): alamat situs kemungkinan salah.' }
    0   { return ('Tidak bisa terhubung ke situs: ' + $Result.Message) }
    default { return ("Server menolak ({0}): {1}" -f $Result.Status, $Result.Message) }
  }
}

# ----------------------------------------------------------------------------- alur utama

function Invoke-Sync {
  $cfg = Read-Config

  $endpoint = $null
  $secretText = $null
  if (-not $DryRun) {
    $siteUrl = $env:EPIC_SYNC_URL
    if (-not $siteUrl) { $siteUrl = Get-Val $cfg 'url' }
    $secretText = Get-SyncSecret $cfg
    if (-not $siteUrl -or -not $secretText) {
      Write-Log 'Belum disetel. Jalankan: powershell -NoProfile -ExecutionPolicy Bypass -File "<path skrip ini>" -Setup' 'ERROR'
      return 1
    }
    $endpoint = Resolve-Endpoint $siteUrl
  }

  # 1) Ambil daftar game
  if ($JsonFile) {
    if (-not (Test-Path -LiteralPath $JsonFile)) { throw "File tidak ditemukan: $JsonFile" }
    Write-Log "Membaca daftar dari file: $JsonFile"
    $rawText = Get-Content -LiteralPath $JsonFile -Raw -Encoding UTF8
  } else {
    $exe = Resolve-Legendary -Explicit $Legendary -Cfg $cfg
    if (-not $exe) {
      Write-Log 'Legendary tidak ditemukan. Pasang: "pip install legendary-gl" (butuh Python 3.10+) atau unduh legendary.exe dari https://github.com/legendary-gl/legendary/releases lalu taruh di folder PATH. Setelah itu jalankan: legendary auth' 'ERROR'
      return 1
    }
    $rawText = Get-LegendaryJson -Exe $exe -ThirdParty (-not $NoThirdParty)
  }

  $parsed = Read-JsonFromOutput $rawText
  $conv = ConvertTo-EpicEntries (Get-ItemList $parsed)
  $entries = $conv.Entries

  Write-Log ("Terbaca {0} game (dilewati: {1} DLC, {2} bukan game, {3} tanpa judul)." -f $entries.Count, $conv.SkippedDlc, $conv.SkippedNonGame.Count, $conv.SkippedNoTitle)
  if ($conv.SkippedNonGame.Count -gt 0) {
    Write-Log ('Dilewati karena terlihat bukan game: ' + ($conv.SkippedNonGame -join '; ')) 'WARN'
  }

  if ($entries.Count -eq 0) {
    # Jangan mengirim daftar kosong: hampir pasti login Legendary bermasalah, bukan library yang kosong.
    Write-Log 'Tidak ada game yang terbaca. Periksa login: legendary auth' 'ERROR'
    return 1
  }

  if ($DryRun) {
    try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
    foreach ($e in ($entries | Sort-Object title)) { Write-Host ('  ' + $e.title) }
    Write-Log "Dry run: $($entries.Count) game akan dikirim. Tidak ada yang dikirim."
    return 0
  }

  # 2) Kirim (potongan <= $ChunkSize)
  $added = 0
  $total = 0
  for ($i = 0; $i -lt $entries.Count; $i += $ChunkSize) {
    $end = [Math]::Min($i + $ChunkSize, $entries.Count) - 1
    $chunk = @($entries[$i..$end])
    $r = Send-WithRetry -Endpoint $endpoint -SecretText $secretText -Games $chunk
    if (-not $r.Ok) {
      Write-Log (Get-FailureText $r) 'ERROR'
      return 1
    }
    $addedNow = Get-Val $r.Data 'added'
    $totalNow = Get-Val $r.Data 'total'
    if ($addedNow) { $added += [int]$addedNow }
    if ($totalNow) { $total = [int]$totalNow }
  }

  Write-Log ("Selesai: {0} game dikirim, {1} baru ditambahkan, total di cloud sekarang {2}." -f $entries.Count, $added, $total)
  return 0
}

function Get-TaskXml {
  param([string]$ScriptPath, [string]$StartAt, [int]$Hours, [string]$UserId, [datetime]$Today)
  $esc = { param($s) [Security.SecurityElement]::Escape($s) }
  $time = [datetime]::ParseExact($StartAt, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture)
  $start = $Today.Date.Add($time.TimeOfDay).ToString('yyyy-MM-ddTHH:mm:ss')
  $taskArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ScriptPath + '"'

  $repeat = ''
  if ($Hours -ge 1 -and $Hours -lt 24) {
    $repeat = "<Repetition><Interval>PT${Hours}H</Interval><Duration>P1D</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>"
  }

  return @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Sinkron library Epic Games ke Game Library Hub (hanya menambah game baru).</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$(& $esc $UserId)</UserId>
      <Delay>PT2M</Delay>
    </LogonTrigger>
    <CalendarTrigger>
      <StartBoundary>$start</StartBoundary>
      <Enabled>true</Enabled>
      $repeat
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$(& $esc $UserId)</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT30M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>$(& $esc $taskArgs)</Arguments>
    </Exec>
  </Actions>
</Task>
"@
}

function Register-SyncTask {
  param([string]$ScriptPath)
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $xml = Get-TaskXml -ScriptPath $ScriptPath -StartAt $At -Hours $EveryHours -UserId $user -Today (Get-Date)
  try {
    Register-ScheduledTask -TaskName $TaskName -Xml $xml -Force | Out-Null
    Write-Log ("Tugas terjadwal '{0}' dipasang: tiap hari {1}{2}, saat login Windows, dan menyusul bila PC sempat mati." -f $TaskName, $At, $(if ($EveryHours -ge 1 -and $EveryHours -lt 24) { ", diulang tiap $EveryHours jam" } else { '' }))
    return $true
  } catch {
    Write-Log ("Gagal memasang tugas terjadwal lewat XML: " + $_.Exception.Message) 'WARN'
  }
  try {
    $tr = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ScriptPath + '"'
    & schtasks.exe /Create /TN $TaskName /TR $tr /SC DAILY /ST $At /F | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Write-Log "Tugas terjadwal dipasang dengan cara sederhana (harian jam $At)."
      return $true
    }
  } catch { }
  Write-Log ('Tugas terjadwal GAGAL dipasang. Buat manual di Task Scheduler: Program = powershell.exe, Argumen = -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ScriptPath + '"') 'ERROR'
  return $false
}

function Invoke-Setup {
  Start-Log
  Write-Log 'Setup sinkron Epic otomatis.'
  $cfg = Read-Config

  $exe = $null
  if (-not $JsonFile) {
    $exe = Resolve-Legendary -Explicit $Legendary -Cfg $cfg
    if (-not $exe) {
      Write-Log 'Legendary tidak ditemukan. Pasang: "pip install legendary-gl" (butuh Python 3.10+) atau unduh legendary.exe dari https://github.com/legendary-gl/legendary/releases lalu taruh di folder PATH. Lalu jalankan "legendary auth" dan ulangi -Setup.' 'ERROR'
      return 1
    }
    Write-Log "Legendary: $exe"
  }

  $siteUrl = $Url
  if (-not $siteUrl) { $siteUrl = $env:EPIC_SYNC_URL }
  if (-not $siteUrl) { $siteUrl = Read-Host 'Alamat situs (contoh: https://epic-steam.vercel.app)' }
  $endpoint = Resolve-Endpoint $siteUrl

  if ($env:EPIC_SYNC_SECRET) {
    $secure = ConvertTo-SecureString -String $env:EPIC_SYNC_SECRET -AsPlainText -Force
  } else {
    $secure = Read-Host 'SYNC_SECRET (ketik di sini; tidak ditampilkan)' -AsSecureString
  }
  $secretText = ConvertTo-PlainText $secure
  if (-not $secretText) { Write-Log 'SYNC_SECRET kosong.' 'ERROR'; return 1 }

  # Uji koneksi + rahasia dengan permintaan kosong (tidak menambah game apa pun).
  $test = Send-WithRetry -Endpoint $endpoint -SecretText $secretText -Games @()
  if (-not $test.Ok) {
    Write-Log (Get-FailureText $test) 'ERROR'
    return 1
  }
  Write-Log 'Koneksi ke situs dan SYNC_SECRET valid.'

  Save-Config -SiteUrl $siteUrl.Trim() -Secret $secure -LegendaryPath $exe
  Write-Log ('Konfigurasi disimpan di ' + (Get-HomeDir) + $(if ($IsWin) { ' (rahasia dienkripsi DPAPI).' } else { '.' }))

  # Salin skrip ke lokasi tetap supaya tugas terjadwal tidak putus bila folder unduhan dipindah/dihapus.
  $dest = Join-Path (Get-HomeDir) 'epic-sync.ps1'
  if ($PSCommandPath -and ((Resolve-Path -LiteralPath $PSCommandPath).Path -ne $dest)) {
    Copy-Item -LiteralPath $PSCommandPath -Destination $dest -Force
  }

  $code = 1
  try { $code = Invoke-Sync } catch { Write-Log $_.Exception.Message 'ERROR' }
  if ($code -ne 0) {
    Write-Log 'Sinkron pertama gagal, jadi jadwal otomatis TIDAK dipasang. Perbaiki masalahnya lalu jalankan -Setup lagi.' 'ERROR'
    return 1
  }

  if ($NoTask) {
    Write-Log 'Selesai (tanpa tugas terjadwal, sesuai -NoTask).'
  } elseif (-not $IsWin) {
    Write-Log 'Bukan Windows: tugas terjadwal dilewati. Jadwalkan sendiri dengan cron/launchd.' 'WARN'
  } else {
    if (-not (Register-SyncTask -ScriptPath $dest)) { return 1 }
  }
  return 0
}

function Invoke-Uninstall {
  if ($IsWin) {
    try {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
      Write-Host "Tugas terjadwal '$TaskName' dihapus."
    } catch {
      Write-Host "Tugas terjadwal '$TaskName' tidak ditemukan (sudah terhapus)."
    }
  }
  $dir = Get-HomeDir
  if (Test-Path -LiteralPath $dir) {
    Remove-Item -LiteralPath $dir -Recurse -Force
    Write-Host "Konfigurasi dan log dihapus: $dir"
  }
  Write-Host 'Game yang sudah terkirim tetap ada di cloud. Login Legendary tidak diubah.'
  return 0
}

# Dot-source (untuk uji fungsi) tidak menjalankan apa pun.
if ($MyInvocation.InvocationName -eq '.') { return }

$exitCode = 1
try {
  if ($Uninstall) {
    $exitCode = Invoke-Uninstall
  } elseif ($Setup) {
    $exitCode = Invoke-Setup
  } else {
    if (-not $DryRun) { Start-Log }
    $exitCode = Invoke-Sync
  }
} catch {
  Write-Log $_.Exception.Message 'ERROR'
  $exitCode = 1
}
exit $exitCode
