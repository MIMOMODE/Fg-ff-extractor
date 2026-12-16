# Korvi Manager vs JDownloader 2 on Windows

These are development measurements for 1.0. Rates depend on hardware, the network, the server and its support for range requests.

## Full speed connections on 16 December 2026

**development build** · [All 18 trials](benchmark-streams.csv)

Each row gives the medians of three downloads of a 512 MiB test file. A local HTTP server returned byte ranges either immediately or with a timer after each 128 KiB block per request. The paced case models a host that limits each connection separately. All 18 outputs matched the expected SHA-256. The sampled peak stream counts matched the selected limit every time.

| Server | Mode | Streams | MiB/s | Seconds | CPU | Peak working set |
|:--|:--|--:|--:|--:|--:|--:|
| Paced per connection | Full speed | 16 | 118.24 | 4.330 | 1.45% | 64.2 MiB |
| Paced per connection | Full speed | 8 | 58.01 | 8.826 | 0.93% | 67.1 MiB |
| Paced per connection | Balanced | 4 | 24.66 | 20.759 | 0.64% | 64.2 MiB |
| Unrestricted | Full speed | 16 | 724.96 | 0.706 | 10.60% | 59.0 MiB |
| Unrestricted | Full speed | 8 | 767.54 | 0.667 | 11.42% | 55.1 MiB |
| Unrestricted | Balanced | 4 | 436.52 | 1.173 | 8.24% | 56.4 MiB |

Sixteen streams doubled throughput over eight on the paced server. Eight led by about 6% on the unrestricted server. Full speed now requests up to 16 streams for eligible large files. Files without range support and small files use fewer streams. For torrents the mode allows 160 peers per torrent, 256 connections across the engine and 24 concurrent connection attempts. Available peers, host capacity, disk speed and the internet connection still determine real throughput.

A .NET driver invoked the release HTTP transfer code on loopback. Timing included setup, transfer, writing and integrity verification. The driver rotated trial order after one excluded 16 MiB warm-up per server. The eight-stream case used the same Full speed implementation with the previous ceiling. CPU is receiver process time as a percentage of the whole machine. Working set was sampled every 10 ms in the same receiver process within each series and includes retained buffers. These figures exclude the GUI, browser, local server and torrent engine. The server requested a 4 ms timer between writes in the paced case. Actual timer resolution varies on Windows.

## Earlier measurements

**15 December 2026 · development build · Large files** · [Trial data](benchmarks.csv)

Full speed had the highest median in both tests. The internet lead over Balanced was 3.1%, and Balanced finished faster in two of five matched rounds. The clearest improvement was on a fast local source, where copying data during final assembly had been a bottleneck.

## HTTPS · 101.05 MiB ZIP

| Manager | Streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Balanced | 4 | 5 | 32.48 | 21.18 to 41.11 | 3.11 | 1.34% | 56.0 |
| Full speed | 4 | 5 | 33.50 | 27.94 to 38.63 | 3.02 | 1.18% | 56.6 |
| Previous Full speed | 4 | 3 | 31.43 | 24.92 to 34.02 | 3.21 | 1.37% | 53.1 |
| JDownloader 2 (current) | 1 | 5 | 21.77 | 18.05 to 24.73 | 4.64 | 0.69% | 181.9 |
| JDownloader 2 | 4 | 5 | 27.05 | 23.83 to 28.79 | 3.73 | 0.72% | 179.4 |
| JDownloader 2 | 8 | 5 | 21.53 | 18.42 to 23.25 | 4.69 | 0.75% | 180.2 |

Both Korvi presets used four streams at this size. Previously both also used the same write and assembly path. A higher maximum did nothing for this file. With the new Full speed path, the median was 23.9% higher than the fastest JDownloader setting in this sample. The process used about 68% less working memory than that setting, with higher average CPU utilization.

## Loopback · 512 MiB

| Manager | Streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Balanced | 4 | 3 | 469.29 | 425.96 to 470.16 | 1.09 | 8.49% | 50.0 |
| Full speed | 8 | 3 | 782.87 | 715.08 to 821.83 | 0.65 | 9.77% | 48.5 |
| Previous Full speed | 8 | 3 | 441.76 | 431.34 to 455.11 | 1.16 | 8.36% | 49.7 |
| JDownloader 2 (current) | 1 | 3 | 288.13 | 208.55 to 307.88 | 1.78 | 1.97% | 173.8 |
| JDownloader 2 | 4 | 3 | 757.40 | 527.84 to 806.30 | 0.68 | 6.59% | 174.8 |
| JDownloader 2 | 8 | 3 | 622.87 | 620.61 to 731.43 | 0.82 | 6.41% | 182.9 |

This measures local transfer, verification and storage overhead. Internet speeds will depend on the connection and the remote service. Average Full speed CPU utilization rose from 8.36% to 9.77% during the shorter local transfer. Total CPU time fell from 1.59 to 1.09 processor-seconds per file.

## Changes and measurements

- New multi-range Full speed transfers write to offsets in a single staging file. SHA-256 processing follows completed ranges in order while later ranges are still arriving. Balanced and existing chunk downloads keep their previous file layout.
- The 28 HTTPS trials used the same [public test ZIP](https://storage.googleapis.com/chrome-for-testing-public/131.0.6778.85/win64/chrome-headless-shell-win64.zip) and all matched SHA-256 `8cb5732bd7fdbee75287b9ec09e2ad3863e901f77ddf7d933f2817a7d1e91a59`. The 18 loopback trials matched `f53faa88aa8746ecca6b7115b4e5b003788b731c7fcdcaa1e83ff032efa9246e`. A separate 512 MiB transfer limited by the local server to 4 MiB/s per stream took 17.72 seconds and verified the checkpoint lifecycle. It is excluded from the throughput tables.
- Trials alternated one file at a time on Windows x64 with a Ryzen 7 7700, 16 logical processors and Wi-Fi for HTTPS. Values show median speed and elapsed time, minimum and maximum speed, and mean process CPU and working set across runs. CPU percentages use all logical processors. The process sampler slept 30 ms between reads. Short trials are sensitive to timing, caching and network load.
- The .NET 10 Release transfer engine and JDownloader 2 revision 50639 DirectHTTP under Java 25 ran headless in isolated profiles. Resource numbers include the test drivers and exclude the desktop UI, browser and extraction. Actual application usage can be higher. The JDownloader test profile tried one, four and eight connections without changing the user's configuration.
- The latest rows use the trial prefixes `https` and `disk`, plus `checkpoint`. The CSV records the configured connection ceiling. Tables show the file-specific stream count for Korvi and the configured connection count for JDownloader. The previous Full speed engine was taken from the prior local build of this same version. The queue deletion and article parser changes followed these measurements.

<details>
<summary>Earlier test session with 82 transfers, including small files and Gaming</summary>

**15 December 2026 · development build · 82 verified transfers** · [Download trial data](benchmarks.csv)

## Which setting to use

**Balanced** had the best large-file median in the six-setting comparison, at 36.13 MiB/s. **Full speed** led the small-file test, at 8.31 MiB/s. **Gaming** held the large file to 0.95 MiB/s while averaging 0.03% of whole-machine CPU. No game was running during these tests.

The updated manager used one stream for the 8.56 MiB file and four for the 101.05 MiB file in both uncapped modes. The mode names describe limits. There was no inherent per-file advantage to the higher limit for these two sizes. Full speed also permits more simultaneous files, which was outside this test.

## Direct comparison with the installed build

The original and updated Full speed engines alternated with JDownloader on the same connection. This controls for some of the network variation between benchmark sessions. **The largest gain was lower memory use.** The updated version used 44% less RAM on small files and 46% less on large ones. The speed differences between Korvi builds were small relative to run-to-run variation.

### Small ZIP · 8.56 MiB

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Original Full speed | 8 | 5 | 8.08 | 5.12 to 8.61 | 1.06 | 1.24% | 93.5 |
| Updated Full speed | 8 | 5 | 8.33 | 7.24 to 8.37 | 1.03 | 0.48% | 52.5 |
| JDownloader 2 | 1 | 5 | 5.65 | 5.34 to 6.12 | 1.51 | 0.43% | 329.6 |

Full speed went from 8.08 to 8.33 MiB/s. Average CPU consumption fell by 61%. JDownloader used its current one-connection setting, the fastest JDownloader option in the small-file comparison below.

### Large ZIP · 101.05 MiB

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Original Full speed | 8 | 3 | 30.86 | 22.10 to 36.13 | 3.27 | 1.24% | 108.9 |
| Updated Full speed | 8 | 3 | 31.22 | 27.39 to 36.17 | 3.24 | 0.95% | 58.6 |
| JDownloader 2 | 4 | 3 | 28.61 | 21.39 to 37.62 | 3.53 | 0.75% | 337.3 |

The new median was 1% higher than the original and 9% higher than JDownloader with four connections. JDownloader used less CPU and recorded the fastest individual trial. Its four-connection configuration also beat Full speed in the separate six-setting comparison. Neither manager consistently won on this file.

## Repeat of the six-setting internet test

### Small ZIP · 8.56 MiB

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Korvi Balanced | 4 | 3 | 7.84 | 7.19 to 8.31 | 1.09 | 0.35% | 53.3 |
| Korvi Full speed | 8 | 3 | 8.31 | 7.81 to 9.10 | 1.03 | 0.72% | 52.3 |
| Korvi Gaming | 1 | 3 | 0.88 | 0.88 to 0.90 | 9.76 | 0.11% | 50.7 |
| JDownloader 2 (current) | 1 | 3 | 6.06 | 5.72 to 6.08 | 1.41 | 1.18% | 278.1 |
| JDownloader 2 | 4 | 3 | 5.58 | 4.97 to 5.58 | 1.53 | 1.41% | 273.2 |
| JDownloader 2 | 8 | 3 | 4.72 | 4.59 to 4.76 | 1.81 | 1.75% | 274.7 |

### Large ZIP · 101.05 MiB

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Korvi Balanced | 4 | 3 | 36.13 | 23.09 to 36.43 | 2.80 | 1.04% | 59.4 |
| Korvi Full speed | 8 | 3 | 27.02 | 22.87 to 38.04 | 3.74 | 1.23% | 59.4 |
| Korvi Gaming | 1 | 1 | 0.95 | n/a | 106.62 | 0.03% | 51.7 |
| JDownloader 2 (current) | 1 | 3 | 24.80 | 21.44 to 29.60 | 4.07 | 0.53% | 324.4 |
| JDownloader 2 | 4 | 3 | 30.37 | 23.78 to 31.45 | 3.33 | 0.69% | 317.3 |
| JDownloader 2 | 8 | 3 | 20.87 | 20.16 to 26.49 | 4.84 | 0.80% | 319.8 |

JDownloader's one-connection small-file median was 23.57 MiB/s in the previous session and 6.06 MiB/s here. Internet speeds changed substantially. The comparisons in this report use transfers from this session throughout.

## Local HTTP diagnostic

These tests used an HTTP range server on the same PC. Uncapped runs used a 512 MiB file. Gaming used 16 MiB to check its bandwidth limit. Only these Korvi trials used an adapter to route to loopback. Wi-Fi and internet latency were outside this data path.

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Korvi Balanced | 4 | 3 | 499.03 | 462.51 to 505.43 | 1.03 | 8.01% | 47.2 |
| Korvi Full speed | 8 | 3 | 481.20 | 433.16 to 513.03 | 1.06 | 7.88% | 49.8 |
| Korvi Gaming | 1 | 3 | 0.92 | 0.92 to 0.92 | 17.35 | 0.06% | 44.3 |
| JDownloader 2 (current) | 1 | 3 | 191.62 | 163.68 to 199.22 | 2.67 | 0.44% | 343.2 |
| JDownloader 2 | 4 | 3 | 758.52 | 573.35 to 760.77 | 0.68 | 3.64% | 339.0 |
| JDownloader 2 | 8 | 3 | 732.47 | 487.62 to 755.16 | 0.70 | 2.51% | 347.2 |

### Separate local Full speed comparison

| Manager | Max streams | Runs | MiB/s | Range (MiB/s) | Time (s) | CPU | RAM (MiB) |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Original Full speed | 8 | 3 | 527.84 | 524.05 to 528.38 | 0.97 | 7.50% | 49.5 |
| Updated Full speed | 8 | 3 | 512.00 | 498.05 to 547.59 | 1.00 | 8.21% | 49.7 |

Local Full speed was 3% slower than the original in this sample and used more CPU. At high local throughput JDownloader with parallel ranges had an advantage. The Korvi engine verifies SHA-256 and assembles parallel parts before completion. Local results do not measure internet speeds.

## How to read the numbers

- Speed and completion time are medians. Ranges show the slowest and fastest speeds. CPU and RAM are the means of each run's average. The long Gaming test ran once because the mode has a fixed bandwidth ceiling. Max streams is the configured per-file limit.
- The timer starts at submission to a running engine and stops at the completion signal. It includes setup, any connection reuse, file assembly and the engine's own checks. The completion signal was polled about every 20 ms. An independent SHA-256 pass runs outside the timer.
- CPU is process CPU time divided by sampled wall time and all 16 logical processors. A fully occupied logical processor would read 6.25%. RAM is the process working set, including shared pages, sampled with a 30 ms sleep between readings. The CSV also gives private bytes, CPU seconds and the highest observed working set in MiB. A speed of 1 MiB/s equals 8.39 Mbit/s.
- The test used Windows x64, an AMD Ryzen 7 7700, 16 logical processors, about 31 GiB of usable RAM and Wi-Fi. Each manager used a disposable profile. No browser window, desktop dashboard, game, archive extraction or torrent client was included in the measurement. A visible app can use more resources. This test does not measure latency or gaming FPS.
- Korvi ran the release engine for development build under .NET 10. Each preset had its own process. Gaming used below-normal process priority and a 1,024 KiB/s limit. Balanced and Full speed were uncapped. JDownloader 2 revision 50639 ran headless under its bundled Java 25 runtime with the DirectHTTP plugin. The three JDownloader settings shared a process. The current setting matches the observed single connection per file with no speed limit. The 4- and 8-connection settings were applied only in the test profile.
- Transfers ran one at a time in varied order. This measures a single file, without exercising the managers' different limits on simultaneous files. HTTPS runs used the normal public network transports. Caches, runtime warm-up, TLS and network load can all affect these numbers. The short runs are particularly sensitive to startup overhead. Treat small differences and overlapping ranges cautiously.
- The benchmark repeated the earlier 52-test matrix, then compared old and updated Full speed in 30 additional trials. Nine preliminary small-file runs were excluded as warm-ups. The before-and-after tests used separate .NET processes and the same dependencies. The original library came from the earlier development executable (SHA-256 `575b9f5c6dbeb5a0553c18d692406be8acf73b56d3bdb901b5338fa7dcf35fb2`). The JDownloader process stayed open throughout, so its resident memory also reflects Java heap retention. The measurements describe the download engines, including their test drivers. The two ZIP files were never run.

## Test files and verification

The downloads used [ChromeDriver for Windows](https://storage.googleapis.com/chrome-for-testing-public/131.0.6778.85/win64/chromedriver-win64.zip) and [Chrome Headless Shell for Windows](https://storage.googleapis.com/chrome-for-testing-public/131.0.6778.85/win64/chrome-headless-shell-win64.zip). Google Cloud Storage supplied an MD5 digest for each object when the reference was established. Every included internet transfer matched the corresponding original SHA-256, independently of the engine’s internal checks.

| Object | Bytes | SHA-256 |
|:--|--:|:--|
| Small ZIP | 8,971,153 | `dc16446fe34d555eb7d0c8b37c0fcb160548d36c585a8adb7558bf034aabcdb0` |
| Large ZIP | 105,954,733 | `8cb5732bd7fdbee75287b9ec09e2ad3863e901f77ddf7d933f2817a7d1e91a59` |

All local copies matched the hashes generated from the fixture bytes. The [trial data](benchmarks.csv) includes one row per completed, verified transfer. The CSV uses UTC timestamps. The connections column is the configured maximum. A zero rate limit means uncapped.

</details>
