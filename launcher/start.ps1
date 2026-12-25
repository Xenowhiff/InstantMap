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

# ---------- 3. serve files ----------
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
      $file = [IO.Path]::GetFullPath((Join-Path $Root $path.TrimStart('/')))
      if (-not $file.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) -or $file.StartsWith($launcherDir, [StringComparison]::OrdinalIgnoreCase) -or $file.Substring($Root.Length) -match '(^|\\)\.' -or -not (Test-Path -LiteralPath $file -PathType Leaf)) { # never serve .git and other dot-folders
        $res.StatusCode = 404; $bytes = [Text.Encoding]::UTF8.GetBytes('Not found')
      } else {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ext = [IO.Path]::GetExtension($file).ToLower()
        $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      }
      $res.Headers['Cache-Control'] = 'no-store'
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch { } finally { try { $res.Close() } catch { } }
  }
} finally {
  $listener.Stop()
}
