## Meet Korvi and Korvi Manager

Send a page from Chrome or Edge, choose the parts you need and follow each transfer in the new Windows dashboard. You can keep using JDownloader 2 as your download manager.

**[Download the Windows installer · x64](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-Manager-v1.0-setup.exe)** · [Illustrated setup and sample download](https://github.com/MIMOMODE/korvi/blob/v1.0/README.md) · [Français](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/LIS-MOI.txt) · [العربية](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/README.txt)

![Korvi Manager with sample transfers, queue controls and a speed graph](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.0/docs/manager.png)

### Install from one EXE

The installer includes Korvi Manager, the browser extension and the quick guides. No separate ZIP, .NET installation or administrator account is required. [Verify your download](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/GUIDE.md#verify-a-download) using the matching detached signature and checksum. The EXE has no Authenticode signature.

1. Exit any running Korvi Manager from the system tray. Run **Korvi-Manager-v1.0-setup.exe** and click **Install and open Chrome**.
2. Click **Copy path** in setup. In Chrome, turn on **Developer mode**, then choose **Load unpacked**.
3. Paste the path in the folder picker and click **Select Folder**. Keep `%LOCALAPPDATA%\Korvi\extension` in place.
4. In Korvi, choose **Settings → Open Korvi Manager**. The manager starts automatically when you send a download.

![Korvi’s setup window with Chrome instructions](https://raw.githubusercontent.com/MIMOMODE/korvi/v1.0/docs/setup-chrome.png)

If the page doesn’t open, enter `chrome://extensions/` in Chrome or `edge://extensions/` in Edge. If Korvi is already loaded from the permanent folder, click **Reload** on its card.

**Other downloads** are optional. The [extension-only ZIP](https://github.com/MIMOMODE/korvi/releases/download/v1.0/Korvi-v1.0.zip) supports JDownloader users and the signed updater. The suite ZIP remains available for users who need the files unpacked separately.

### What changed

- **Browser** — A compact popup, a button on supported pages, language and optional file filters, persistent history and a queue for up to 40 pages.
- **Desktop** — Parallel HTTPS and torrent transfers, pause and resume, retry, live speed and ETA, per-title folders, scheduling, notifications and a tray mode.
- **Performance** — Balanced, Full speed and Gaming modes. Full speed can use up to 16 connections per HTTP file when supported. [See the measurements](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/BENCHMARKS.md).
- **Recovery** — Expired link renewal, matching mirrors and optional archive extraction. New downloads use the saved destination. Older jobs keep their original paths.

### Before adding pages

**Auto-start torrents** defaults to on for eligible DODI and Online-Fix pages with Korvi Manager. Turn it off in the extension’s **Settings** to review first. Peers can see your IP and receive data. Host challenges, missing files or ambiguous matches may stop automatic handling.

Only download authorized files. Both extraction options default to off. Korvi includes no game files. If Windows blocks a download, check **Windows Security → Protection history**.

[Full guide](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/GUIDE.md) · [Test coverage and limitations](https://github.com/MIMOMODE/korvi/blob/v1.0/docs/TESTING.md) · [Changelog](https://github.com/MIMOMODE/korvi/blob/v1.0/CHANGELOG.md)
