# openkiku

A minimal CLI audio player for language listening practice (Japanese, English, etc.).

Supports local files and URLs, speed control, A-B loop, repeat.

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

# Enable fake dev-log by default (camouflage mode)
openkiku -f lesson01.mp3
```

## Keybindings

| Key | Action |
|-----|--------|
| `space` | Play / Pause |
| `a` / `d` | Seek −10s / +10s |
| `w` / `s` | Speed up / down (±0.25x) |
| `z` | Restart from beginning |
| `q` / `e` | Mark A / Mark B |
| `r` | Replay from A |
| `f` | Toggle A-B loop |
| `p` | Toggle repeat (whole file) |
| `x` | Clear A-B markers |
| `h` | Show / hide help |
| `\` | Toggle fake dev log |
| `Ctrl+C` | Quit |

## Display

```
lesson01.mp3  8:45
1.00x  ∞  [1:23,2:45]  1:30
```

- `∞` / `1` — repeat on / off
- `[A,B]` — A-B loop markers

## License

MIT
