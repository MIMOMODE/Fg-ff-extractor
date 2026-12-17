## [Download Korvi 1.0 for Windows x64 (.exe)](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-Manager-v1.0-setup.exe)

**You only need `Korvi-Manager-v1.0-setup.exe`.** It installs Korvi Manager and saves the extension for the browser you choose. You can skip GitHub’s two **Source code** links.

[Illustrated guide](https://github.com/MIMOMODE/korvi/blob/master/README.md) · [Français](https://github.com/MIMOMODE/korvi/blob/master/docs/LIS-MOI.txt) · [العربية](https://github.com/MIMOMODE/korvi/blob/master/docs/README.txt)

### Install Korvi

1. Exit any running Korvi Manager from the system tray and run the installer.
2. Choose **Chrome**, **Opera** or **Firefox** in the **Browser** dropdown. Click **Install and open** for that browser.
3. Click **Copy path**. Follow the instructions in the setup window.

| Browser | Page to open if needed | What to do |
| --- | --- | --- |
| Chrome | `chrome://extensions/` | Turn on **Developer mode**, choose **Load unpacked**, paste the folder path and click **Select Folder**. |
| Opera or Opera GX | `opera://extensions/` | Setup opens a local guide. Press **Ctrl+Shift+E** in Opera. Turn on **Developer mode**, click **Load unpacked** and select the copied folder. |
| Firefox | `about:debugging#/runtime/this-firefox` | Click **Load Temporary Add-on…**, paste the copied path to `manifest.json` and click **Open**. Repeat after restarting Firefox. |

![Korvi Setup with browser selector](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.0/docs/setup.png)

Keep the installed files in place. In Korvi, choose **Settings → Open Korvi Manager** to test the connection.

<details>
<summary>Verify the installer (optional)</summary>

In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath ".\Korvi-Manager-v1.0-setup.exe"` from the download folder. Compare the full result with the value below.

**SHA-256**

```text
49247d8af6ca31eb95cac18a4f357345593725afac7d49862184641c3be257f9
```

**Project signature** (ECDSA P-256, SHA-256, IEEE P1363, Base64)

```text
WclJlC/abYsr3FxeKzFpmiXR3/rqT843L3TIDqwMjXbWHEqQVG7HSSwXv3dKTDzT3+HAzGfcTspHj1/AWfz3sg==
```

[How to verify the signature](https://github.com/MIMOMODE/korvi/blob/master/docs/GUIDE.md#verify-a-download). The EXE has no Windows Authenticode signature.

</details>

![Korvi Manager with sample transfers, queue controls and a speed graph](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.0/docs/manager.png)

### What changed

- **Browser** — A compact popup, a button on supported pages, language and optional file filters, persistent history and a queue for up to 40 pages.
- **Desktop** — Parallel HTTPS and torrent transfers, pause and resume, retry, live speed and ETA, per-title folders, scheduling, notifications and a tray mode.
- **Performance** — Balanced, Full speed and Gaming modes. Full speed can use up to 16 connections per HTTP file when supported. [See the measurements](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/BENCHMARKS.md).
- **Recovery** — Expired link renewal, matching mirrors and optional archive extraction. New downloads use the saved destination. Older jobs keep their original paths.

### Before adding pages

**Auto-start torrents** defaults to on for eligible DODI and Online-Fix pages with Korvi Manager. Turn it off in the extension’s **Settings** to review first. Peers can see your IP and receive data. Host challenges, missing files or ambiguous matches may stop automatic handling.

Only download authorized files. Both extraction options default to off. Korvi includes no game files. If Windows blocks a download, check **Windows Security → Protection history**.

[Full guide](https://github.com/MIMOMODE/korvi/blob/master/docs/GUIDE.md) · [Test coverage and limitations](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/TESTING.md) · [Changelog](https://github.com/MIMOMODE/korvi/blob/v1.0/CHANGELOG.md)
