# InstantMap launcher for Windows.
# Serves the app on http://localhost:<port>, opens a free Cloudflare quick tunnel to it,
# and opens the GM's browser. Players join through the Cloudflare link.
param([switch]$NoTunnel, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Root = (Split-Path -Parent $PSScriptRoot).TrimEnd('\') + '\'
$Bin = Join-Path $PSScriptRoot 'bin'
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

# ---------- 2. Cloudflare tunnel ----------
$tunnel = $null; $cf = $null
function Get-Cloudflared {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $exe = Join-Path $Bin 'cloudflared.exe'
  if (Test-Path $exe) { return $exe }
  New-Item -ItemType Directory -Force -Path $Bin | Out-Null
  $arch = if ([Environment]::Is64BitOperatingSystem) { 'amd64' } else { '386' }
  $url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-$arch.exe"
  Say '  First run: downloading Cloudflare Tunnel (cloudflared.exe, about 60 MB)...' Yellow
  Say "  from $url" DarkGray
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $url -OutFile "$exe.part" -UseBasicParsing
  Move-Item "$exe.part" $exe -Force
  return $exe
}
function Read-Shared($path) {
  try {
    $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
    $sr = New-Object IO.StreamReader($fs); $t = $sr.ReadToEnd(); $sr.Close(); return $t
  } catch { return '' }
}

if (-not $NoTunnel) {
  try {
    $exe = Get-Cloudflared
    $log = Join-Path $env:TEMP "instantmap-tunnel-$port.log"
    Remove-Item "$log*" -ErrorAction SilentlyContinue
    # -NoNewWindow: cloudflared shares this console, so closing the window also stops the tunnel.
    $cf = Start-Process -FilePath $exe -NoNewWindow -PassThru `
      -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://localhost:$port", '--http-host-header', "localhost:$port", '--logfile', "`"$log`"") `
      -RedirectStandardError "$log.err" -RedirectStandardOutput "$log.out"
    Say '  ...starting the Cloudflare link' DarkGray
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (-not $tunnel -and $sw.Elapsed.TotalSeconds -lt 60 -and -not $cf.HasExited) {
      Start-Sleep -Milliseconds 500
      $text = (Read-Shared $log) + (Read-Shared "$log.err")
      $m = [regex]::Match($text, 'https://[a-z0-9-]+\.trycloudflare\.com')
      if ($m.Success) { $tunnel = $m.Value + '/' }
    }
  } catch { Say "  Cloudflare problem: $($_.Exception.Message)" Red }
  if ($tunnel) {
    Say "  [ok] Cloudflare link: $tunnel" Green
    Say '       (The app copies the full invite link for you. It may take ~30 seconds to start working.)' DarkGray
  } else {
    Say '  [!!] Could not create the Cloudflare link. Players on other networks will not be able to join.' Red
    Say '       Check your internet connection and run Start InstantMap again.' DarkGray
  }
}

# ---------- 3. open the GM's browser ----------
if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }
Say ''
Say '  Your browser should open now. Drop a battle map in, then send players the invite link.' White
Say ''

# ---------- 4. serve files ----------
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'
  '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'
}
$tunnelJson = [Text.Encoding]::UTF8.GetBytes((@{ url = $tunnel } | ConvertTo-Json -Compress))
$launcherDir = $PSScriptRoot.TrimEnd('\') + '\'

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.AsyncWaitHandle.WaitOne(500)) { } # lets Ctrl+C through
    $ctx = $task.GetAwaiter().GetResult()
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($path -eq '/tunnel.json') { $bytes = $tunnelJson; $res.ContentType = 'application/json' }
      else {
        if ($path -eq '/') { $path = '/index.html' }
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
  if ($cf -and -not $cf.HasExited) { Stop-Process -Id $cf.Id -Force -ErrorAction SilentlyContinue }
}
