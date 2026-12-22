# openkiku

A minimal command-line audio player for language listening practice (Japanese, English, and so on).
Slow a clip down, loop one sentence until you catch it, and pick up where you stopped next time.

Made by [44san](https://44san.com), a one-person studio making small tools for learning Japanese.

- Plays local files and URLs
- Speed from 0.25x to 3x
- A-B loop: mark both ends and the section starts looping right away; move either end without leaving the loop
- Repeat the whole file
- Remembers your position in each file and resumes there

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
| `space` | Play / Pause |
| `a` / `d` or `←` / `→` | Seek −10s / +10s. It stops at the start and the end; hold `Shift` or `Option` / `Alt` to wrap around to the other end |
| `w` / `s` or `↑` / `↓` | Speed up / down (±0.25x) |
| `z` | Restart from beginning |
| `q` / `e` | Mark A / Mark B. The loop starts as soon as both are set |
| `r` | Replay from A |
| `f` | Turn the A-B loop off / on (the markers stay) |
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

## Resume

openkiku keeps track of where you are in each file (or URL) and starts there next time.
A file you had barely started or had nearly finished starts from the beginning.
Positions for the 200 most recent files are kept in `~/.openkiku/positions.json`.

## License

MIT
