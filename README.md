# Download Video from M3U8 File

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >=18](https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-MP4%20Remux-007808?logo=ffmpeg&logoColor=white)](https://ffmpeg.org/)

A lightweight, zero-dependency Node.js HLS (`.m3u8`) video stream downloader that polls HTTP/HTTPS playlists, saves `.ts` media segments locally, and automatically concatenates and remuxes them into `.mp4` files with FFmpeg.

> **Note:** The original legacy version of this project is archived under release [`v0.1.0-legacy`](https://github.com/trinhbiendich/download-video-from-m3u8-file/releases/tag/v0.1.0-legacy).

## Key Features

- **Multi-stream JSON configuration** – Monitor and download one or more HTTP/HTTPS HLS streams simultaneously via `data.json`.
- **Automatic playlist polling** – Polls `<baseUrl>v.m3u8` every 1.5 seconds and downloads new `.ts` segments without duplicating existing files.
- **Batch merge & lossless MP4 conversion** – Automatically joins downloaded `.ts` segments once `maxTotalToJoin` is reached, remuxes them to `.mp4` using `ffmpeg -acodec copy -vcodec copy`, and cleans up temporary `.ts` files.
- **Live console progress** – Displays per-stream segment counts and pause status on a single updating terminal line using Node.js built-in `readline`.

## Tech Stack & Project Structure

- **Runtime:** Node.js 18+ (uses built-in `fetch`, `fs/promises`, `path`, `readline`, `stream/promises`, and `child_process` — no third-party npm packages required)
- **External Tools:** FFmpeg (`ffmpeg`, optional `ffplay`)

```text
download-video-from-m3u8-file/
├── index.js        # Main downloader, playlist poller, and FFmpeg batch remuxer
├── data.json       # Stream configuration array (baseUrl, channel name, batch size)
├── package.json    # Project metadata and scripts
├── LICENSE         # MIT License
└── README.md       # Project documentation
```

## Prerequisites

- [Node.js](https://nodejs.org/) **18 or later**
- [FFmpeg](https://ffmpeg.org/) available in your system `PATH`
- *(Optional)* [VLC media player](https://www.videolan.org/vlc/) for playback or frame extraction

## Getting Started

1. **Clone the repository:**

   ```bash
   git clone https://github.com/trinhbiendich/download-video-from-m3u8-file.git
   cd download-video-from-m3u8-file
   ```

2. **Configure your streams in `data.json`:**

   Edit `data.json` with one or more HTTP/HTTPS stream entries:

   ```json
   [
     {
       "baseUrl": "http://example.com/",
       "name": "CHANEL09",
       "line": "v000000.ts",
       "count": 0,
       "allow": true,
       "maxTotalToJoin": 100
     }
   ]
   ```

   | Field | Description |
   | --- | --- |
   | `baseUrl` | Base HTTP/HTTPS URL (with trailing `/`) serving `v.m3u8` and its `.ts` segments |
   | `name` | Channel identifier used for `videos/data/<name>/` and the output `.mp4` filename |
   | `line` | Last processed `.ts` segment filename (initial placeholder) |
   | `count` | Initial downloaded segment counter (set to `0`) |
   | `allow` | Set to `true` to enable polling for this stream |
   | `maxTotalToJoin` | Number of `.ts` segments to download before merging and converting to `.mp4` |

3. **Run the downloader:**

   ```bash
   npm start
   # or: node index.js
   ```

   Temporary segments are stored in `videos/data/<name>/`, and merged MP4 files are written to `videos/<timestamp>_<name>.mp4`.

## Useful Post-Processing Commands

### Manually merge `.ts` segments and convert to `.mp4`

```bash
cat * > file_video.ts
result=${PWD##*/}
now=$(date +"%Y%m%d%H%M_")
ffmpeg -i file_video.ts -acodec copy -vcodec copy "$now$result.mp4"
rm *.ts
mv *.mp4 ../
```

### Crop a video with FFmpeg

Crop an `800x450` region starting at coordinates `(x=319, y=316)`:

```bash
ffmpeg -i 201709291654_DNG13.mp4 -filter:v "crop=800:450:319:316" 201709291654_DNG13_out.mp4
```

Preview the crop filter in real time with `ffplay`:

```bash
ffplay -i 201709291654_DNG13.mp4 -vf "crop=800:450:319:316"
```

### Extract frames from a video with VLC

```bash
vlc "FILE.mp4" --video-filter=scene --vout=dummy --start-time=0 --stop-time=960 --scene-ratio=10 --scene-path="OUTPUT_DIRECTORY" vlc://quit
```

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
