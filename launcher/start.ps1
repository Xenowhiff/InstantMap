# InstantMap launcher for Windows.
# Serves the app on http://localhost:<port> and opens the GM's browser.
# Players join through the InstantMap website (see SITE in js/ui.js), so no tunnel is needed.
param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Root = (Split-Path -Parent $PSScriptRoot).TrimEnd('\') + '\'
$Host.UI.RawUI.WindowTitle = 'InstantMap (keep this window open while you play)'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

Say ''
Say '  InstantMap' Cyan
Say '  Keep this window open while you play. Close it to end the game.' DarkGray
Say ''

# ---------- 1. local web server ----------
$listener = $null; $port = 0
foreach ($p in 3000..3030) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    $l.Start(); $listener = $l; $port = $p; break
  } catch { }
}
if (-not $listener) { Say '  Could not start the web server (ports 3000-3030 are busy).' Red; exit 1 }
Say "  [ok] Game server running at http://localhost:$port" Green

# ---------- 2. open the GM's browser ----------
if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }
Say ''
Say '  Your browser should open now. Drop a battle map in, then send players the invite link.' White
Say ''

# ---------- 3. update (the GM's "Update to latest version" button) ----------
function Update-App {
  if (Test-Path -LiteralPath (Join-Path $Root '.git')) { throw 'this is the development folder, so it is not updated from a release.' }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $tmp = Join-Path $env:TEMP ('instantmap-update-' + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Say '  Downloading the latest version...' DarkGray
    $zip = Join-Path $tmp 'InstantMap.zip'
    Invoke-WebRequest -Uri 'https://github.com/Xenowhiff/InstantMap/releases/latest/download/InstantMap.zip' -OutFile $zip -UseBasicParsing
    Expand-Archive -LiteralPath $zip -DestinationPath $tmp
    $new = (Join-Path $tmp 'InstantMap') + '\'
    if (-not (Test-Path -LiteralPath ($new + 'index.html')) -or -not (Test-Path -LiteralPath ($new + 'js\main.js'))) { throw 'the download was incomplete.' }
    foreach ($f in Get-ChildItem -LiteralPath $new -Recurse -File) {
      $to = Join-Path $Root $f.FullName.Substring((Get-Item -LiteralPath $new).FullName.TrimEnd('\').Length + 1)
      # leave unchanged files alone: Windows is still reading the .bat that started this window
      if ((Test-Path -LiteralPath $to) -and (Get-FileHash -LiteralPath $to).Hash -eq (Get-FileHash -LiteralPath $f.FullName).Hash) { continue }
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
      Copy-Item -LiteralPath $f.FullName -Destination $to -Force
    }
    Say '  [ok] Updated to the latest version' Green
  } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# ---------- 4. serve files ----------
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'
  '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'
}
$launcherDir = $PSScriptRoot.TrimEnd('\') + '\'

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.AsyncWaitHandle.WaitOne(500)) { } # lets Ctrl+C through
    $ctx = $task.GetAwaiter().GetResult()
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($path -eq '/') { $path = '/index.html' }
      if ($path -eq '/update') {
        $res.ContentType = 'text/plain; charset=utf-8'
        # the custom header keeps other websites from triggering this
        if ($ctx.Request.HttpMethod -ne 'POST' -or $ctx.Request.Headers['X-InstantMap'] -ne '1') { $res.StatusCode = 403; $msg = 'Not allowed' }
        else { try { Update-App; $msg = 'ok' } catch { $res.StatusCode = 500; $msg = $_.Exception.Message; Say "  Update failed: $msg" Red } }
        $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
      } else {
        $file = [IO.Path]::GetFullPath((Join-Path $Root $path.TrimStart('/')))
        if (-not $file.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) -or $file.StartsWith($launcherDir, [StringComparison]::OrdinalIgnoreCase) -or $file.Substring($Root.Length) -match '(^|\\)\.' -or -not (Test-Path -LiteralPath $file -PathType Leaf)) { # never serve .git and other dot-folders
          $res.StatusCode = 404; $bytes = [Text.Encoding]::UTF8.GetBytes('Not found')
        } else {
          $bytes = [IO.File]::ReadAllBytes($file)
          $ext = [IO.Path]::GetExtension($file).ToLower()
          $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        }
      }
      $res.Headers['Cache-Control'] = 'no-store'
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch { } finally { try { $res.Close() } catch { } }
  }
} finally {
  $listener.Stop()
}
