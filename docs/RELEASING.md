# Building and publishing Korvi

Use Windows x64, Node.js 22.15+, PowerShell 7 and the .NET 10 SDK. The 1.0 release uses Node.js 24.20.0 and SDK 10.0.405. Keep the extension manifest key and the allowed native origin synchronized.

## Build from a clean checkout

```powershell
npm run build
npm run check
pwsh -NoProfile -File scripts/suite.ps1 -Unsigned
```

The suite command restores locked dependencies, runs the extension and desktop tests, publishes Korvi Manager as a self-contained EXE and packages the suite with guides and license notices. Use a clean output directory for unsigned builds. Only distribute verified release files.

The extension’s numeric `version` and `version_name` must match the public version, currently `1.0`. Set the manager’s `InformationalVersion` to the same value. Node and .NET use `1.0.0` for package metadata. Use the exact public version prefixed with `v` for the release tag.

## Sign a release

The public P-256 key is pinned in `src/update/publickey.js`. The signing account protects the private key using Windows DPAPI. Keep signing material outside the repository. Retain the existing protected signing identity when upgrading the build tools. Back up the signing profile securely. Losing the key requires an authenticated manual installation or a transition release signed before the key was lost.

Run `npm run suite` in the maintainer’s signing profile. This produces three primary files in `dist`, each with its own `.sha256` and `.sig`.

| File | Purpose |
| --- | --- |
| `Korvi-v1.0.zip` | Deterministic extension archive with `manifest.json` at its root |
| `Korvi-Manager-v1.0-setup.exe` | Windows x64 installer and native messaging host |
| `Korvi-Suite-v1.0.zip` | Installer, extension folder, English, Arabic and French guides, and notices |

Signatures use ECDSA P-256, SHA-256 and the 64-byte IEEE P1363 format. The build checks exact bytes, SHA-256, signatures and rejection of modified bytes. Use `npm run sign` and `npm run verify` for the extension alone. See [Verify a download](GUIDE.md#verify-a-download) for independent verification.

## Publish the reviewed tag

1. Review the source, inventory, permissions and [test coverage](TESTING.md). Confirm the setup filename ends in `-setup.exe`. Verify the popup, manager, automation settings and queue in an isolated profile.
2. Create a draft release in [MIMOMODE/korvi](https://github.com/MIMOMODE/korvi/releases) for the reviewed commit. Use the [release notes](RELEASE-1.0.md) and upload all nine matching files.
3. Compare filenames, byte counts and GitHub SHA-256 digests with the local artifacts. Publish the verified stable release and check the public tag and download links.
4. Check the extension’s update feed. It accepts only newer stable releases with the exact archive name, digest and project signature. Users install Windows updates separately after exiting the tray app.

Use a new version for subsequent public builds so users can distinguish signed files.
