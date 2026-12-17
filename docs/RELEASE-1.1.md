## [Download Korvi 1.1 for Windows x64 (.exe)](https://github.com/MIMOMODE/korvi/releases/download/v1.1/Korvi-Manager-v1.1-setup.exe)

**You only need `Korvi-Manager-v1.1-setup.exe`.** It installs Korvi Manager and saves the extension for the browser you choose. You can skip GitHub’s two **Source code** links.

[Illustrated guide](https://github.com/MIMOMODE/korvi/blob/v1.1/README.md) · [Français](https://github.com/MIMOMODE/korvi/blob/v1.1/docs/LIS-MOI.txt) · [العربية](https://github.com/MIMOMODE/korvi/blob/v1.1/docs/README.txt)

### What’s new in 1.1

- **Grouped downloads** — A multipart download now takes one row. Click its arrow to manage individual files.
- **Drag selection** — Start in empty space or the left margin. Hold Ctrl to add more files to the selection.
- **Queue confirmation** — Korvi checks that Manager received your batch. If you see **Send unconfirmed**, check **All** in Manager before retrying.
- **Opera and Opera GX** — Setup opens the Extensions page directly, even when the browser was closed.
- **Optional torrent** — When a FitGirl selection is incomplete, **Use torrent** can offer a single matching torrent from the page. Confirming starts the whole torrent. Peers may see your IP and receive data from you.

![Korvi Manager showing a collapsed batch and combined progress](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.1/docs/manager.png)

### Upgrade from 1.0

Let transfers finish or pause them. Exit Korvi Manager from the tray, run the 1.1 installer and select the same browser. In Chrome or Opera, click **Reload** on the existing Korvi extension. In Firefox, reload the temporary add-on. The installer keeps your settings and download library. This release uses the installer for upgrades.

### First installation

1. Exit any running Korvi Manager from the system tray and run the installer.
2. Choose **Chrome**, **Opera** or **Firefox** in the **Browser** dropdown. Click **Install and open** for that browser.
3. Click **Copy path**. Follow the instructions in the setup window.

| Browser | Page to open if needed | What to do |
| --- | --- | --- |
| Chrome | `chrome://extensions/` | Turn on **Developer mode**, choose **Load unpacked**, paste the folder path and click **Select Folder**. |
| Opera or Opera GX | `opera://extensions/` | Setup opens Extensions automatically. Turn on **Developer mode**, click **Load unpacked** and select the copied folder. |
| Firefox | `about:debugging#/runtime/this-firefox` | Click **Load Temporary Add-on…**, paste the copied path to `manifest.json` and click **Open**. Repeat after restarting Firefox. |

![Korvi Setup with browser selector](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.1/docs/setup.png)

Keep the installed files in place. In Korvi, choose **Settings → Open Korvi Manager** to test the connection.

<details>
<summary>Verify the installer (optional)</summary>

In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath ".\Korvi-Manager-v1.1-setup.exe"` from the download folder. Compare the full result with the value below.

**SHA-256**

```text
8c74798bf2530e9f4258ceb2f77f1adb334d7c427434d44fc22a82547f1ed9f0
```

**Project signature** (ECDSA P-256, SHA-256, IEEE P1363, Base64)

```text
AFydk/4vgmTB5gizQVTnmsYd9wQ5kAzRzD+JPbrkDB/oDwMZqWj+dJEw0KCX0ZNbNQcMzO/vy6n50aNSZaS95g==
```

[How to verify the signature](https://github.com/MIMOMODE/korvi/blob/v1.1/docs/GUIDE.md#verify-a-download). The EXE has no Windows Authenticode signature.

</details>

### Before adding pages

**Auto-start torrents** defaults to on for eligible DODI and Online-Fix pages with Korvi Manager. Turn it off in the extension’s **Settings** to review first. Peers can see your IP and receive data. Host challenges, missing files or ambiguous matches may stop automatic handling.

Only download authorized files. Both extraction options default to off. Korvi includes no game files. If Windows blocks a download, check **Windows Security → Protection history**.

[Full guide](https://github.com/MIMOMODE/korvi/blob/v1.1/docs/GUIDE.md) · [Test coverage and limitations](https://github.com/MIMOMODE/korvi/blob/v1.1/docs/TESTING.md) · [Changelog](https://github.com/MIMOMODE/korvi/blob/v1.1/CHANGELOG.md)
