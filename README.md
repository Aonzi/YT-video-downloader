# YT Video Downloader

A free, open-source Chrome extension for downloading YouTube videos and audio. Supports both long-form videos and Shorts — no paywalls, no subscriptions, no ads.

## Features

- Download YouTube videos in multiple qualities (up to 4K)
- Download audio-only streams
- Supports YouTube Shorts and long-form videos
- In-page download button directly on YouTube
- Popup UI with format selection
- Handles signature-protected streams
- Dark theme matching YouTube's UI
- Completely free — no accounts, no limits

## Installation

1. Download or clone this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (toggle in the top right)
4. Click **Load unpacked** and select the extension folder
5. Navigate to any YouTube video — you'll see a **Download** button below the player

## Usage

### On-page button
A blue **Download** button appears below the video player on YouTube. Click it to see available formats and start downloading.

### Popup
Click the extension icon in the Chrome toolbar to see the current video's info and available download formats.

### Format types

| Type | Description |
|------|-------------|
| **Video + Audio** | Pre-muxed formats (up to 720p) — ready to play |
| **Video Only** | Higher quality video streams (1080p, 1440p, 4K) — no audio track |
| **Audio Only** | Audio streams in various bitrates |

> **Note:** YouTube serves video and audio separately for qualities above 720p. To combine them, use a tool like [FFmpeg](https://ffmpeg.org/):
> ```bash
> ffmpeg -i video.mp4 -i audio.webm -c copy output.mp4
> ```

## Permissions

| Permission | Why |
|-----------|-----|
| `activeTab` | Access the current YouTube tab to extract video info |
| `downloads` | Save files to your computer |
| `storage` | Cache settings |
| `youtube.com` | Read video page data |
| `googlevideo.com` | Download video/audio streams |

## License

MIT
