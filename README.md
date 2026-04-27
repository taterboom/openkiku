# openkiku

A minimal CLI audio player for language openkiku practice (Japanese, English, etc.).

Supports local files and URLs, speed control, A-B loop.

## Requirements

- [Bun](https://bun.sh) ≥ 1.0
- [mpv](https://mpv.io)

```bash
# macOS
brew install mpv

# Windows
winget install mpv

# Linux
sudo apt install mpv
```

## Install

```bash
bun add -g openkiku
```

## Usage

```bash
# Local file
openkiku lesson01.mp3

# URL
openkiku https://example.com/audio.mp3
```

## Keybindings

| Key | Action |
|-----|--------|
| `h` | Show / hide help |
| `space` | Play / Pause |
| `a` / `d` | Seek −10s / +10s |
| `w` / `s` | Speed up / down (±0.25x) |
| `z` | Reset speed to 1.0x |
| `q` / `e` | Mark A / Mark B |
| `r` | Replay from A |
| `f` | Toggle A-B loop |
| `x` | Clear A-B markers |
| `\` | Toggle fake dev log, -f |
| `g` / `Ctrl+C` | Quit |

## Display

```
lesson01.mp3  8:45
1.00x  loop  [A,B]  1:23
```

## License

MIT
