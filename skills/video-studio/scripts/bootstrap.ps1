<#
.SYNOPSIS
  Video Studio bootstrap for Windows. Makes sure Node.js 22+ is available, then runs
  `node studio.mjs setup`, which installs FFmpeg, HyperFrames and its headless Chrome.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File bootstrap.ps1             # core tools
  powershell -ExecutionPolicy Bypass -File bootstrap.ps1 -Full       # + local AI voice (Kokoro) and captions
  powershell -ExecutionPolicy Bypass -File bootstrap.ps1 -PlanOnly   # only show what would be installed
#>
[CmdletBinding()]
param(
  [switch]$Full,
  [switch]$PlanOnly,
  [string]$With = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$studio = Join-Path $here 'studio.mjs'
$vsHome = if ($env:VIDEO_STUDIO_HOME) { $env:VIDEO_STUDIO_HOME } else { Join-Path $env:USERPROFILE '.video-studio' }

# Behind a proxy (HTTPS_PROXY) Node.js must be 22.21 or 24.5: older ones cannot use one, or only for some downloads.
$need = if ($env:HTTPS_PROXY -or $env:HTTP_PROXY) { '22.21+ or 24.5+' } else { '22+' }
function Get-NodeVersion {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return 'none' }
  try { $v = & $cmd.Source --version } catch { return 'none' }
  if ("$v" -match '^v\d+\.\d+\.') { return "$v" }
  return 'none'
}
function Test-Node {
  if ((Get-NodeVersion) -notmatch '^v(\d+)\.(\d+)\.') { return $false }
  $a = [int]$Matches[1]; $b = [int]$Matches[2]
  if ($need -eq '22+') { return $a -ge 22 }
  return ($a -gt 24) -or ($a -eq 24 -and $b -ge 5) -or ($a -eq 22 -and $b -ge 21)
}

function Update-SessionPath {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = (@($env:Path, $machine, $user) | Where-Object { $_ }) -join ';'
}

# Official Node.js 24 from nodejs.org, checked against SHASUMS256.txt, unpacked into ~/.video-studio/node.
# No admin rights needed, and nothing else on the computer changes.
function Install-NodePrivate {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $base = if ($env:STUDIO_NODE_MIRROR) { $env:STUDIO_NODE_MIRROR } else { 'https://nodejs.org/dist/latest-v24.x' }
  $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
  $line = ($sums -split "`n") | Where-Object { $_ -match "node-v[\d.]+-win-$arch\.zip\s*$" } | Select-Object -First 1
  if (-not $line) { throw "No Node.js build found for win-$arch." }
  $parts = $line.Trim() -split '\s+'
  $hash = $parts[0]; $file = $parts[1]
  $tmp = Join-Path $env:TEMP $file
  Write-Host "  downloading $file"
  Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $tmp
  if ((Get-FileHash $tmp -Algorithm SHA256).Hash.ToLower() -ne $hash.ToLower()) {
    Remove-Item $tmp -Force
    throw 'The Node.js download did not match its checksum. Try again later.'
  }
  New-Item -ItemType Directory -Force $vsHome | Out-Null
  $dest = Join-Path $vsHome 'node'
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'      # much faster than Expand-Archive; part of Windows since 2018
  $code = 1
  if (Test-Path $tar) { & $tar -xf $tmp -C $vsHome; $code = $LASTEXITCODE }
  if ($code -ne 0) { Expand-Archive $tmp -DestinationPath $vsHome -Force }
  Rename-Item (Join-Path $vsHome ($file -replace '\.zip$', '')) 'node'
  Remove-Item $tmp -Force
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (($userPath -split ';') -contains $dest)) {
    [Environment]::SetEnvironmentVariable('Path', (@($dest, $userPath) | Where-Object { $_ }) -join ';', 'User')
    Write-Host "  added $dest to your user PATH (new terminals will see it)"
  }
  $env:Path = "$dest;$env:Path"
}

Write-Host 'Video Studio bootstrap (Windows)'
if (-not (Test-Path $studio)) { throw "studio.mjs not found next to this script ($here)." }

$fresh = $false
if (-not (Test-Node)) {
  $found = Get-NodeVersion
  if ($PlanOnly) {
    Write-Host "  Node.js $need is needed (found: $found); it would be installed first."
    Write-Host '  Run again without -PlanOnly to install everything.'
    exit 0
  }
  Write-Host "> Installing Node.js (found: $found)"
  $fresh = $true
  try { Install-NodePrivate } catch { Write-Host "  $($_.Exception.Message)" }
  $ok = Test-Node
  if (-not $ok -and (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host '  that did not work; trying winget (Windows may ask for permission)'
    & winget install --id OpenJS.NodeJS.LTS -e --source winget --silent --accept-source-agreements --accept-package-agreements --disable-interactivity | Out-Host
    Update-SessionPath
    $ok = Test-Node
  }
  if (-not $ok) { throw "Node.js $need could not be installed. Install it from https://nodejs.org, then run this again." }
}
Write-Host ("  node " + (& node --version))
if ($fresh) { Write-Host ('  Programs that are already open do not know it yet. There, write this instead of "node": ' + @(Get-Command node)[0].Source) }

$setupArgs = @($studio, 'setup', '--profile', $(if ($Full) { 'full' } else { 'core' }))
if ($With) { $setupArgs += @('--with', $With) }
if (-not $PlanOnly) { $setupArgs += '--yes' }
& node @setupArgs
exit $LASTEXITCODE
