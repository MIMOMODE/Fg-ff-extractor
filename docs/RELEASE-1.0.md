## Meet Korvi and Korvi Manager

Send a page from Chrome or Edge, choose the parts you need and follow each transfer in the new Windows dashboard. You can keep using JDownloader 2 as your download manager.

**[Download the Windows x64 suite](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-Suite-v1.0.zip)** · [Illustrated setup and sample download](https://github.com/MIMOMODE/korvi/blob/v1.0/README.md) · [Français](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/LIS-MOI.txt) · [العربية](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/README.txt)

![Korvi Manager with sample transfers, queue controls and a speed graph](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.0/docs/manager.png)

### Choose a file

| Download | Use it for |
| --- | --- |
| [Korvi-Suite-v1.0.zip](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-Suite-v1.0.zip) | **First install or upgrade.** Includes the extension, Windows setup, quick guides and third-party notices. |
| [Korvi-v1.0.zip](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-v1.0.zip) | Extension only, including for JDownloader users. Select the extracted folder containing `manifest.json`. |
| [Korvi-Manager-v1.0-setup.exe](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-Manager-v1.0-setup.exe) | Windows x64 manager only, for a PC that already has the matching extension. |

Each file has a detached project signature (`.sig`) and checksum (`.sha256`). [Verify your download](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/GUIDE.md#verify-a-download) before opening it. The Windows executable has no Authenticode signature.

### Install or upgrade

1. Exit an older manager from the tray. Extract the suite to a permanent folder and run the included setup as your Windows user.
2. Disable any old extension. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the suite’s **extension** folder. Refresh open tabs.
4. In the popup, choose **Settings → Open Korvi Manager**. Recheck your language and automation choices. Install the pair manually the first time. The extension checks for signed updates in Settings.

### What changed

- **Browser** — A compact popup, a button on supported pages, language and optional file filters, persistent history and a queue for up to 40 pages.
- **Desktop** — Parallel HTTPS and torrent transfers, pause and resume, retry, live speed and ETA, per-title folders, scheduling, notifications and a tray mode.
- **Performance** — Balanced, Full speed and Gaming modes. Full speed can use up to 16 connections per HTTP file when supported. [See the measurements](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/BENCHMARKS.md).
- **Recovery** — Expired link renewal, matching mirrors and optional archive extraction. New downloads use the saved destination. Older jobs keep their original paths.

### Before adding pages

**Auto-start torrents** defaults to on for eligible DODI and Online-Fix pages with Korvi Manager. Turn it off in the extension’s **Settings** to review first. Peers can see your IP and receive data. Host challenges, missing files or ambiguous matches may stop automatic handling.

Only download authorized files. Both extraction options default to off. Korvi includes no game files. If Windows blocks a download, check **Windows Security → Protection history**.

[Full guide](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/GUIDE.md) · [Test coverage and limitations](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/TESTING.md) · [Changelog](https://github.com/MIMOMODE/korvi/blob/v1.0/CHANGELOG.md)
