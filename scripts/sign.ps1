# PowerShell 7 on Windows. Keep the signing secret outside the release tree.
param([switch]$Initialize,[switch]$Suite)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows DPAPI and PowerShell 7 are required.' }
$project = Split-Path -Parent $PSScriptRoot
$folder = Join-Path $env:USERPROFILE '.korvi'
$path = Join-Path $folder 'release-p256-v1.dpapi'
# Existing maintainers can keep using their protected signing identity.
$legacy = Join-Path $env:USERPROFILE '.fg-ff-extractor/release-p256-v1.dpapi'
if (!$Initialize -and !(Test-Path -LiteralPath $path) -and (Test-Path -LiteralPath $legacy)) { $path = $legacy }
$pin = Join-Path $project 'src/update/publickey.js'
$signer = [Security.Cryptography.ECDsa]::Create([Security.Cryptography.ECCurve+NamedCurves]::nistP256)
try {
  if ($Initialize) {
    if ((Test-Path -LiteralPath $path) -or (Test-Path -LiteralPath $pin)) {
      throw 'Existing signing identity detected. Refusing to replace the key or trust anchor.'
    }
    [void][IO.Directory]::CreateDirectory($folder)
    $plain = $signer.ExportPkcs8PrivateKey()
    $protected = [Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser')
    $stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try { $stream.Write($protected,0,$protected.Length) } finally { $stream.Dispose() }
    $public = [Convert]::ToBase64String($signer.ExportSubjectPublicKeyInfo())
    [IO.File]::WriteAllText($pin, ('export const publicKey="' + $public + '";' + [char]10))
    Write-Output 'Created the Windows user signing key and the extension verification key.'
    return
  }
  $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($path), $null, 'CurrentUser')
  $read = 0
  $signer.ImportPkcs8PrivateKey($plain, [ref]$read)
  $public = [Convert]::ToBase64String($signer.ExportSubjectPublicKeyInfo())
  if ([IO.File]::ReadAllText($pin).Trim() -cne ('export const publicKey="' + $public + '";')) {
    throw 'This signing identity does not match the extension verification key.'
  }
  $manifest = Get-Content -LiteralPath (Join-Path $project 'manifest.json') -Raw | ConvertFrom-Json
  $version = $manifest.version
  if ($version -notmatch '^\d+(\.\d+){1,3}$') { throw 'Invalid version.' }
  if ($manifest.version_name -cne $version) { throw 'Release labels differ.' }
  $zip = Join-Path $project "dist/Korvi-v$version.zip"
  $artifacts = @($zip)
  if ($Suite) {
    $v = $version
    $artifacts += @((Join-Path $project "dist/Korvi-Manager-v$v-setup.exe"), (Join-Path $project "dist/Korvi-Suite-v$v.zip"))
  }
  foreach ($zip in $artifacts) {
    $bytes = [IO.File]::ReadAllBytes($zip)
    $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
    if ($hash -ne (Get-Content -LiteralPath "$zip.sha256" -Raw).Split(' ')[0]) { throw 'Archive digest mismatch.' }
    $format = [Security.Cryptography.DSASignatureFormat]::IeeeP1363FixedFieldConcatenation
    $signature = $signer.SignData($bytes,[Security.Cryptography.HashAlgorithmName]::SHA256,$format)
    if (!$signer.VerifyData($bytes,$signature,[Security.Cryptography.HashAlgorithmName]::SHA256,$format)) {
      throw 'Signature self-check failed.'
    }
    [IO.File]::WriteAllBytes("$zip.sig",$signature)
    Write-Output "Signed $zip.sig"
  }
} finally {
  if ($plain) { [Array]::Clear($plain,0,$plain.Length) }
  $signer.Dispose()
}
