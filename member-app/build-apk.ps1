# Builds the Android app and copies the APKs to gym-app\apk.
# For the online server: .\build-apk.ps1 -Server https://YOUR-WORKER.workers.dev
param([string]$Server = '')
$root = Split-Path $PSScriptRoot
$tmp = Join-Path $root '.tmp'
New-Item -ItemType Directory -Force $tmp, (Join-Path $root 'apk') | Out-Null
# On some Windows laptops Java cannot open its internal socket in the normal temp folder, so it uses this one.
$old = $env:JAVA_TOOL_OPTIONS
$env:JAVA_TOOL_OPTIONS = "`"-Djdk.net.unixdomain.tmpdir=$tmp`""
Push-Location $PSScriptRoot
try {
  $more = @(); if ($Server) { $more = "--dart-define=API_URL=$Server" }
  flutter build apk --release --split-per-abi @more
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
  Copy-Item build\app\outputs\flutter-apk\app-arm64-v8a-release.apk (Join-Path $root 'apk\gym-member.apk')
  Copy-Item build\app\outputs\flutter-apk\app-armeabi-v7a-release.apk (Join-Path $root 'apk\gym-member-older-phones.apk')
} finally { Pop-Location; $env:JAVA_TOOL_OPTIONS = $old }
