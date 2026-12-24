# Squeeze

[![Build](https://github.com/Respawn2/compress-videos/actions/workflows/build.yml/badge.svg)](https://github.com/Respawn2/compress-videos/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/Respawn2/compress-videos)](https://github.com/Respawn2/compress-videos/releases/latest)

**English** | [Русский](README-ru.md)

A desktop video toolkit with a 3D glass interface, powered by FFmpeg, Tauri and Svelte. The interface is currently in Russian.

![Squeeze](docs/screenshot.png)

## Features

- **Compression:** H.264, H.265 and AV1, batch queue, quality profiles and target file size
- **Comparison:** before/after slider and SSIM check
- **Trimming:** A/B points on a timeline, millisecond time input and segment preview
- **Conversion:** video, audio, GIF, animated WebP, frames and screenshots
- **Editing:** crop, rotate, speed, reverse, merge, color, denoise, stabilization, text, logo and subtitles
- **Hardware encoding:** NVENC and VAAPI, when supported by your GPU and FFmpeg build
- **Advanced use:** custom FFmpeg arguments and a built-in reference for your FFmpeg build

Source files are never overwritten.

## Installation

Download an x86_64 package from [Releases](https://github.com/Respawn2/compress-videos/releases/latest).

```bash
# Debian / Ubuntu
sudo apt install ./compress-videos*.deb

# Fedora
sudo dnf install ./compress-videos*.rpm

# AppImage
chmod +x compress-videos*.AppImage
./compress-videos*.AppImage
```

The AppImage requires `ffmpeg` and `ffprobe` to be installed. If the trimming player cannot open a video, install the GStreamer "good" and "libav" plugins.

## Development

Requires Node.js 24, stable Rust, FFmpeg and the [Tauri system dependencies](https://tauri.app/start/prerequisites/).

```bash
git clone https://github.com/Respawn2/compress-videos.git
cd compress-videos
npm ci
npm run tauri dev
```

Build packages:

```bash
npm run tauri build -- --bundles appimage,deb,rpm
```

See the [changelog](CHANGELOG.md) for release history.

## License

MIT
