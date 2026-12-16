param([switch]$Unsigned)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  if (!$IsWindows) {throw 'Build the suite on Windows x64.'}
  dotnet restore desktop/Korvi.Manager.csproj --locked-mode --source https://api.nuget.org/v3/index.json
  node scripts/build.mjs
  npm run check
  & ./scripts/test-desktop.ps1
  dotnet publish desktop/Korvi.Manager.csproj -c Release --no-restore -p:OutputPath=bin/KorviPublish -p:UseSharedCompilation=false -o dist/desktop -v:q
  $env:KORVI_SDK_HOME=Split-Path -Parent (Get-Command dotnet).Source
  node scripts/suite.mjs
  if (!$Unsigned) {
    & ./scripts/sign.ps1 -Suite
    node scripts/verify.mjs
    node scripts/suite.mjs --verify
  }
} finally {Pop-Location}
