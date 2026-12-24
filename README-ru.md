# Squeeze

[![Build](https://github.com/Respawn2/compress-videos/actions/workflows/build.yml/badge.svg)](https://github.com/Respawn2/compress-videos/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/Respawn2/compress-videos)](https://github.com/Respawn2/compress-videos/releases/latest)

[English](README.md) | **Русский**

Настольный комбайн для работы с видео в стиле объёмного стекла. Сделан на FFmpeg, Tauri и Svelte.

![Squeeze](docs/screenshot.png)

## Возможности

- **Сжатие:** H.264, H.265 и AV1, очередь, профили качества и ограничение размера
- **Сравнение:** ползунок «До / После» и проверка SSIM
- **Обрезка:** точки А и Б на шкале, ввод времени до миллисекунд и просмотр сегмента
- **Конвертация:** видео, аудио, GIF, анимированный WebP, кадры и скриншоты
- **Редактирование:** кадрирование, поворот, скорость, реверс, склейка, цвет, шумоподавление, стабилизация, текст, логотип и субтитры
- **Аппаратное кодирование:** NVENC и VAAPI, если их поддерживают видеокарта и сборка FFmpeg
- **Для опытных:** любые параметры FFmpeg и встроенный справочник твоей сборки

Исходные файлы никогда не перезаписываются.

## Установка

Скачай пакет для x86_64 из [релизов](https://github.com/Respawn2/compress-videos/releases/latest).

```bash
# Debian / Ubuntu
sudo apt install ./compress-videos*.deb

# Fedora
sudo dnf install ./compress-videos*.rpm

# AppImage
chmod +x compress-videos*.AppImage
./compress-videos*.AppImage
```

Для AppImage нужны установленные `ffmpeg` и `ffprobe`. Если плеер обрезки не открывает видео, установи плагины GStreamer «good» и «libav».

## Разработка

Нужны Node.js 24, стабильный Rust, FFmpeg и [системные зависимости Tauri](https://tauri.app/start/prerequisites/).

```bash
git clone https://github.com/Respawn2/compress-videos.git
cd compress-videos
npm ci
npm run tauri dev
```

Сборка пакетов:

```bash
npm run tauri build -- --bundles appimage,deb,rpm
```

История версий: [CHANGELOG.md](CHANGELOG.md).

## Лицензия

MIT
